import { Injectable } from '@nestjs/common';
import { AppException } from './app.exception.js';

interface Entry {
  times: number[];
  windowMs: number;
}

/** Sliding-window limiter, in memory (single instance). One counter per bucket + key. */
@Injectable()
export class RateLimiter {
  private readonly entries = new Map<string, Entry>();

  /** Counts this request, or throws RATE_LIMITED with Retry-After when the limit is reached. */
  hit(bucket: string, key: string, max: number, windowMs: number): void {
    const id = `${bucket}|${key}`;
    const now = Date.now();
    const recent = (this.entries.get(id)?.times ?? []).filter((time) => time > now - windowMs);

    if (recent.length >= max) {
      const wait = Math.ceil((recent[0] + windowMs - now) / 1000);
      throw new AppException(429, 'RATE_LIMITED', 'Too many requests. Try again later.', undefined, wait);
    }
    this.entries.set(id, { times: [...recent, now], windowMs });
    if (this.entries.size > 10_000) this.sweep(now);
  }

  private sweep(now: number): void {
    for (const [id, entry] of this.entries) {
      if (entry.times.every((time) => time <= now - entry.windowMs)) this.entries.delete(id);
    }
  }
}