import { ConflictException, NotFoundException } from '@nestjs/common';
import { Model, Types } from 'mongoose';
import { UsersService } from './users.service';
import { RefreshTokensService } from './refresh-tokens.service';
import { User } from './schemas/user.schema';
import { RefreshToken } from './schemas/refresh-token.schema';
import { createUsersTestingModule, userData } from '../../../test/helpers/users-testing-module';

describe('UsersService', () => {
  let service: UsersService;
  let refreshTokens: RefreshTokensService;
  let userModel: Model<User>;
  let tokenModel: Model<RefreshToken>;
  let close: () => Promise<void>;

  beforeAll(async () => {
    const t = await createUsersTestingModule();
    service = t.moduleRef.get(UsersService);
    refreshTokens = t.moduleRef.get(RefreshTokensService);
    userModel = t.userModel;
    tokenModel = t.tokenModel;
    close = t.close;
  }, 60_000);

  afterAll(async () => {
    await close?.();
  });

  beforeEach(async () => {
    await userModel.deleteMany({});
    await tokenModel.deleteMany({});
  });

  describe('findActiveForAuth', () => {
    it('returns the AuthUser shape for an active user', async () => {
      const u = await userModel.create(userData({ name: 'Ann', role: 'admin' }));
      const found = await service.findActiveForAuth(String(u._id));
      expect(found).toEqual({
        _id: String(u._id),
        email: u.email,
        name: 'Ann',
        avatarUrl: '',
        role: 'admin',
        status: 'active',
      });
    });

    it('returns null for disabled, unknown and malformed ids', async () => {
      const u = await userModel.create(userData({ status: 'disabled' }));
      expect(await service.findActiveForAuth(String(u._id))).toBeNull();
      expect(await service.findActiveForAuth(new Types.ObjectId().toString())).toBeNull();
      expect(await service.findActiveForAuth('not-an-id')).toBeNull();
    });

    it('serves repeat lookups from the cache', async () => {
      const u = await userModel.create(userData());
      const id = String(u._id);
      expect(await service.findActiveForAuth(id)).not.toBeNull();
      // Changed behind the service's back: the cached entry still answers
      await userModel.updateOne({ _id: u._id }, { status: 'disabled' });
      expect(await service.findActiveForAuth(id)).not.toBeNull();
    });
  });

  describe('lookups used by sign-in', () => {
    it('finds by provider identity and by email (case-insensitive)', async () => {
      const u = await userModel.create(userData({ providerId: 'abc', email: 'mixed@acme.test' }));
      expect(String((await service.findByProvider('google', 'abc'))?._id)).toBe(String(u._id));
      expect(await service.findByProvider('google', 'nope')).toBeNull();
      expect(String((await service.findByEmail('MIXED@acme.test'))?._id)).toBe(String(u._id));
      expect(await service.findByEmail('none@acme.test')).toBeNull();
    });

    it('create stores an active user with lastLoginAt', async () => {
      const { status: _s, ...data } = userData({ email: 'new@acme.test' });
      const created = await service.create(data);
      expect(created._id).toBeInstanceOf(Types.ObjectId);
      expect(created.status).toBe('active');
      expect(created.lastLoginAt).toBeInstanceOf(Date);
    });

    it('recordLogin updates the profile, bumps lastLoginAt and drops the cache entry', async () => {
      const u = await userModel.create(userData({ name: 'Old' }));
      const id = String(u._id);
      await service.findActiveForAuth(id);
      const updated = await service.recordLogin(id, { name: 'New', role: 'admin' });
      expect(updated).toMatchObject({ name: 'New', role: 'admin' });
      expect(updated?.lastLoginAt).toBeInstanceOf(Date);
      expect(await service.findActiveForAuth(id)).toMatchObject({ name: 'New', role: 'admin' });
    });
  });

  describe('findAll', () => {
    it('returns public fields only, newest first', async () => {
      const a = await userModel.create(userData());
      await new Promise((r) => setTimeout(r, 5));
      const b = await userModel.create(userData());
      const all = await service.findAll();
      expect(all.map((u) => String(u._id))).toEqual([String(b._id), String(a._id)]);
      expect(Object.keys(all[0]).sort()).toEqual(
        ['_id', 'avatarUrl', 'createdAt', 'email', 'name', 'role', 'status'].sort(),
      );
      expect(all[0]).not.toHaveProperty('provider');
      expect(all[0]).not.toHaveProperty('providerId');
    });
  });

  describe('update', () => {
    it('treats a malformed or unknown id as not found (HTTP 400 for malformed ids comes from ParseObjectIdPipe)', async () => {
      await expect(service.update('bad', {})).rejects.toThrow(new NotFoundException('User not found'));
      await expect(service.update(new Types.ObjectId().toString(), {})).rejects.toThrow(
        new NotFoundException('User not found'),
      );
    });

    it('changes role and returns the public fields', async () => {
      const u = await userModel.create(userData());
      const updated = await service.update(String(u._id), { role: 'admin' });
      expect(updated).toMatchObject({ _id: u._id, role: 'admin', status: 'active', email: u.email });
      expect(updated).not.toHaveProperty('providerId');
    });

    it('refuses to demote or disable the last active admin', async () => {
      const admin = await userModel.create(userData({ role: 'admin' }));
      await userModel.create(userData({ role: 'admin', status: 'disabled' }));
      for (const dto of [{ role: 'user' as const }, { status: 'disabled' as const }]) {
        await expect(service.update(String(admin._id), dto)).rejects.toThrow(
          new ConflictException('Cannot demote or disable the last active admin'),
        );
      }
      expect(await service.countActiveAdmins()).toBe(1);
    });

    it('allows demoting an admin while another active admin remains', async () => {
      const a = await userModel.create(userData({ role: 'admin' }));
      await userModel.create(userData({ role: 'admin' }));
      await expect(service.update(String(a._id), { role: 'user' })).resolves.toMatchObject({ role: 'user' });
      expect(await service.countActiveAdmins()).toBe(1);
    });

    it('lets the last admin keep the role (no-op change)', async () => {
      const a = await userModel.create(userData({ role: 'admin' }));
      await expect(service.update(String(a._id), { role: 'admin', status: 'active' })).resolves.toMatchObject({
        role: 'admin',
      });
    });

    it('disabling a user ends all their sessions and drops the cache entry', async () => {
      const u = await userModel.create(userData());
      const id = String(u._id);
      await refreshTokens.startSession(id);
      await refreshTokens.startSession(id);
      expect(await service.findActiveForAuth(id)).not.toBeNull();
      await service.update(id, { status: 'disabled' });
      expect(await tokenModel.countDocuments({ userId: u._id })).toBe(0);
      expect(await service.findActiveForAuth(id)).toBeNull();
    });

    it('never leaves zero active admins under concurrent demotions', async () => {
      const admins = await userModel.create([userData({ role: 'admin' }), userData({ role: 'admin' })]);
      const results = await Promise.allSettled(
        admins.flatMap((a) => [
          service.update(String(a._id), { role: 'user' }),
          service.update(String(a._id), { status: 'disabled' }),
        ]),
      );
      expect(results.some((r) => r.status === 'fulfilled')).toBe(true);
      for (const r of results) {
        if (r.status === 'rejected') expect(r.reason).toBeInstanceOf(ConflictException);
      }
      expect(await service.countActiveAdmins()).toBe(1);
    });
  });
});
