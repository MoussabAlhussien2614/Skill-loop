import { PasswordHasher } from '@nestjs/authentication';
import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/app.setup.js';
import type { Env } from './../src/config/env.validation.js';
import { type MailMessage, MailTransport } from './../src/mail/mail.transport.js';

class MemoryMailTransport extends MailTransport {
  sent: MailMessage[] = [];
  send(message: MailMessage): Promise<void> {
    this.sent.push(message);
    return Promise.resolve();
  }
}

const unique = () => Math.random().toString(36).slice(2, 10);
const newBody = () => ({
  fullName: 'Test Member',
  email: `t-${unique()}@example.com`,
  phone: `+9627${Math.floor(10_000_000 + Math.random() * 89_999_999)}`,
  password: 'Secret123',
  passwordConfirmation: 'Secret123',
});

describe('Register and verify email (e2e)', () => {
  let app: INestApplication;
  let autoVerifyEnabled = false;
  const mail = new MemoryMailTransport();

  const tokenFor = (email: string): string => {
    const message = mail.sent.findLast((m) => m.to === email);
    const match = /token=([^\s"&]+)/.exec(message?.text ?? '');
    return decodeURIComponent(match?.[1] ?? '');
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(MailTransport).useValue(mail)
      .overrideProvider(PasswordHasher).useValue(new PasswordHasher({ logN: 10 }))
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();

    const config = app.get(ConfigService<Env, true>);
    autoVerifyEnabled =
      config.get('NODE_ENV', { infer: true }) !== 'production' &&
      config.get('AUTO_VERIFY_EMAIL', { infer: true }) === true;
  });

  afterAll(() => app.close());

  it('registers, logs in at once, and handles verification according to env', async () => {
    const body = newBody();
    const res = await request(app.getHttpServer()).post('/api/v1/auth/register').send(body).expect(201);

    expect(res.body.user).toMatchObject({
      email: body.email,
      emailVerified: autoVerifyEnabled,
      pointsAvailable: autoVerifyEnabled ? 150 : 0,
      hasPassword: true,
    });
    expect(res.body.tokens.accessToken).toBeTruthy();
    expect(res.body.needsPhone).toBe(false);

    if (!autoVerifyEnabled) {
      expect(tokenFor(body.email)).toMatch(/^ve_/);
    }
  });

  it('rejects a duplicate email and a duplicate phone', async () => {
    const body = newBody();
    await request(app.getHttpServer()).post('/api/v1/auth/register').send(body).expect(201);

    const sameEmail = await request(app.getHttpServer())
      .post('/api/v1/auth/register').send({ ...newBody(), email: body.email }).expect(409);
    expect(sameEmail.body.error.code).toBe('EMAIL_TAKEN');

    const samePhone = await request(app.getHttpServer())
      .post('/api/v1/auth/register').send({ ...newBody(), phone: body.phone }).expect(409);
    expect(samePhone.body.error.code).toBe('PHONE_TAKEN');
  });

  it('reports field errors for an invalid body', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ ...newBody(), passwordConfirmation: 'nope' })
      .expect(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details).toEqual(
      expect.arrayContaining([expect.objectContaining({ field: 'passwordConfirmation' })]),
    );
  });

  it('verifies the email once and grants the welcome points', async () => {
    if (autoVerifyEnabled) {
      const body = newBody();
      const res = await request(app.getHttpServer()).post('/api/v1/auth/register').send(body).expect(201);
      expect(res.body.user).toMatchObject({
        email: body.email,
        emailVerified: true,
        pointsAvailable: 150,
      });
      return;
    }

    const body = newBody();
    await request(app.getHttpServer()).post('/api/v1/auth/register').send(body).expect(201);
    const token = tokenFor(body.email);

    const ok = await request(app.getHttpServer()).post('/api/v1/auth/verify-email').send({ token }).expect(200);
    expect(ok.body.welcomePointsGranted).toBe(150);
    expect(ok.body.user).toMatchObject({ emailVerified: true, pointsAvailable: 150 });

    const again = await request(app.getHttpServer()).post('/api/v1/auth/verify-email').send({ token }).expect(401);
    expect(again.body.error.code).toBe('INVALID_TOKEN');
  });

  it('limits resending with Retry-After, and refuses after verification', async () => {
    const body = newBody();
    const registered = await request(app.getHttpServer()).post('/api/v1/auth/register').send(body).expect(201);
    const auth = { Authorization: `Bearer ${registered.body.tokens.accessToken}` };

    if (autoVerifyEnabled) {
      const verified = await request(app.getHttpServer())
        .post('/api/v1/auth/resend-verification').set(auth).expect(409);
      expect(verified.body.error.code).toBe('ALREADY_EXISTS');
      return;
    }

    const tooSoon = await request(app.getHttpServer()).post('/api/v1/auth/resend-verification').set(auth).expect(429);
    expect(tooSoon.body.error.code).toBe('RATE_LIMITED');
    expect(Number(tooSoon.headers['retry-after'])).toBeGreaterThan(0);

    await request(app.getHttpServer())
      .post('/api/v1/auth/verify-email').send({ token: tokenFor(body.email) }).expect(200);
    const verified = await request(app.getHttpServer())
      .post('/api/v1/auth/resend-verification').set(auth).expect(409);
    expect(verified.body.error.code).toBe('ALREADY_EXISTS');
  });

  it('requires login to resend', async () => {
    const res = await request(app.getHttpServer()).post('/api/v1/auth/resend-verification').expect(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });
});