import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { createAuthTestApp, unique } from './helpers/auth.js';
import { MemoryMailTransport } from './helpers/memory-mail.js';

describe('Client IP behind a proxy (e2e)', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    app = (await createAuthTestApp(new MemoryMailTransport())) as NestExpressApplication;
  });
  afterEach(() => app.set('trust proxy', false)); // back to the default
  afterAll(() => app.close());

  const failedLogin = (email: string, forwardedFor: string) =>
    request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('X-Forwarded-For', forwardedFor)
      .send({ email, password: 'Wrong1234' });

  it('ignores X-Forwarded-For when no proxy is trusted', async () => {
    const email = `px-${unique()}@example.com`;
    for (let i = 1; i <= 5; i++) await failedLogin(email, `203.0.113.${i}`).expect(401);

    // five "different" claimed IPs were really one client, so the lockout applies
    await failedLogin(email, '203.0.113.99').expect(429);
  });

  it('tells clients apart when one proxy hop is trusted', async () => {
    app.set('trust proxy', 1);
    const email = `px-${unique()}@example.com`;
    for (let i = 0; i < 5; i++) await failedLogin(email, '203.0.113.1').expect(401);

    await failedLogin(email, '203.0.113.1').expect(429); // that client is locked
    await failedLogin(email, '203.0.113.2').expect(401); // another client is not
  });
});