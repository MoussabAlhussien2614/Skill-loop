import { PasswordHasher } from '@nestjs/authentication';
import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/app.setup.js';
import type { Env } from './../src/config/env.validation.js';
import { type MailMessage, MailTransport } from './../src/mail/mail.transport.js';

class MemoryMailTransport extends MailTransport {
    send(_message: MailMessage): Promise<void> {
        return Promise.resolve();
    }
}

const unique = () => Math.random().toString(36).slice(2, 10);

describe('Login, refresh and logout (e2e)', () => {
    let app: INestApplication;
    let autoVerifyEnabled = false;
    const http = () => request(app.getHttpServer());

    beforeAll(async () => {
        const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
            .overrideProvider(MailTransport).useValue(new MemoryMailTransport())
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
        const email = `s-${unique()}@example.com`;
        const res = await http()
            .post('/api/v1/auth/register')
            .send({
                fullName: 'Test Member',
                email,
                phone: `+9627${Math.floor(10_000_000 + Math.random() * 89_999_999)}`,
                password: 'Secret123',
                passwordConfirmation: 'Secret123',
            })
            .expect(201);
        return { email, tokens: res.body.tokens as { accessToken: string; refreshToken: string } };
    }

    const login = (email: string, password = 'Secret123') => http().post('/api/v1/auth/login').send({ email, password });
    const refresh = (refreshToken: string) => http().post('/api/v1/auth/refresh').send({ refreshToken });
    const suspend = (email: string) =>
        app.get(DataSource).query(`UPDATE users SET status = 'SUSPENDED' WHERE email = $1`, [email]);

    it('logs in an unverified member', async () => {
        const { email } = await register();
        if (autoVerifyEnabled) {
            await app.get(DataSource).query(`UPDATE users SET email_verified_at = NULL WHERE email = $1`, [email]);
        }
        const res = await login(email).expect(200);
        expect(res.body.user).toMatchObject({ email, emailVerified: false });
        expect(res.body.tokens.refreshToken).toMatch(/^rt_/);
        expect(res.body.tokens.accessTokenExpiresIn).toBe(900);
    });

    it('gives the same error for a wrong password and an unknown email (AUTH-R3)', async () => {
        const { email } = await register();
        const wrongPassword = await login(email, 'Wrong1234').expect(401);
        const unknownEmail = await login(`nobody-${unique()}@example.com`).expect(401);
        expect(wrongPassword.body).toEqual(unknownEmail.body);
        expect(wrongPassword.body.error.code).toBe('INVALID_CREDENTIALS');
    });

    it('locks login after 5 failures, even with the right password (AUTH-R4)', async () => {
        const { email } = await register();
        for (let i = 0; i < 5; i++) await login(email, 'Wrong1234').expect(401);

        const blocked = await login(email).expect(429);
        expect(blocked.body.error.code).toBe('RATE_LIMITED');
        expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
    });

    it('refuses a suspended member only after a correct password (AUTH-15)', async () => {
        const { email } = await register();
        await suspend(email);

        const right = await login(email).expect(403);
        expect(right.body.error.code).toBe('ACCOUNT_SUSPENDED');
        const wrong = await login(email, 'Wrong1234').expect(401);
        expect(wrong.body.error.code).toBe('INVALID_CREDENTIALS');
    });

    it('rotates the refresh token and rejects the old one (AUTH-09)', async () => {
        const { tokens } = await register();
        const next = await refresh(tokens.refreshToken).expect(200);
        expect(next.body.refreshToken).not.toBe(tokens.refreshToken);
        expect(next.body.accessToken).toBeTruthy();

        const old = await refresh(tokens.refreshToken).expect(401);
        expect(old.body.error.code).toBe('INVALID_TOKEN');
    });

    it('revokes the whole chain when a spent token is replayed', async () => {
        const { tokens } = await register();
        const next = await refresh(tokens.refreshToken).expect(200);

        await refresh(tokens.refreshToken).expect(401); // the replay (theft)
        await refresh(next.body.refreshToken).expect(401); // the new token died with it
    });

    it('logs out only the given token of the logged-in member (AUTH-10)', async () => {
        const first = await register();
        const second = await register();
        const auth = { Authorization: `Bearer ${first.tokens.accessToken}` };

        // someone else's refresh token is ignored
        await http().post('/api/v1/auth/logout').set(auth).send({ refreshToken: second.tokens.refreshToken }).expect(204);
        await refresh(second.tokens.refreshToken).expect(200);

        await http().post('/api/v1/auth/logout').set(auth).send({ refreshToken: first.tokens.refreshToken }).expect(204);
        await refresh(first.tokens.refreshToken).expect(401);
    });

    it('requires login to log out', async () => {
        const res = await http().post('/api/v1/auth/logout').send({ refreshToken: 'rt_x' }).expect(401);
        expect(res.body.error.code).toBe('UNAUTHENTICATED');
    });

    it('refuses refresh for a suspended member and ends their sessions', async () => {
        const { email, tokens } = await register();
        await suspend(email);
        const res = await refresh(tokens.refreshToken).expect(403);
        expect(res.body.error.code).toBe('ACCOUNT_SUSPENDED');
    });
});