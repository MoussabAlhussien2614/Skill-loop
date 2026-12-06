import { PasswordHasher } from '@nestjs/authentication';
import { Controller, Get, INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/app.setup.js';
import { type AuthUser, CurrentAuthUser } from './../src/auth/auth-user.js';
import { Permissions, Public } from '../src/auth/authorization.decorators.js';
import { RequireVerified } from './../src/auth/guards/index.js';
import { Permission } from '../src/auth/permissions.js';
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
@Permissions(Permission.PROFILE_READ)
class ProbeController {
  @Get('me') whoAmI(@CurrentAuthUser() user: AuthUser) { return user; }
  @Get('verified') @RequireVerified() verified() { return { ok: true }; }
  @Get('admin')
  @Permissions(Permission.PROFILE_READ, Permission.DASHBOARD_READ)
  admin() { return { ok: true }; }

  @Get('override')
  @Permissions(Permission.SETTINGS_READ)
  override() { return { ok: true }; }

  @Get('public')
  @Public()
  publicRoute() { return { ok: true }; }
}

@Controller('probe')
class UnmappedController {
  @Get('unmapped') unmapped() { return { ok: true }; }
}

const unique = () => Math.random().toString(36).slice(2, 10);

describe('Auth guards (e2e)', () => {
  let app: INestApplication;
  let autoVerifyEnabled = false;
  const mail = new MemoryMailTransport();
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [ProbeController, UnmappedController],
    })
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

  it('opens explicit public routes and fails closed on routes with missing permissions', async () => {
    const { auth } = await register();
    await http().get('/api/v1/probe/public').expect(200);
    await http().get('/api/v1/probe/unmapped').expect(401);
    const denied = await http().get('/api/v1/probe/unmapped').set(auth).expect(403);
    expect(denied.body.error.code).toBe('FORBIDDEN');
  });

  it('rejects role assignment from registration and leaves credential fields out of user responses', async () => {
    await http().post('/api/v1/auth/register').send({
      fullName: 'Test Member',
      email: `invalid-role-${unique()}@example.com`,
      phone: '+962799999999',
      password: 'Secret123',
      passwordConfirmation: 'Secret123',
      role: 'ADMIN',
    }).expect(400);

    const { email, auth } = await register();
    const me = await http().get('/api/v1/me').set(auth).expect(200);
    expect(me.body).toMatchObject({ email, role: 'USER' });
    await sql(`UPDATE users SET role = 'ADMIN' WHERE email = $1`, [email]);
    const members = await http().get('/api/v1/admin/users').set(auth).expect(200);
    expect(members.body.data).toContainEqual(expect.objectContaining({ email, role: 'ADMIN' }));
    for (const body of [me.body, members.body]) {
      expect(JSON.stringify(body)).not.toMatch(/"(password|passwordHash|refreshToken|refreshTokenHash)"\s*:/);
    }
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

  it('requires every permission and applies grants and revocations to the same token', async () => {
    const { email, auth } = await register();

    const denied = await http().get('/api/v1/probe/admin').set(auth).expect(403);
    expect(denied.body.error.code).toBe('FORBIDDEN');
    await http().get('/api/v1/probe/override').set(auth).expect(403);
    await http().get('/api/v1/admin/dashboard').set(auth).expect(403);

    await sql(`UPDATE users SET role = 'ADMIN' WHERE email = $1`, [email]);
    await http().get('/api/v1/probe/admin').set(auth).expect(200);
    await http().get('/api/v1/admin/dashboard').set(auth).expect(200);

    await sql(`UPDATE users SET role = 'USER' WHERE email = $1`, [email]);
    await http().get('/api/v1/probe/admin').set(auth).expect(403);
    await http().get('/api/v1/admin/dashboard').set(auth).expect(403);
    await http().get('/api/v1/probe/me').set(auth).expect(200);
  });
});
