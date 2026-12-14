import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Types } from 'mongoose';
import { createHash, randomBytes, randomUUID } from 'crypto';
import { REFRESH_TTL_MS } from './users.constants';
import { FixedWindow } from '../../common/rate-limit/fixed-window';
import { LeanRefreshToken, RefreshTokenRepository } from './repositories/refresh-token.repository';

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
type RotateFail = { ok: false; reason: 'unknown' | 'expired' | 'reuse' | 'rate_limited' };
export type RotateResult = RotateOk | RotateFail;

const fail = (reason: RotateFail['reason']): RotateFail => ({ ok: false, reason });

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

  constructor(private readonly tokens: RefreshTokenRepository) {}

  async onModuleInit() {
    const deletedCount = await this.tokens.deleteLegacyRevoked();
    if (deletedCount) this.logger.log(`Removed ${deletedCount} revoked refresh tokens`);
  }

  // A new sign-in: a new family, then enforce the per-user session cap
  async startSession(userId: string | Types.ObjectId, meta: ClientMeta = {}) {
    const issued = await this.issue(userId, randomUUID(), meta);
    const surplus = await this.tokens.findSurplusFamilies(userId, MAX_SESSIONS_PER_USER);
    if (surplus.length) await this.revokeFamilies(surplus);
    return issued;
  }

  private async issue(userId: string | Types.ObjectId, familyId: string, meta: ClientMeta) {
    const token = randomBytes(32).toString('base64url');
    await this.tokens.create({
      userId,
      familyId,
      tokenHash: hashToken(token),
      expiresAt: new Date(Date.now() + REFRESH_TTL_MS),
      userAgent: (meta.userAgent ?? '').slice(0, 256),
      ip: meta.ip ?? '',
    });
    return { token, familyId };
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

  // Issues the next token of the row's family and remembers it for stragglers
  private async issueNext(tokenHash: string, row: LeanRefreshToken, meta: ClientMeta): Promise<RotateOk> {
    const next = await this.issue(row.userId, row.familyId, meta);
    return this.remember(tokenHash, { ok: true, userId: String(row.userId), familyId: row.familyId, token: next.token });
  }

  private async rotateOnce(tokenHash: string, meta: ClientMeta): Promise<RotateResult> {
    const now = new Date();
    let existing = await this.tokens.findByHash(tokenHash);
    if (!existing || existing.revokedAt) return fail('unknown');
    if (existing.expiresAt <= now) return fail('expired');

    if (!existing.replacedAt) {
      // Counted before anything is written, so a limited request leaves the token usable
      if (!this.familyLimit.allow(existing.familyId)) return fail('rate_limited');
      const claimed = await this.tokens.claim(existing._id, now);
      if (claimed) return this.issueNext(tokenHash, claimed, meta);
      // Another process claimed it between the read and the claim, or the family just ended
      existing = await this.tokens.findByHash(tokenHash);
      if (!existing?.replacedAt) return fail('unknown');
    }

    if (now.getTime() - existing.replacedAt.getTime() <= REUSE_GRACE_MS) {
      return this.shareRecentRotation(tokenHash, existing, now, meta);
    }

    await this.revokeFamily(existing.familyId);
    this.logger.warn(`Refresh token reuse detected: user=${String(existing.userId)} family=${existing.familyId} ip=${meta.ip ?? ''}`);
    return fail('reuse');
  }

  // Lost the race (the DB just confirmed: replaced within the grace window): hand out the token
  // that rotation produced. If another process (or this one before a restart) rotated it, the new
  // token is not in memory and cannot be rebuilt from its hash: issue one sibling and share it.
  private async shareRecentRotation(
    tokenHash: string,
    existing: LeanRefreshToken,
    now: Date,
    meta: ClientMeta,
  ): Promise<RotateResult> {
    const cached = this.recent.get(tokenHash);
    if (cached && cached.until > now.getTime()) return cached.result;
    if (!this.familyLimit.allow(existing.familyId)) return fail('rate_limited');
    return this.issueNext(tokenHash, existing, meta);
  }

  // Ends a session: every token of the family stops working at once
  async revokeFamily(familyId: string) {
    await this.revokeFamilies([familyId]);
  }

  private async revokeFamilies(familyIds: string[]) {
    const ended = new Set(familyIds);
    this.forget((r) => ended.has(r.familyId));
    await this.tokens.deleteFamilies(familyIds);
  }

  // Logout: end the family of the presented token, whatever its state
  async revokeByToken(token: string) {
    const familyId = await this.tokens.findFamilyIdByHash(hashToken(token));
    if (familyId) await this.revokeFamily(familyId);
  }

  async revokeAllForUser(userId: string | Types.ObjectId) {
    this.forget((r) => r.userId === String(userId));
    await this.tokens.deleteByUser(userId);
  }
}
