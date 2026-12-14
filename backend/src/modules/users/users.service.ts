import { ConflictException, Injectable, Logger, NotFoundException, OnApplicationBootstrap } from '@nestjs/common';
import { randomUUID } from 'crypto';
import type { AuthUser, User } from './schemas/user.schema';
import { UpdateUserDto } from './dto/update-user.dto';
import { RefreshTokensService } from './refresh-tokens.service';
import { UserCacheService } from './user-cache.service';
import { LeanUser, LoginProfile, NewUser, UserRepository } from './repositories/user.repository';
import { LockRepository } from './repositories/lock.repository';
import { toAuthUser } from './users.mapper';
import {
  ACTIVE_STATUS,
  ADMIN_CHANGE_LOCK,
  ADMIN_CHANGE_LOCK_TTL_MS,
  ADMIN_CHANGE_LOCK_WAIT_MS,
  ADMIN_ROLE,
  DISABLED_STATUS,
  PublicUser,
} from './users.constants';

// Kept here so existing imports (`from '../users/users.service'`) keep working
export { toAuthUser } from './users.mapper';

const LOCK_RETRY_MS = 25;

// Whether applying `dto` could take admin rights away from someone (before looking at who)
const mayRevokeAdmin = (dto: UpdateUserDto) =>
  (dto.role !== undefined && dto.role !== ADMIN_ROLE) || dto.status === DISABLED_STATUS;

const isActiveAdmin = (u: Pick<User, 'role' | 'status'>) => u.role === ADMIN_ROLE && u.status === ACTIVE_STATUS;

@Injectable()
export class UsersService implements OnApplicationBootstrap {
  private readonly logger = new Logger(UsersService.name);

  constructor(
    private readonly users: UserRepository,
    private readonly locks: LockRepository,
    private readonly refreshTokens: RefreshTokensService,
    private readonly cache: UserCacheService,
  ) {}

  async onApplicationBootstrap() {
    if ((await this.countActiveAdmins()) === 0) {
      this.logger.warn('No active admin exists. Add an email to ADMIN_EMAILS and sign in with it.');
    }
  }

  countActiveAdmins(): Promise<number> {
    return this.users.countActiveAdmins();
  }

  // Used by JwtStrategy on every request. Returns null for unknown or disabled users.
  async findActiveForAuth(id: string): Promise<AuthUser | null> {
    const cached = this.cache.get(id);
    if (cached !== undefined) return cached;
    const user = await this.users.findByIdLean(id);
    const result = user && user.status === ACTIVE_STATUS ? toAuthUser(user) : null;
    this.cache.set(id, result);
    return result;
  }

  findByProvider(provider: string, providerId: string): Promise<LeanUser | null> {
    return this.users.findByProvider(provider, providerId);
  }

  findByEmail(email: string): Promise<LeanUser | null> {
    return this.users.findByEmail(email);
  }

  create(data: NewUser): Promise<LeanUser> {
    return this.users.create(data);
  }

  async recordLogin(id: string, data: LoginProfile): Promise<LeanUser | null> {
    const user = await this.users.updateLoginProfile(id, data);
    this.cache.invalidate(id);
    return user;
  }

  findAll(): Promise<PublicUser[]> {
    return this.users.findAllPublic();
  }

  // Changes that may revoke admin rights run one at a time (across processes), so the check
  // "another active admin remains" cannot be invalidated by a concurrent change before the write.
  async update(id: string, dto: UpdateUserDto): Promise<PublicUser | null> {
    const updated = mayRevokeAdmin(dto)
      ? await this.withAdminChangeLock(() => this.applyUpdate(id, dto, true))
      : await this.applyUpdate(id, dto, false);
    // Disabling ends every session at once: no refresh will succeed, and the guard rejects the next request
    if (dto.status === DISABLED_STATUS) await this.refreshTokens.revokeAllForUser(id);
    this.cache.invalidate(id);
    return updated;
  }

  private async applyUpdate(id: string, dto: UpdateUserDto, guardLastAdmin: boolean): Promise<PublicUser | null> {
    const user = await this.users.findByIdLean(id);
    if (!user) throw new NotFoundException('User not found');
    if (guardLastAdmin && isActiveAdmin(user) && (await this.users.countActiveAdmins(id)) === 0) {
      throw new ConflictException('Cannot demote or disable the last active admin');
    }
    return this.users.updateRoleStatus(id, dto);
  }

  private async withAdminChangeLock<T>(fn: () => Promise<T>): Promise<T> {
    const holder = randomUUID();
    const deadline = Date.now() + ADMIN_CHANGE_LOCK_WAIT_MS;
    while (!(await this.locks.tryAcquire(ADMIN_CHANGE_LOCK, holder, ADMIN_CHANGE_LOCK_TTL_MS))) {
      if (Date.now() >= deadline) {
        throw new ConflictException('Another admin change is in progress, please try again');
      }
      await new Promise((resolve) => setTimeout(resolve, LOCK_RETRY_MS));
    }
    try {
      return await fn();
    } finally {
      await this.locks.release(ADMIN_CHANGE_LOCK, holder);
    }
  }
}
