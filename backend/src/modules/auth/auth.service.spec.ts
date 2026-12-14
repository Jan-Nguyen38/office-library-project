import { jest } from '@jest/globals';
import { HttpException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Model } from 'mongoose';
import { AuthService } from './auth.service';
import { UsersService } from '../users/users.service';
import { RefreshTokensService, hashToken } from '../users/refresh-tokens.service';
import { User } from '../users/schemas/user.schema';
import { RefreshToken } from '../users/schemas/refresh-token.schema';
import { createAuthTestingModule } from '../../../test/helpers/auth-testing-module';
import { identity } from '../../../test/helpers/test-app';

const meta = { userAgent: 'jest', ip: '10.0.0.1' };

describe('AuthService', () => {
  let auth: AuthService;
  let jwt: JwtService;
  let users: UsersService;
  let refreshTokens: RefreshTokensService;
  let userModel: Model<User>;
  let tokenModel: Model<RefreshToken>;
  let close: () => Promise<void>;

  beforeAll(async () => {
    const t = await createAuthTestingModule();
    auth = t.moduleRef.get(AuthService);
    jwt = t.moduleRef.get(JwtService);
    users = t.moduleRef.get(UsersService);
    refreshTokens = t.moduleRef.get(RefreshTokensService);
    userModel = t.userModel;
    tokenModel = t.tokenModel;
    close = t.close;
  }, 60_000);

  afterAll(async () => {
    await close?.();
  });

  beforeEach(async () => {
    jest.restoreAllMocks();
    await userModel.deleteMany({});
    await tokenModel.deleteMany({});
  });

  const signInOk = async (email: string, overrides = {}) => {
    const result = await auth.completeLogin(identity(email, overrides), meta);
    if ('error' in result) throw new Error(`unexpected ${result.error}`);
    return result;
  };

  describe('completeLogin', () => {
    it('rejects a disallowed account and stores nothing', async () => {
      expect(await auth.completeLogin(identity('x@other.test'), meta)).toEqual({ error: 'domain' });
      expect(await userModel.countDocuments()).toBe(0);
    });

    it('registers a new user with role user and opens a session', async () => {
      const pair = await signInOk('new@acme.test');
      const user = await userModel.findOne({ email: 'new@acme.test' }).lean();
      expect(user).toMatchObject({ provider: 'google', providerId: 'sub-new@acme.test', role: 'user', status: 'active' });
      expect(jwt.verify<{ sub: string }>(pair.accessToken).sub).toBe(String(user?._id));
      const row = await tokenModel.findOne({ tokenHash: hashToken(pair.refreshToken) }).lean();
      expect(row).toMatchObject({ userId: user?._id, userAgent: 'jest', ip: '10.0.0.1' });
    });

    it('registers an ADMIN_EMAILS address as admin', async () => {
      await signInOk('boss@acme.test');
      expect((await userModel.findOne({ email: 'boss@acme.test' }).lean())?.role).toBe('admin');
    });

    it('updates the profile of a returning user and promotes a listed admin, never demotes', async () => {
      await userModel.create([
        { provider: 'google', providerId: 'sub-boss@acme.test', email: 'old@acme.test', name: 'Old', role: 'user' },
        { provider: 'google', providerId: 'sub-adm@acme.test', email: 'adm@acme.test', role: 'admin' },
      ]);
      await signInOk('boss@acme.test', { sub: 'sub-boss@acme.test', name: 'Boss' });
      expect(await userModel.findOne({ providerId: 'sub-boss@acme.test' }).lean()).toMatchObject({
        email: 'boss@acme.test',
        name: 'Boss',
        role: 'admin',
      });
      await signInOk('adm@acme.test');
      expect((await userModel.findOne({ email: 'adm@acme.test' }).lean())?.role).toBe('admin');
    });

    it('refuses a disabled user', async () => {
      await userModel.create({ provider: 'google', providerId: 'sub-off@acme.test', email: 'off@acme.test', status: 'disabled' });
      expect(await auth.completeLogin(identity('off@acme.test'), meta)).toEqual({ error: 'disabled' });
    });

    it('reports a conflict when the email belongs to another account', async () => {
      await userModel.create({ provider: 'google', providerId: 'someone-else', email: 'taken@acme.test' });
      // New identity with a taken email
      expect(await auth.completeLogin(identity('taken@acme.test'), meta)).toEqual({ error: 'conflict' });
      // Returning user whose Google email changed to a taken one
      await userModel.create({ provider: 'google', providerId: 'sub-mover', email: 'mover@acme.test' });
      expect(await auth.completeLogin(identity('taken@acme.test', { sub: 'sub-mover' }), meta)).toEqual({
        error: 'conflict',
      });
    });

    it('fails (throws) when the user disappears during sign-in', async () => {
      await userModel.create({ provider: 'google', providerId: 'sub-gone@acme.test', email: 'gone@acme.test' });
      jest.spyOn(users, 'recordLogin').mockResolvedValueOnce(null);
      await expect(auth.completeLogin(identity('gone@acme.test'), meta)).rejects.toBeDefined();
      expect(await tokenModel.countDocuments()).toBe(0);
    });
  });

  describe('refresh', () => {
    it('rotates into a new pair', async () => {
      const first = await signInOk('r@acme.test');
      const next = await auth.refresh(first.refreshToken, meta);
      expect(next.refreshToken).not.toBe(first.refreshToken);
      expect(jwt.verify<{ sub: string }>(next.accessToken).sub).toBe(jwt.verify<{ sub: string }>(first.accessToken).sub);
    });

    it('rejects an unknown token with 401', async () => {
      await expect(auth.refresh('nope', meta)).rejects.toThrow(new UnauthorizedException('Session expired, please sign in again'));
    });

    it('maps a rate-limited rotation to 429', async () => {
      jest.spyOn(refreshTokens, 'rotate').mockResolvedValueOnce({ ok: false, reason: 'rate_limited' });
      const err = await auth.refresh('x', meta).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(HttpException);
      expect((err as HttpException).getStatus()).toBe(429);
    });

    it('ends the session of a user disabled since sign-in', async () => {
      const pair = await signInOk('d@acme.test');
      await userModel.updateOne({ email: 'd@acme.test' }, { status: 'disabled' });
      // Bypass the 30 s auth cache the way an admin update does
      const user = await userModel.findOne({ email: 'd@acme.test' }).lean();
      await users.update(String(user?._id), { status: 'disabled' });
      await expect(auth.refresh(pair.refreshToken, meta)).rejects.toThrow(UnauthorizedException);
      expect(await tokenModel.countDocuments({ userId: user?._id })).toBe(0);
    });
  });

  describe('logout', () => {
    it('revokes the family of the presented token and ignores a missing one', async () => {
      const pair = await signInOk('l@acme.test');
      await auth.logout(undefined);
      expect(await tokenModel.countDocuments()).toBe(1);
      await auth.logout(pair.refreshToken);
      expect(await tokenModel.countDocuments()).toBe(0);
    });
  });
});
