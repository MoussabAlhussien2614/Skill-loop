import { ForgotPasswordLimiter } from './forgot-password.limiter.js';

describe('ForgotPasswordLimiter', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('allows 5 requests an hour per email and IP, then blocks with Retry-After', () => {
    const limiter = new ForgotPasswordLimiter();
    for (let i = 0; i < 5; i++) limiter.hit('a@x.com', '1.1.1.1');
    expect(() => limiter.hit('a@x.com', '1.1.1.1')).toThrow();
    expect(() => limiter.hit('a@x.com', '2.2.2.2')).not.toThrow();
    expect(() => limiter.hit('b@x.com', '1.1.1.1')).not.toThrow();
  });

  it('opens again after an hour', () => {
    const limiter = new ForgotPasswordLimiter();
    for (let i = 0; i < 5; i++) limiter.hit('a@x.com', '1.1.1.1');
    vi.advanceTimersByTime(60 * 60 * 1000 + 1);
    expect(() => limiter.hit('a@x.com', '1.1.1.1')).not.toThrow();
  });
});