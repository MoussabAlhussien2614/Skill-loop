import { PasswordHasher } from '@nestjs/authentication';
import { type INestApplication, Logger } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { configureApp } from '../src/app.setup.js';
import { AuthModule } from '../src/auth/auth.module.js';
import { AUTH_GUARD_PROVIDERS } from '../src/auth/guards/index.js';
import { envSchema } from '../src/config/env.validation.js';
import { MailTransport } from '../src/mail/mail.transport.js';
import { MemoryMailTransport } from './helpers/memory-mail.js';
import { resetDatabase, testDatabaseModule } from './helpers/test-db.js';

const WARNING =
  'Email verification is OFF: temporary demo setting (AUTO_VERIFY_EMAIL=true). Set it to false once real SMTP works.';

const unique = () => Math.random().toString(36).slice(2, 10);
const newBody = () => ({
  fullName: 'Auto Verify',
  email: `av-${unique()}@example.com`,
  phone: `+9627${Math.floor(10_000_000 + Math.random() * 89_999_999)}`,
  password: 'Secret123',
  passwordConfirmation: 'Secret123',
});

/**
 * AUTO_VERIFY_EMAIL, the temporary demo setting. Every app here is built with
 * the variables set explicitly and `.env` ignored, so the developer's own
 * `.env` can't change the result.
 */
describe('AUTO_VERIFY_EMAIL (e2e, temporary demo setting)', () => {
  let app: INestApplication | undefined;
  let dataSource: DataSource;
  const mail = new MemoryMailTransport();
  const saved = new Map<string, string | undefined>();
  const warn = vi.spyOn(Logger.prototype, 'warn');

  /** Starts the auth module with these variables (undefined = missing). */
  async function start(env: Record<string, string | undefined>) {
    for (const [key, value] of Object.entries(env)) {
      if (!saved.has(key)) saved.set(key, process.env[key]);
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          validationSchema: envSchema,
          ignoreEnvFile: true,
        }),
        testDatabaseModule(),
        AuthModule,
      ],
      providers: AUTH_GUARD_PROVIDERS,
    })
      .overrideProvider(MailTransport)
      .useValue(mail)
      .overrideProvider(PasswordHasher)
      .useValue(new PasswordHasher({ logN: 10 }))
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    dataSource = app.get(DataSource);
    await resetDatabase(dataSource);
  }

  const register = (body: object) =>
    request(app!.getHttpServer()).post('/api/v1/auth/register').send(body);

  const userRow = async (email: string) =>
    (
      (await dataSource.query(
        `SELECT "id", "email_verified_at", "points_available" FROM "users" WHERE "email" = $1`,
        [email],
      )) as Array<{
        id: string;
        email_verified_at: Date | null;
        points_available: number;
      }>
    )[0];

  const welcomeRows = async (userId: string) =>
    (
      (await dataSource.query(
        `SELECT count(*)::int AS n FROM "wallet_transactions" WHERE "user_id" = $1 AND "type" = 'WELCOME_BONUS'`,
        [userId],
      )) as Array<{ n: number }>
    )[0].n;

  beforeEach(() => {
    mail.clear();
    warn.mockClear();
  });

  afterEach(async () => {
    await app?.close();
    app = undefined;
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    saved.clear();
  });

  afterAll(() => warn.mockRestore());

  it('on, with NODE_ENV=production: verified at registration, 150 welcome points once, no email, a startup warning', async () => {
    await start({
      NODE_ENV: 'production',
      AUTO_VERIFY_EMAIL: 'true',
      ALLOW_AUTO_VERIFY_IN_PRODUCTION: 'true',
      STORAGE_SIGNING_KEY: 'k'.repeat(32),
      PAYMENT_MODE: 'disabled',
      MAIL_HOST: undefined,
    });
    expect(warn).toHaveBeenCalledWith(WARNING);

    const body = newBody();
    const res = await register(body).expect(201);
    expect(res.body.user).toMatchObject({
      email: body.email,
      emailVerified: true,
      pointsAvailable: 150,
    });

    const row = await userRow(body.email);
    expect(row.email_verified_at).toBeInstanceOf(Date);
    expect(row.points_available).toBe(150);
    expect(await welcomeRows(row.id)).toBe(1);
    expect(mail.to(body.email)).toHaveLength(0); // no verification email

    // Already verified: nothing to resend, and the welcome points stay given once.
    const resend = await request(app!.getHttpServer())
      .post('/api/v1/auth/resend-verification')
      .set('Authorization', `Bearer ${res.body.tokens.accessToken}`)
      .expect(409);
    expect(resend.body.error.code).toBe('ALREADY_EXISTS');
    expect(await welcomeRows(row.id)).toBe(1);
    expect((await userRow(body.email)).points_available).toBe(150);
  });

  it('on, with NODE_ENV=production: a phone is still required', async () => {
    await start({
      NODE_ENV: 'production',
      AUTO_VERIFY_EMAIL: 'true',
      ALLOW_AUTO_VERIFY_IN_PRODUCTION: 'true',
      STORAGE_SIGNING_KEY: 'k'.repeat(32),
      PAYMENT_MODE: 'disabled',
    });
    const { phone: _phone, ...withoutPhone } = newBody();
    const res = await register(withoutPhone).expect(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details).toEqual([
      expect.objectContaining({ field: 'phone' }),
    ]);
    expect(await userRow(withoutPhone.email)).toBeUndefined();
  });

  it.each([
    ['missing', undefined],
    ['false', 'false'],
  ])(
    'on, with NODE_ENV=production and the demo opt-in %s: the app refuses to start',
    async (_label, optIn) => {
      await expect(
        start({
          NODE_ENV: 'production',
          AUTO_VERIFY_EMAIL: 'true',
          ALLOW_AUTO_VERIFY_IN_PRODUCTION: optIn,
          STORAGE_SIGNING_KEY: 'k'.repeat(32),
          PAYMENT_MODE: 'disabled',
          MAIL_HOST: undefined,
        }),
      ).rejects.toThrow(/AUTO_VERIFY_EMAIL must not be enabled in production/);
      expect(app).toBeUndefined(); // nothing was served
    },
  );

  it.each([
    ['false', 'false'],
    ['missing', undefined],
  ])(
    'off (%s): verification is still required, no welcome points yet, the email is sent, no warning',
    async (_label, value) => {
      await start({ NODE_ENV: 'test', AUTO_VERIFY_EMAIL: value });
      expect(warn).not.toHaveBeenCalledWith(WARNING);

      const body = newBody();
      const res = await register(body).expect(201);
      expect(res.body.user).toMatchObject({
        emailVerified: false,
        pointsAvailable: 0,
      });
      const row = await userRow(body.email);
      expect(row.email_verified_at).toBeNull();
      expect(await welcomeRows(row.id)).toBe(0);
      expect(mail.to(body.email)).toHaveLength(1);
      expect(mail.to(body.email)[0].text).toContain('/verify-email?token=ve_');
    },
  );
});
