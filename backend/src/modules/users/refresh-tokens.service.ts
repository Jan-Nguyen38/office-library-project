import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { createHash, randomBytes, randomUUID } from 'crypto';
import { RefreshToken } from './schemas/refresh-token.schema';
import { REFRESH_TTL_MS } from '../auth/cookies';
import { FixedWindow } from '../../core/fixed-window';

// A token replaced less than this long ago is still honoured (parallel requests, two tabs)
export const REUSE_GRACE_MS = 30_000;
// New tokens one session (family) may mint per minute. Normal use is one per 15 minutes, and
// racing requests share one rotation, so only a script hammering /auth/refresh reaches this.
export const REFRESH_PER_FAMILY_PER_MIN = 10;
// Signed-in sessions (browsers/devices) per user; a new sign-in beyond this ends the least recently used
export const MAX_SESSIONS_PER_USER = 10;

export interface ClientMeta {
  userAgent?: string;
  ip?: string;
}

type RotateOk = { ok: true; userId: string; familyId: string; token: string };
export type RotateResult = RotateOk | { ok: false; reason: 'unknown' | 'expired' | 'reuse' | 'rate_limited' };

// Refresh tokens are 256-bit random values, so a fast SHA-256 is enough: there is nothing to brute-force
export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

// Row lifecycle: each sign-in starts a family; each rotation adds one row and marks the previous one
// replaced (kept until its TTL so reuse can be detected). Ending a family (logout, theft, disabled
// user, session cap) deletes its rows outright: an unknown token is rejected exactly like a revoked one.
@Injectable()
export class RefreshTokensService implements OnModuleInit {
  private readonly logger = new Logger(RefreshTokensService.name);

  // Requests racing with the same token share one rotation instead of each minting a token.
  // Bursts are normal: Next.js prefetches, several windows sharing one cookie jar, resume redirects.
  private readonly inflight = new Map<string, Promise<RotateResult>>();
  // The result of a recent rotation, keyed by the hash of the token it replaced, so stragglers inside
  // the grace window get the same new token. Used only after the DB confirms the grace window. The raw
  // token stays in process memory only, for at most REUSE_GRACE_MS, and is dropped when its family ends.
  private readonly recent = new Map<string, { result: RotateOk; until: number }>();
  private readonly familyLimit = new FixedWindow(REFRESH_PER_FAMILY_PER_MIN);

  constructor(@InjectModel(RefreshToken.name) private readonly model: Model<RefreshToken>) {}

  // Rows revoked by older versions (which marked instead of deleting) serve no purpose any more
  async onModuleInit() {
    const { deletedCount } = await this.model.deleteMany({ revokedAt: { $ne: null } });
    if (deletedCount) this.logger.log(`Removed ${deletedCount} revoked refresh tokens`);
  }

  // A new sign-in: a new family, then enforce the per-user session cap
  async startSession(userId: string | Types.ObjectId, meta: ClientMeta = {}) {
    const issued = await this.issue(userId, randomUUID(), meta);
    await this.enforceSessionCap(userId);
    return issued;
  }

  private async issue(userId: string | Types.ObjectId, familyId: string, meta: ClientMeta) {
    const token = randomBytes(32).toString('base64url');
    await this.model.create({
      userId,
      familyId,
      tokenHash: hashToken(token),
      expiresAt: new Date(Date.now() + REFRESH_TTL_MS),
      userAgent: (meta.userAgent ?? '').slice(0, 256),
      ip: meta.ip ?? '',
    });
    return { token, familyId };
  }

  // Sessions are ranked by their newest live token, i.e. by last use
  private async enforceSessionCap(userId: string | Types.ObjectId) {
    const surplus = await this.model.aggregate<{ _id: string }>([
      { $match: { userId: new Types.ObjectId(String(userId)), replacedAt: null, revokedAt: null, expiresAt: { $gt: new Date() } } },
      { $group: { _id: '$familyId', lastUsed: { $max: '$createdAt' } } },
      { $sort: { lastUsed: -1 } },
      { $skip: MAX_SESSIONS_PER_USER },
    ]);
    if (surplus.length) await this.revokeFamilies(surplus.map((f) => f._id));
  }

  rotate(token: string, meta: ClientMeta = {}): Promise<RotateResult> {
    const tokenHash = hashToken(token);
    const pending = this.inflight.get(tokenHash);
    if (pending) return pending;
    const run = this.rotateOnce(tokenHash, meta).finally(() => this.inflight.delete(tokenHash));
    this.inflight.set(tokenHash, run);
    return run;
  }

  private remember(tokenHash: string, result: RotateOk) {
    const now = Date.now();
    for (const [key, entry] of this.recent) if (entry.until <= now) this.recent.delete(key);
    this.recent.set(tokenHash, { result, until: now + REUSE_GRACE_MS });
    return result;
  }

  private forget(match: (result: RotateOk) => boolean) {
    for (const [key, entry] of this.recent) if (match(entry.result)) this.recent.delete(key);
  }

  private async rotateOnce(tokenHash: string, meta: ClientMeta): Promise<RotateResult> {
    const now = new Date();
    let existing = await this.model.findOne({ tokenHash });
    if (!existing || existing.revokedAt) return { ok: false, reason: 'unknown' };
    if (existing.expiresAt <= now) return { ok: false, reason: 'expired' };

    if (!existing.replacedAt) {
      // Counted before anything is written, so a limited request leaves the token usable
      if (!this.familyLimit.allow(existing.familyId)) return { ok: false, reason: 'rate_limited' };
      // Atomic claim: of two requests (even in different processes) with the same token, one wins
      const claimed = await this.model.findOneAndUpdate(
        { _id: existing._id, replacedAt: null, revokedAt: null },
        { $set: { replacedAt: now } },
      );
      if (claimed) {
        const next = await this.issue(claimed.userId, claimed.familyId, meta);
        return this.remember(tokenHash, { ok: true, userId: String(claimed.userId), familyId: claimed.familyId, token: next.token });
      }
      // Another process claimed it between the read and the claim, or the family just ended
      existing = await this.model.findOne({ tokenHash });
      if (!existing?.replacedAt) return { ok: false, reason: 'unknown' };
    }

    if (now.getTime() - existing.replacedAt.getTime() <= REUSE_GRACE_MS) {
      // Lost the race (the DB just confirmed: replaced within the grace window): hand out the
      // token that rotation produced.
      const cached = this.recent.get(tokenHash);
      if (cached && cached.until > now.getTime()) return cached.result;
      // Rotated by another process (or before a restart), so its new token is not in memory here and
      // cannot be rebuilt from the stored hash: issue one sibling in the same family and share it.
      if (!this.familyLimit.allow(existing.familyId)) return { ok: false, reason: 'rate_limited' };
      const sibling = await this.issue(existing.userId, existing.familyId, meta);
      return this.remember(tokenHash, { ok: true, userId: String(existing.userId), familyId: existing.familyId, token: sibling.token });
    }

    await this.revokeFamily(existing.familyId);
    this.logger.warn(`Refresh token reuse detected: user=${String(existing.userId)} family=${existing.familyId} ip=${meta.ip ?? ''}`);
    return { ok: false, reason: 'reuse' };
  }

  // Ends a session: every token of the family stops working at once
  async revokeFamily(familyId: string) {
    await this.revokeFamilies([familyId]);
  }

  private async revokeFamilies(familyIds: string[]) {
    const ended = new Set(familyIds);
    this.forget((r) => ended.has(r.familyId));
    await this.model.deleteMany({ familyId: { $in: familyIds } });
  }

  // Logout: end the family of the presented token, whatever its state
  async revokeByToken(token: string) {
    const found = await this.model.findOne({ tokenHash: hashToken(token) }).select('familyId');
    if (found) await this.revokeFamily(found.familyId);
  }

  async revokeAllForUser(userId: string | Types.ObjectId) {
    this.forget((r) => r.userId === String(userId));
    await this.model.deleteMany({ userId });
  }
}
