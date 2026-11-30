import { RateLimiter } from './rate-limiter.js';

describe('RateLimiter', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('blocks after max hits, per bucket and key, then opens again', () => {
    const limiter = new RateLimiter();
    for (let i = 0; i < 3; i++) limiter.hit('register', '1.1.1.1', 3, 60_000);
    expect(() => limiter.hit('register', '1.1.1.1', 3, 60_000)).toThrow();
    expect(() => limiter.hit('register', '2.2.2.2', 3, 60_000)).not.toThrow();
    expect(() => limiter.hit('other', '1.1.1.1', 3, 60_000)).not.toThrow();

    vi.advanceTimersByTime(60_001);
    expect(() => limiter.hit('register', '1.1.1.1', 3, 60_000)).not.toThrow();
  });
});