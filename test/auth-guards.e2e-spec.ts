import { PasswordHasher } from '@nestjs/authentication';
import { Controller, Get, INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/app.setup.js';
import { type AuthUser, CurrentAuthUser } from './../src/auth/auth-user.js';
import { RequireAdmin, RequireVerified } from './../src/auth/guards/index.js';
import type { Env } from './../src/config/env.validation.js';
import { type MailMessage, MailTransport } from './../src/mail/mail.transport.js';

class MemoryMailTransport extends MailTransport {
  sent: MailMessage[] = [];
  send(message: MailMessage): Promise<void> {
    this.sent.push(message);
    return Promise.resolve();
  }
}

/** Test-only routes that stand in for real features. */
@Controller('probe')
class ProbeController {
  @Get('me') whoAmI(@CurrentAuthUser() user: AuthUser) { return user; }
  @Get('verified') @RequireVerified() verified() { return { ok: true }; }
  @Get('admin') @RequireAdmin() admin() { return { ok: true }; }
}

const unique = () => Math.random().toString(36).slice(2, 10);

describe('Auth guards (e2e)', () => {
  let app: INestApplication;
  let autoVerifyEnabled = false;
  const mail = new MemoryMailTransport();
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule], controllers: [ProbeController] })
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

  async function register() {
    const email = `g-${unique()}@example.com`;
    const res = await http().post('/api/v1/auth/register').send({
      fullName: 'Test Member',
      email,
      phone: `+9627${Math.floor(10_000_000 + Math.random() * 89_999_999)}`,
      password: 'Secret123',
      passwordConfirmation: 'Secret123',
    }).expect(201);
    const mailText = mail.sent.filter((m) => m.to === email).at(-1)?.text ?? '';
    const verifyToken = decodeURIComponent(/token=([^\s"&]+)/.exec(mailText)?.[1] ?? '');
    return { email, auth: { Authorization: `Bearer ${res.body.tokens.accessToken}` }, verifyToken };
  }
  const sql = (query: string, params: unknown[]) => app.get(DataSource).query(query, params);

  it('exposes the current member in the stable AuthUser shape', async () => {
    const { auth } = await register();
    const res = await http().get('/api/v1/probe/me').set(auth).expect(200);
    expect(Object.keys(res.body).sort()).toEqual(['emailVerified', 'id', 'phone', 'role']);
    expect(res.body).toMatchObject({ role: 'USER', emailVerified: autoVerifyEnabled });
  });

  it('requires login everywhere by default', async () => {
    const res = await http().get('/api/v1/probe/verified').expect(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });

  it('asks for the email, then the phone, then lets the member in', async () => {
    const { email, auth, verifyToken } = await register();

    if (autoVerifyEnabled) {
      await sql('UPDATE users SET email_verified_at = NULL WHERE email = $1', [email]);
    }

    const noEmail = await http().get('/api/v1/probe/verified').set(auth).expect(403);
    expect(noEmail.body.error.code).toBe('EMAIL_NOT_VERIFIED');

    if (autoVerifyEnabled) {
      await sql('UPDATE users SET email_verified_at = NOW() WHERE email = $1', [email]);
    } else {
      await http().post('/api/v1/auth/verify-email').send({ token: verifyToken }).expect(200);
    }

    await sql('UPDATE users SET phone = NULL WHERE email = $1', [email]);
    const noPhone = await http().get('/api/v1/probe/verified').set(auth).expect(403);
    expect(noPhone.body.error.code).toBe('PHONE_REQUIRED');

    await sql(`UPDATE users SET phone = $1 WHERE email = $2`, [`+9627${Math.floor(10_000_000 + Math.random() * 89_999_999)}`, email]);
    await http().get('/api/v1/probe/verified').set(auth).expect(200);
  });

  it('lets only admins into admin routes, with the role read fresh from the database', async () => {
    const { email, auth } = await register();

    const denied = await http().get('/api/v1/probe/admin').set(auth).expect(403);
    expect(denied.body.error.code).toBe('FORBIDDEN');

    await sql(`UPDATE users SET role = 'ADMIN' WHERE email = $1`, [email]);
    await http().get('/api/v1/probe/admin').set(auth).expect(200); // same token, no re-login needed
  });
});