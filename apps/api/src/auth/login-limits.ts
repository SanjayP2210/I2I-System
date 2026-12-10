/** Failures per key in a sliding window; refused once the limit is reached, until the oldest failure ages out. */
export class FailureWindow {
  private hits = new Map<string, number[]>();
  constructor(readonly max: number, readonly windowMs: number) {}

  private recent(key: string, now: number) {
    const list = (this.hits.get(key) ?? []).filter((t) => now - t < this.windowMs);
    if (list.length) this.hits.set(key, list); else this.hits.delete(key);
    return list;
  }

  add(key: string, now = Date.now()) {
    this.hits.set(key, [...this.recent(key, now), now]);
  }

  /** Milliseconds until this key may try again; 0 when it may try now. */
  blockedFor(key: string, now = Date.now()): number {
    const list = this.recent(key, now);
    return list.length >= this.max ? list[list.length - this.max] + this.windowMs - now : 0;
  }

  clear() { this.hits.clear(); }
}

/** The refusal shown on the sign-in page. */
export function lockMessage(waitMs: number, where = 'for this username'): string {
  const minutes = Math.max(1, Math.ceil(waitMs / 60_000));
  return `Too many failed sign-ins ${where}. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}, or ask an administrator to reset your password.`;
}
