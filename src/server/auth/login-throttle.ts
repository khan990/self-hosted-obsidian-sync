import { Injectable } from '@nestjs/common';

const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILURES = 10;

/**
 * Slows down password guessing: after ten failed sign-ins for a user name
 * within fifteen minutes, further attempts for that name are refused until
 * the window has passed. Kept in memory, so a restart clears it.
 */
@Injectable()
export class LoginThrottle {
  private readonly failures = new Map<string, number[]>();

  blocked(name: string, now = Date.now()): boolean {
    return this.recent(name, now).length >= MAX_FAILURES;
  }

  failed(name: string, now = Date.now()): void {
    const recent = this.recent(name, now);
    recent.push(now);
    this.failures.set(name, recent);
    // Names are attacker-supplied, so forget the ones whose window has passed.
    if (this.failures.size > 10_000) {
      for (const key of this.failures.keys()) if (this.recent(key, now).length === 0) this.failures.delete(key);
    }
  }

  succeeded(name: string): void {
    this.failures.delete(name);
  }

  private recent(name: string, now: number): number[] {
    return (this.failures.get(name) ?? []).filter((at) => now - at < WINDOW_MS);
  }
}
