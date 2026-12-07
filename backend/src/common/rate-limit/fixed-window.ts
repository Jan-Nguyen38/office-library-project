const WINDOW_MS = 60_000;
const DEFAULT_MAX_KEYS = 10_000;

// Fixed-window counter (per minute) kept in process memory, so limits apply per backend instance.
// Memory is bounded: past maxKeys, expired windows are dropped first, then the oldest windows.
// Evicting a key resets its count, so pair a fine-grained limit with a coarse one (e.g. per IP).
export class FixedWindow {
  private readonly hits = new Map<string, { count: number; resetAt: number }>();

  constructor(
    private readonly limit: number,
    private readonly maxKeys = DEFAULT_MAX_KEYS,
  ) {}

  allow(key: string): boolean {
    const now = Date.now();
    const entry = this.hits.get(key);
    if (entry && entry.resetAt > now) {
      entry.count += 1;
      return entry.count <= this.limit;
    }
    // New window: re-insert so Map order stays oldest-window-first
    this.hits.delete(key);
    this.makeRoom(now);
    this.hits.set(key, { count: 1, resetAt: now + WINDOW_MS });
    return true;
  }

  get size(): number {
    return this.hits.size;
  }

  private makeRoom(now: number) {
    if (this.hits.size < this.maxKeys) return;
    for (const [k, v] of this.hits) if (v.resetAt <= now) this.hits.delete(k);
    // Still full: drop the oldest windows (Map iterates in insertion order)
    for (const k of this.hits.keys()) {
      if (this.hits.size < this.maxKeys) break;
      this.hits.delete(k);
    }
  }
}
