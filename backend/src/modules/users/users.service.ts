import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  OnApplicationBootstrap,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model } from 'mongoose';
import { AuthUser, User, UserDocument } from './schemas/user.schema';
import { UpdateUserDto } from './dto/update-user.dto';
import { RefreshTokensService } from './refresh-tokens.service';
import { UserCacheService } from './user-cache.service';

const PUBLIC_FIELDS = '_id email name avatarUrl role status lastLoginAt createdAt';

export const toAuthUser = (u: UserDocument | (User & { _id: unknown })): AuthUser => ({
  _id: String(u._id),
  email: u.email,
  name: u.name,
  avatarUrl: u.avatarUrl,
  role: u.role,
  status: u.status,
});

@Injectable()
export class UsersService implements OnApplicationBootstrap {
  private readonly logger = new Logger(UsersService.name);

  constructor(
    @InjectModel(User.name) private readonly userModel: Model<User>,
    private readonly refreshTokens: RefreshTokensService,
    private readonly cache: UserCacheService,
  ) {}

  async onApplicationBootstrap() {
    const admins = await this.countActiveAdmins();
    if (admins === 0) {
      this.logger.warn('No active admin exists. Add an email to ADMIN_EMAILS and sign in with it.');
    }
  }

  countActiveAdmins() {
    return this.userModel.countDocuments({ role: 'admin', status: 'active' });
  }

  // Used by JwtStrategy on every request. Returns null for unknown or disabled users.
  async findActiveForAuth(id: string): Promise<AuthUser | null> {
    const cached = this.cache.get(id);
    if (cached !== undefined) return cached;
    const user = isValidObjectId(id) ? await this.userModel.findById(id).lean() : null;
    const result = user && user.status === 'active' ? toAuthUser(user) : null;
    this.cache.set(id, result);
    return result;
  }

  findByProvider(provider: string, providerId: string) {
    return this.userModel.findOne({ provider, providerId });
  }

  findByEmail(email: string) {
    return this.userModel.findOne({ email: email.toLowerCase() });
  }

  create(data: Pick<User, 'provider' | 'providerId' | 'email' | 'name' | 'avatarUrl' | 'role'>) {
    return this.userModel.create({ ...data, status: 'active', lastLoginAt: new Date() });
  }

  async recordLogin(id: string, data: Partial<Pick<User, 'email' | 'name' | 'avatarUrl' | 'role'>>) {
    const user = await this.userModel.findByIdAndUpdate(id, { ...data, lastLoginAt: new Date() }, { new: true });
    this.cache.invalidate(id);
    return user;
  }

  findAll() {
    return this.userModel.find().select(PUBLIC_FIELDS).sort({ createdAt: -1 }).lean();
  }

  async update(id: string, dto: UpdateUserDto) {
    if (!isValidObjectId(id)) throw new BadRequestException('Invalid user ID');
    const user = await this.userModel.findById(id);
    if (!user) throw new NotFoundException('User not found');

    const losesAdmin =
      user.role === 'admin' &&
      user.status === 'active' &&
      ((dto.role !== undefined && dto.role !== 'admin') || dto.status === 'disabled');
    if (losesAdmin && (await this.countActiveAdmins()) <= 1) {
      throw new ConflictException('Cannot demote or disable the last active admin');
    }

    const updated = await this.userModel.findByIdAndUpdate(id, dto, { new: true }).select(PUBLIC_FIELDS).lean();
    // Disabling ends every session at once: no refresh will succeed, and the guard rejects the next request
    if (dto.status === 'disabled') await this.refreshTokens.revokeAllForUser(id);
    this.cache.invalidate(id);
    return updated;
  }
}
