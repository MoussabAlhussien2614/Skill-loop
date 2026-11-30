import { generateToken, hashToken } from './token.util.js';

describe('token.util', () => {
  it('prefixes and randomizes tokens', () => {
    const a = generateToken('rt_');
    expect(a.startsWith('rt_')).toBe(true);
    expect(a).not.toBe(generateToken('rt_'));
  });

  it('hashes to 64 hex chars, deterministically', () => {
    expect(hashToken('x')).toMatch(/^[0-9a-f]{64}$/);
    expect(hashToken('x')).toBe(hashToken('x'));
  });
});
