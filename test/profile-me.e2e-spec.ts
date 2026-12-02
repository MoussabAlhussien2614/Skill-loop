import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import request from 'supertest';
import { DataSource } from 'typeorm';
import type { Env } from './../src/config/env.validation.js';
import { createAuthTestApp, registerMember, tokenFrom } from './helpers/auth.js';
import { MemoryMailTransport } from './helpers/memory-mail.js';

const newPhone = () => `+9627${Math.floor(10_000_000 + Math.random() * 89_999_999)}`;

describe('My profile (e2e)', () => {
  let app: INestApplication;
  let autoVerifyEnabled = false;
  const mail = new MemoryMailTransport();
  const http = () => request(app.getHttpServer());
  const authOf = (tokens: { accessToken: string }) => ({ Authorization: `Bearer ${tokens.accessToken}` });
  const sql = (query: string, params: unknown[]) => app.get(DataSource).query(query, params);

  beforeAll(async () => {
    app = await createAuthTestApp(mail);
    const config = app.get(ConfigService<Env, true>);
    autoVerifyEnabled =
      config.get('NODE_ENV', { infer: true }) !== 'production' &&
      config.get('AUTO_VERIFY_EMAIL', { infer: true }) === true;
  });
  afterAll(() => app.close());

  const verifyEmail = (email: string) =>
    http().post('/api/v1/auth/verify-email').send({ token: tokenFrom(mail, email) });

  async function prepareUnverifiedForWelcomeTest(email: string, accessToken: string) {
    if (!autoVerifyEnabled) return;
    await sql(
      `DELETE FROM gift_grants gg USING users u WHERE gg.user_id = u.id AND u.email = $1`,
      [email],
    );
    await sql(
      `DELETE FROM wallet_transactions wt USING users u WHERE wt.user_id = u.id AND u.email = $1`,
      [email],
    );
    await sql(
      `UPDATE users SET email_verified_at = NULL, welcome_granted_at = NULL, points_available = 0 WHERE email = $1`,
      [email],
    );
    await http()
      .post('/api/v1/auth/resend-verification')
      .set(authOf({ accessToken }))
      .expect(204);
  }

  it('returns my profile even when the email is not verified (AUTH-05)', async () => {
    const { email, tokens } = await registerMember(app);
    const res = await http().get('/api/v1/me').set(authOf(tokens)).expect(200);

    expect(res.body).toMatchObject({
      email,
      emailVerified: autoVerifyEnabled,
      hasPassword: true,
      needsPhone: false,
      pointsAvailable: autoVerifyEnabled ? 150 : 0,
    });
    expect(res.body).not.toHaveProperty('passwordHash');
  });

  it('requires login', async () => {
    const res = await http().get('/api/v1/me').expect(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });

  it('updates only the fields sent, and clears text with null or an empty string', async () => {
    const { email, tokens } = await registerMember(app);

    const first = await http()
      .patch('/api/v1/me').set(authOf(tokens))
      .send({ fullName: '  New Name  ', bio: 'Designer', city: 'Amman', language: 'en' })
      .expect(200);
    expect(first.body).toMatchObject({ fullName: 'New Name', bio: 'Designer', city: 'Amman', language: 'en', email });

    const second = await http().patch('/api/v1/me').set(authOf(tokens)).send({ bio: null, city: '' }).expect(200);
    expect(second.body).toMatchObject({ fullName: 'New Name', bio: null, city: null });
  });

  it('refuses fields a member must never set (AUTH-R6)', async () => {
    const { tokens } = await registerMember(app);
    for (const body of [{ email: 'other@example.com' }, { role: 'ADMIN' }, { pointsAvailable: 999 }]) {
      const res = await http().patch('/api/v1/me').set(authOf(tokens)).send(body).expect(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }
    const me = await http().get('/api/v1/me').set(authOf(tokens)).expect(200);
    expect(me.body).toMatchObject({
      role: 'USER',
      pointsAvailable: autoVerifyEnabled ? 150 : 0,
    });
  });

  it('reports field errors', async () => {
    const { tokens } = await registerMember(app);
    const res = await http().patch('/api/v1/me').set(authOf(tokens)).send({ fullName: 'Al', phone: '0791234567' }).expect(400);
    const fields = res.body.error.details.map((d: { field?: string }) => d.field);
    expect(fields).toEqual(expect.arrayContaining(['fullName', 'phone']));
  });

  it('refuses a phone another member already has (PHONE_TAKEN)', async () => {
    const first = await registerMember(app);
    const second = await registerMember(app);
    const [{ phone }] = await sql(`SELECT phone FROM users WHERE email = $1`, [first.email]);

    const res = await http().patch('/api/v1/me').set(authOf(second.tokens)).send({ phone }).expect(409);
    expect(res.body.error.code).toBe('PHONE_TAKEN');
  });

  it('never gives welcome points when the phone is changed', async () => {
    const { email, tokens } = await registerMember(app);
    await prepareUnverifiedForWelcomeTest(email, tokens.accessToken);
    const verified = await verifyEmail(email).expect(200);
    expect(verified.body.welcomePointsGranted).toBe(150);

    const res = await http().patch('/api/v1/me').set(authOf(tokens)).send({ phone: newPhone() }).expect(200);
    expect(res.body.pointsAvailable).toBe(150); // still the same 150
  });

  it('gives the welcome points once, when a verified member adds a phone for the first time', async () => {
    const { email, tokens } = await registerMember(app);
    await sql(`UPDATE users SET phone = NULL WHERE email = $1`, [email]); // a member who has no phone yet
    await prepareUnverifiedForWelcomeTest(email, tokens.accessToken);

    const verified = await verifyEmail(email).expect(200);
    expect(verified.body.welcomePointsGranted).toBeNull(); // no phone, so nothing yet
    const before = await http().get('/api/v1/me').set(authOf(tokens)).expect(200);
    expect(before.body).toMatchObject({ needsPhone: true, pointsAvailable: 0 });

    const added = await http().patch('/api/v1/me').set(authOf(tokens)).send({ phone: newPhone() }).expect(200);
    expect(added.body).toMatchObject({ needsPhone: false, pointsAvailable: 150 });

    const changed = await http().patch('/api/v1/me').set(authOf(tokens)).send({ phone: newPhone() }).expect(200);
    expect(changed.body.pointsAvailable).toBe(150);

    const [{ n }] = await sql(
      `SELECT count(*)::int AS n FROM wallet_transactions wt JOIN users u ON u.id = wt.user_id
       WHERE u.email = $1 AND wt.type = 'WELCOME_BONUS'`,
      [email],
    );
    expect(n).toBe(1);
  });
});