import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PasswordHasher } from '@nestjs/authentication';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { MailTransport } from '../src/mail/mail.transport.js';
import { LocalStorageService } from '../src/storage/local-storage.service.js';
import { StorageService } from '../src/storage/storage.service.js';
import { MemoryMailTransport } from './helpers/memory-mail.js';
import { PNG } from './helpers/images.js';

describe('GET /files (signed links, public route)', () => {
  let app: INestApplication;
  let root: string;
  let storage: LocalStorageService;
  const http = () => request(app.getHttpServer());

  /** The path and query of a signed link, as supertest wants them. */
  const pathOf = (url: string) => {
    const parsed = new URL(url);
    return `${parsed.pathname}${parsed.search}`;
  };

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'skill-loop-files-'));
    storage = new LocalStorageService({
      root,
      signingKey: 's'.repeat(32),
      apiUrl: 'http://api.test',
    });
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(MailTransport)
      .useValue(new MemoryMailTransport())
      .overrideProvider(PasswordHasher)
      .useValue(new PasswordHasher({ logN: 10 }))
      .overrideProvider(LocalStorageService)
      .useValue(storage)
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
    await rm(root, { recursive: true, force: true });
  });

  it('serves a file through its signed link, without login, with the stored type and nosniff', async () => {
    expect(app.get(StorageService)).toBe(storage); // other modules get the same instance
    const key = await storage.save('disputes', {
      buffer: PNG,
      contentType: 'image/png',
    });

    const res = await http()
      .get(pathOf(storage.signedUrl(key)))
      .expect(200);

    expect(res.headers['content-type']).toBe('image/png');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['cache-control']).toBe('private, no-store');
    expect(Buffer.from(res.body as Buffer)).toEqual(PNG);
  });

  it('403 for a tampered signature', async () => {
    const key = await storage.save('disputes', {
      buffer: PNG,
      contentType: 'image/png',
    });
    const url = new URL(storage.signedUrl(key));
    const signature = url.searchParams.get('signature')!;
    url.searchParams.set(
      'signature',
      (signature[0] === 'A' ? 'B' : 'A') + signature.slice(1),
    );

    const res = await http().get(pathOf(url.toString())).expect(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
    await http().get(`/api/v1/files/${key}`).expect(403); // no signature at all
  });

  it('403 for an expired link', async () => {
    const key = await storage.save('disputes', {
      buffer: PNG,
      contentType: 'image/png',
    });
    const expiredUrl = storage.signedUrl(key, -1); // expired a second ago, correctly signed

    await http().get(pathOf(expiredUrl)).expect(403);
  });

  it('404 for path-traversal keys, never reading outside the folder', async () => {
    for (const path of [
      '/api/v1/files/..%2F..%2Fpackage.json?expires=9999999999&signature=x',
      '/api/v1/files/disputes/..%2F..%2F.env?expires=9999999999&signature=x',
      '/api/v1/files/%2E%2E/package.json?expires=9999999999&signature=x',
      '/api/v1/files/disputes/not-a-random-name.png?expires=9999999999&signature=x',
    ]) {
      const res = await http().get(path);
      expect([400, 404]).toContain(res.status);
      expect(res.headers['content-type']).not.toMatch(/^image\//);
      expect(res.text).not.toContain('"name": "skill-loop"');
    }
  });

  it('404 for a well-formed, correctly signed key whose file was deleted', async () => {
    const key = await storage.save('disputes', {
      buffer: PNG,
      contentType: 'image/png',
    });
    const url = storage.signedUrl(key);
    await storage.delete([key]);

    await http().get(pathOf(url)).expect(404);
  });
});
