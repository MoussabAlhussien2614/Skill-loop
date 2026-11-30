import { Injectable } from '@nestjs/common';
import { AppException } from '../common/app.exception.js';

const MAX_FAILURES = 5;
const WINDOW_MS = 15 * 60 * 1000;
const SWEEP_ABOVE = 10_000;

/** AUTH-R4: 5 failed logins per 15 minutes for each email + IP. In memory (single instance). */
@Injectable()
export class LoginAttemptsService {
  private readonly failures = new Map<string, number[]>();

  assertAllowed(email: string, ip: string): void {
    const recent = this.recent(this.key(email, ip));
    if (recent.length < MAX_FAILURES) return;
    const wait = Math.ceil((recent[0] + WINDOW_MS - Date.now()) / 1000);
    throw new AppException(429, 'RATE_LIMITED', 'Too many failed attempts. Try again later.', undefined, wait);
  }

  recordFailure(email: string, ip: string): void {
    const key = this.key(email, ip);
    this.failures.set(key, [...this.recent(key), Date.now()]);
    if (this.failures.size > SWEEP_ABOVE) this.sweep();
  }

  reset(email: string, ip: string): void {
    this.failures.delete(this.key(email, ip));
  }

  private key(email: string, ip: string): string {
    return `${email}|${ip}`;
  }

  private recent(key: string): number[] {
    const cutoff = Date.now() - WINDOW_MS;
    return (this.failures.get(key) ?? []).filter((time) => time > cutoff);
  }

  private sweep(): void {
    for (const key of this.failures.keys()) {
      if (this.recent(key).length === 0) this.failures.delete(key);
    }
  }
}