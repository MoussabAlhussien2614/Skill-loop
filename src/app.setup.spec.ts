import { Controller, Get, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { configureApp } from './app.setup.js';

@Controller('ping')
class PingController {
  @Get()
  ping() {
    return { ok: true };
  }
}

async function appWith(corsOrigins?: string[]): Promise<INestApplication> {
  const moduleRef = await Test.createTestingModule({
    controllers: [PingController],
  }).compile();
  const app = moduleRef.createNestApplication();
  configureApp(app, { corsOrigins });
  await app.init();
  return app;
}

describe('configureApp CORS', () => {
  it('allows only the origins in the allow-list', async () => {
    const app = await appWith(['https://app.example.com']);
    try {
      const allowed = await request(app.getHttpServer())
        .get('/api/v1/ping')
        .set('Origin', 'https://app.example.com')
        .expect(200);
      expect(allowed.headers['access-control-allow-origin']).toBe(
        'https://app.example.com',
      );
      expect(allowed.headers['access-control-allow-credentials']).toBe('true');

      const other = await request(app.getHttpServer())
        .get('/api/v1/ping')
        .set('Origin', 'https://evil.example.com')
        .expect(200);
      expect(other.headers['access-control-allow-origin']).toBeUndefined();
    } finally {
      await app.close();
    }
  });

  it('sends no CORS headers when the allow-list is empty', async () => {
    const app = await appWith([]);
    try {
      const res = await request(app.getHttpServer())
        .get('/api/v1/ping')
        .set('Origin', 'https://app.example.com')
        .expect(200);
      expect(res.headers['access-control-allow-origin']).toBeUndefined();
    } finally {
      await app.close();
    }
  });
});
