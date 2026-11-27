import { envSchema } from './env.validation.js';

const DATABASE_URL = 'postgres://user:pass@localhost:5432/skill_loop';

describe('envSchema', () => {
  it('accepts a postgres URL and applies defaults', () => {
    expect(envSchema.parse({ DATABASE_URL })).toEqual({
      NODE_ENV: 'development',
      PORT: 3000,
      DATABASE_URL,
    });
  });

  it('converts PORT from a string', () => {
    expect(envSchema.parse({ DATABASE_URL, PORT: '8080' }).PORT).toBe(8080);
  });

  it('rejects a missing DATABASE_URL', () => {
    expect(envSchema.safeParse({}).success).toBe(false);
  });

  it('rejects a DATABASE_URL that is not postgres', () => {
    expect(
      envSchema.safeParse({ DATABASE_URL: 'mysql://user:pass@localhost/db' })
        .success,
    ).toBe(false);
    expect(envSchema.safeParse({ DATABASE_URL: 'not a url' }).success).toBe(
      false,
    );
  });
});
