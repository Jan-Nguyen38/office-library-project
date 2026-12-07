import { Model, Types } from 'mongoose';
import { MAX_SESSIONS_PER_USER, RefreshTokensService, REUSE_GRACE_MS, hashToken } from './refresh-tokens.service';
import { RefreshToken } from './schemas/refresh-token.schema';
import { createUsersTestingModule } from '../../../test/helpers/users-testing-module';

describe('RefreshTokensService', () => {
  let service: RefreshTokensService;
  let tokenModel: Model<RefreshToken>;
  let close: () => Promise<void>;
  const userId = new Types.ObjectId();

  beforeAll(async () => {
    const t = await createUsersTestingModule();
    service = t.moduleRef.get(RefreshTokensService);
    tokenModel = t.tokenModel;
    close = t.close;
  }, 60_000);

  afterAll(async () => {
    await close?.();
  });

  beforeEach(async () => {
    await tokenModel.deleteMany({});
  });

  const ageReplacement = (token: string, ms: number) =>
    tokenModel.updateOne({ tokenHash: hashToken(token) }, { replacedAt: new Date(Date.now() - ms) });

  it('startSession stores only the hash plus client metadata', async () => {
    const { token, familyId } = await service.startSession(userId, { userAgent: 'x'.repeat(300), ip: '1.2.3.4' });
    const row = await tokenModel.findOne({ familyId }).lean();
    expect(row?.tokenHash).toBe(hashToken(token));
    expect(row?.userAgent).toHaveLength(256);
    expect(row?.ip).toBe('1.2.3.4');
    expect(row?.replacedAt).toBeNull();
  });

  it('rotate issues a new token in the same family and marks the old one replaced', async () => {
    const { token, familyId } = await service.startSession(userId);
    const result = await service.rotate(token);
    expect(result).toMatchObject({ ok: true, userId: String(userId), familyId });
    if (!result.ok) throw new Error('expected ok');
    expect(result.token).not.toBe(token);
    const old = await tokenModel.findOne({ tokenHash: hashToken(token) }).lean();
    expect(old?.replacedAt).toBeInstanceOf(Date);
  });

  it('rejects unknown and expired tokens', async () => {
    expect(await service.rotate('nope')).toEqual({ ok: false, reason: 'unknown' });
    const { token } = await service.startSession(userId);
    await tokenModel.updateOne({ tokenHash: hashToken(token) }, { expiresAt: new Date(Date.now() - 1000) });
    expect(await service.rotate(token)).toEqual({ ok: false, reason: 'expired' });
  });

  it('racing rotations of one token share a single result', async () => {
    const { token } = await service.startSession(userId);
    const [a, b] = await Promise.all([service.rotate(token), service.rotate(token)]);
    expect(a).toEqual(b);
    // Within the grace window a straggler gets the same token too
    expect(await service.rotate(token)).toEqual(a);
  });

  it('issues a sibling when the replacement is not in memory but within the grace window', async () => {
    const { token, familyId } = await service.startSession(userId);
    await ageReplacement(token, 1000);
    const result = await service.rotate(token);
    expect(result).toMatchObject({ ok: true, familyId });
  });

  it('reuse after the grace window revokes the whole family', async () => {
    const { token, familyId } = await service.startSession(userId);
    const first = await service.rotate(token);
    expect(first.ok).toBe(true);
    await ageReplacement(token, REUSE_GRACE_MS + 1000);
    expect(await service.rotate(token)).toEqual({ ok: false, reason: 'reuse' });
    expect(await tokenModel.countDocuments({ familyId })).toBe(0);
  });

  it('caps sessions per user, ending the least recently used', async () => {
    const owner = new Types.ObjectId();
    const sessions = [];
    for (let i = 0; i <= MAX_SESSIONS_PER_USER; i++) {
      sessions.push(await service.startSession(owner));
      await new Promise((r) => setTimeout(r, 2));
    }
    const families = await tokenModel.distinct('familyId', { userId: owner });
    expect(families).toHaveLength(MAX_SESSIONS_PER_USER);
    expect(families).not.toContain(sessions[0].familyId);
  });

  it('revokeByToken ends the family; revokeAllForUser ends every session', async () => {
    const a = await service.startSession(userId);
    const b = await service.startSession(userId);
    await service.revokeByToken(a.token);
    expect(await tokenModel.countDocuments({ familyId: a.familyId })).toBe(0);
    expect(await tokenModel.countDocuments({ familyId: b.familyId })).toBe(1);
    await service.revokeByToken('unknown-token');
    await service.revokeAllForUser(String(userId));
    expect(await tokenModel.countDocuments({ userId })).toBe(0);
  });
});
