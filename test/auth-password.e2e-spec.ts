import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import request from 'supertest';
import { DataSource } from 'typeorm';
import type { Env } from './../src/config/env.validation.js';
import { createAuthTestApp, registerMember, tokenFrom, unique } from './helpers/auth.js';
import { MemoryMailTransport } from './helpers/memory-mail.js';

describe('Password recovery and change (e2e)', () => {
  let app: INestApplication;
  let autoVerifyEnabled = false;
  const mail = new MemoryMailTransport();
  const http = () => request(app.getHttpServer());

  const forgot = (email: string) => http().post('/api/v1/auth/forgot-password').send({ email });
  const reset = (token: string, password = 'NewSecret456', passwordConfirmation = password) =>
    http().post('/api/v1/auth/reset-password').send({ token, password, passwordConfirmation });
  const login = (email: string, password: string) => http().post('/api/v1/auth/login').send({ email, password });

  beforeAll(async () => {
    app = await createAuthTestApp(mail);
    const config = app.get(ConfigService<Env, true>);
    autoVerifyEnabled =
      config.get('NODE_ENV', { infer: true }) !== 'production' &&
      config.get('AUTO_VERIFY_EMAIL', { infer: true }) === true;
  });
  afterAll(() => app.close());

  it('answers 204 for unknown and known emails, and only sends mail to the known one', async () => {
    const { email } = await registerMember(app);
    const unknown = `nobody-${unique()}@example.com`;

    await forgot(unknown).expect(204);
    await forgot(email).expect(204);

    expect(mail.to(unknown)).toHaveLength(0);
    expect(tokenFrom(mail, email)).toMatch(/^rp_/);
  });

  it('resets the password, ends every session, and the link works once', async () => {
    const { email, tokens } = await registerMember(app);
    await forgot(email).expect(204);
    const token = tokenFrom(mail, email);

    await reset(token).expect(204);

    await login(email, 'Secret123').expect(401);
    await login(email, 'NewSecret456').expect(200);
    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh').send({ refreshToken: tokens.refreshToken }).expect(401);

    const again = await reset(token).expect(401);
    expect(again.body.error.code).toBe('INVALID_TOKEN');
  });

  it('does not burn the link when the new password is invalid', async () => {
    const { email } = await registerMember(app);
    await forgot(email).expect(204);
    const token = tokenFrom(mail, email);

    const bad = await reset(token, 'weak', 'weak').expect(400);
    expect(bad.body.error.code).toBe('VALIDATION_ERROR');

    await reset(token).expect(204);
  });

  it('cancels the previous link when a new one is requested (AUTH-R5)', async () => {
    const { email } = await registerMember(app);
    await forgot(email).expect(204);
    const first = tokenFrom(mail, email);
    await forgot(email).expect(204);
    const second = tokenFrom(mail, email);

    await reset(first).expect(401);
    await reset(second).expect(204);
  });

  it('refuses a verification link on the reset endpoint', async () => {
    const { email, tokens } = await registerMember(app);
    if (autoVerifyEnabled) {
      await app.get(DataSource).query(`UPDATE users SET email_verified_at = NULL WHERE email = $1`, [email]);
      await http()
        .post('/api/v1/auth/resend-verification')
        .set('Authorization', `Bearer ${tokens.accessToken}`)
        .expect(204);
    }
    const verifyToken = tokenFrom(mail, email); // the registration/verification email
    expect(verifyToken).toMatch(/^ve_/);
    await reset(verifyToken).expect(401);
  });

  it('lets a Google-only member create a password (AUTH-14)', async () => {
    const email = `g-${unique()}@example.com`;
    await app.get(DataSource).query(
      `INSERT INTO users (full_name, email, google_id) VALUES ('Google Member', $1, $2)`,
      [email, `g-${unique()}`],
    );

    await forgot(email).expect(204);
    await reset(tokenFrom(mail, email), 'NewSecret456').expect(204);
    await login(email, 'NewSecret456').expect(200);
  });

  it('limits reset requests to 5 an hour per email and IP', async () => {
    const email = `limit-${unique()}@example.com`; // does not even exist: the limit is the same
    for (let i = 0; i < 5; i++) await forgot(email).expect(204);

    const blocked = await forgot(email).expect(429);
    expect(blocked.body.error.code).toBe('RATE_LIMITED');
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
  });

  describe('change password', () => {
    const change = (accessToken: string, body: object) =>
      http().post('/api/v1/me/change-password').set('Authorization', `Bearer ${accessToken}`).send(body);

    it('changes it, keeps other devices logged in, and checks the current password', async () => {
      const { email, tokens } = await registerMember(app);
      const otherDevice = (await login(email, 'Secret123').expect(200)).body.tokens.refreshToken as string;

      const wrong = await change(tokens.accessToken, {
        currentPassword: 'Wrong1234', newPassword: 'NewSecret456', newPasswordConfirmation: 'NewSecret456',
      }).expect(401);
      expect(wrong.body.error.code).toBe('INVALID_CREDENTIALS');

      await change(tokens.accessToken, {
        currentPassword: 'Secret123', newPassword: 'NewSecret456', newPasswordConfirmation: 'NewSecret456',
      }).expect(204);

      await login(email, 'Secret123').expect(401);
      await login(email, 'NewSecret456').expect(200);
      await request(app.getHttpServer())
        .post('/api/v1/auth/refresh').send({ refreshToken: otherDevice }).expect(200);
    });

    it('rejects a mismatching confirmation', async () => {
      const { tokens } = await registerMember(app);
      const res = await change(tokens.accessToken, {
        currentPassword: 'Secret123', newPassword: 'NewSecret456', newPasswordConfirmation: 'nope',
      }).expect(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('requires login', async () => {
      const res = await http().post('/api/v1/me/change-password').send({}).expect(401);
      expect(res.body.error.code).toBe('UNAUTHENTICATED');
    });
  });
});