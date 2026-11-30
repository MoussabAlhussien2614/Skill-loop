import { PasswordHasher } from '@nestjs/authentication';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../../src/app.module.js';
import { configureApp } from '../../src/app.setup.js';
import { MailTransport } from '../../src/mail/mail.transport.js';
import type { MemoryMailTransport } from './memory-mail.js';

export async function createAuthTestApp(mail: MemoryMailTransport): Promise<INestApplication> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(MailTransport).useValue(mail)
    .overrideProvider(PasswordHasher).useValue(new PasswordHasher({ logN: 10 }))
    .compile();
  const app = moduleRef.createNestApplication();
  configureApp(app);
  await app.init();
  return app;
}

export const unique = () => Math.random().toString(36).slice(2, 10);

/** The token in the newest email sent to this address. */
export function tokenFrom(mail: MemoryMailTransport, email: string): string {
  const last = mail.to(email).at(-1);
  const match = /token=([^\s"&]+)/.exec(last?.text ?? '');
  return decodeURIComponent(match?.[1] ?? '');
}

export async function registerMember(app: INestApplication) {
  const email = `p-${unique()}@example.com`;
  const res = await request(app.getHttpServer())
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