import { Injectable } from '@nestjs/common';
import type { AuthUser } from './schemas/user.schema';

const TTL_MS = 30_000;
const MAX_ENTRIES = 5_000;

// Short-lived per-process cache for the user lookup JwtStrategy does on every request.
// Entries are dropped on any role/status change made through this process.
@Injectable()
export class UserCacheService {
  private readonly entries = new Map<string, { user: AuthUser | null; expiresAt: number }>();

  get(id: string): AuthUser | null | undefined {
    const hit = this.entries.get(id);
    if (!hit) return undefined;
    if (hit.expiresAt <= Date.now()) {
      this.entries.delete(id);
      return undefined;
    }
    return hit.user;
  }

  set(id: string, user: AuthUser | null) {
    if (this.entries.size >= MAX_ENTRIES) this.entries.clear();
    this.entries.set(id, { user, expiresAt: Date.now() + TTL_MS });
  }

  invalidate(id: string) {
    this.entries.delete(id);
  }
}
