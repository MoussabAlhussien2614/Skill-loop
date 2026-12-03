import { Injectable } from '@nestjs/common';
import { AppException } from '../common/app.exception.js';

const MAX_REQUESTS = 5;
const WINDOW_MS = 60 * 60 * 1000;
const SWEEP_ABOVE = 10_000;

/**
 * Limits reset-email requests per email + IP. It counts every request, whether the email
 * exists or not, so the limit never reveals which emails are registered (AUTH-11).
 * In memory (single instance), like the login limiter.
 */
@Injectable()
export class ForgotPasswordLimiter {
  private readonly hits = new Map<string, number[]>();

  hit(email: string, ip: string): void {
    const key = `${email}|${ip}`;
    const now = Date.now();
    const recent = this.recent(key, now);

    if (recent.length >= MAX_REQUESTS) {
      const wait = Math.ceil((recent[0] + WINDOW_MS - now) / 1000);
      throw new AppException(429, 'RATE_LIMITED', 'Too many requests. Try again later.', undefined, wait);
    }
    this.hits.set(key, [...recent, now]);
    if (this.hits.size > SWEEP_ABOVE) this.sweep(now);
  }

  private recent(key: string, now: number): number[] {
    return (this.hits.get(key) ?? []).filter((time) => time > now - WINDOW_MS);
  }

  private sweep(now: number): void {
    for (const key of this.hits.keys()) {
      if (this.recent(key, now).length === 0) this.hits.delete(key);
    }
  }
}