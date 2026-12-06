import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Logger, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import {
  configureApiDocs,
  type ApiDocsOptions,
} from '../src/api-docs/api-docs.js';

const PAGE =
  '<!doctype html><title>API</title><script>SwaggerUIBundle({ spec })</script>';
const SPEC = {
  openapi: '3.0.3',
  info: { title: 'skill-loop', version: '1.4.1' },
  paths: {},
};

describe('App (e2e)', () => {
  let app: INestApplication<App>;
  let docsDir: string;

  /** The full app (global login guard included), with the API docs set up as main.ts does. */
  const start = async (docs?: ApiDocsOptions) => {
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    configureApp(app);
    if (docs) configureApiDocs(app, docs);
    await app.init();
  };

  beforeAll(async () => {
    docsDir = await mkdtemp(join(tmpdir(), 'skill-loop-docs-'));
    await writeFile(join(docsDir, 'swagger.html'), PAGE);
    await writeFile(join(docsDir, 'openapi.json'), JSON.stringify(SPEC));
  });

  afterAll(async () => {
    await rm(docsDir, { recursive: true, force: true });
  });

  afterEach(async () => {
    await app?.close();
    vi.restoreAllMocks();
  });

  describe('GET /api/v1/health', () => {
    it('200 { status: "ok" } without login; the old Hello World root is gone', async () => {
      await start();
      const res = await request(app.getHttpServer())
        .get('/api/v1/health')
        .expect(200);
      expect(res.body).toEqual({ status: 'ok' });

      await request(app.getHttpServer()).get('/api/v1').expect(404);
    });
  });

  it('exposes readiness without login when PostgreSQL answers', async () => {
    await start();
    await request(app.getHttpServer())
      .get('/api/v1/health/ready')
      .expect(200, { status: 'ok' });
  });

  describe('GET /api/docs (development only)', () => {
    it('serves the Swagger page and openapi.json without login', async () => {
      await start({ nodeEnv: 'development', dir: docsDir });

      const page = await request(app.getHttpServer())
        .get('/api/docs')
        .expect(200);
      expect(page.headers['content-type']).toMatch(/^text\/html/);
      expect(page.headers['cache-control']).toBe('no-store');
      expect(page.text).toBe(PAGE);

      const spec = await request(app.getHttpServer())
        .get('/api/docs/openapi.json')
        .expect(200);
      expect(spec.headers['content-type']).toMatch(/^application\/json/);
      expect(spec.body).toEqual(SPEC);
    });

    it('is not registered in production, even when the files exist', async () => {
      await start({ nodeEnv: 'production', dir: docsDir });

      await request(app.getHttpServer()).get('/api/docs').expect(404);
      await request(app.getHttpServer())
        .get('/api/docs/openapi.json')
        .expect(404);
    });

    it('logs one line and skips the routes when the files are missing', async () => {
      const warn = vi.spyOn(Logger.prototype, 'warn');

      await start({
        nodeEnv: 'development',
        dir: join(docsDir, 'missing'),
      });

      await request(app.getHttpServer()).get('/api/docs').expect(404);
      const lines = warn.mock.calls.filter(([message]) =>
        String(message).startsWith('API docs not served'),
      );
      expect(lines).toHaveLength(1);
    });
  });

  it('has no simulated checkout routes unless PAYMENT_MODE=simulated', async () => {
    await start();
    expect(process.env.PAYMENT_MODE).not.toBe('simulated');
    const res = await request(app.getHttpServer())
      .get(
        '/api/v1/payments/simulated-checkout/fake_00000000-0000-4000-8000-000000000000',
      )
      .expect(404);
    // Nest's own "no such route", not our "Payment not found" from the controller
    expect(res.body.error.message).toMatch(/^Cannot GET/);
  });
});
