import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createAuthTestApp, registerMember } from './helpers/auth.js';
import { MemoryMailTransport } from './helpers/memory-mail.js';

const png = () => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32, 1)]);
const jpg = () => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(32, 2)]);
const webp = () => Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP'), Buffer.alloc(16, 3)]);

describe('My photo (e2e)', () => {
  let app: INestApplication;
  const http = () => request(app.getHttpServer());
  const authOf = (tokens: { accessToken: string }) => ({ Authorization: `Bearer ${tokens.accessToken}` });

  beforeAll(async () => {
    app = await createAuthTestApp(new MemoryMailTransport());
  });
  afterAll(() => app.close());

  const upload = (tokens: { accessToken: string }, bytes: Buffer, filename = 'me.png', field = 'photo') =>
    http().put('/api/v1/me/photo').set(authOf(tokens)).attach(field, bytes, { filename });
  const pathOf = (photoUrl: string) => new URL(photoUrl).pathname;

  it('saves a photo and serves it publicly, without a signature', async () => {
    const { tokens } = await registerMember(app); // unverified: allowed (AUTH-05)
    const bytes = png();
    const res = await upload(tokens, bytes).expect(200);

    expect(res.body.photoUrl).toMatch(/\/api\/v1\/files\/avatars\/[0-9a-f-]{36}\.png$/);
    expect(res.body.photoUrl).not.toContain('signature');

    const file = await http().get(pathOf(res.body.photoUrl)).expect(200); // no login, no signature
    expect(file.headers['content-type']).toContain('image/png');
    expect(file.headers['x-content-type-options']).toBe('nosniff');
    expect(file.headers['cache-control']).toContain('immutable');
    expect(Buffer.compare(file.body as Buffer, bytes)).toBe(0);

    const me = await http().get('/api/v1/me').set(authOf(tokens)).expect(200);
    expect(me.body.photoUrl).toBe(res.body.photoUrl);
  });

  it('accepts JPG and WEBP too, by their bytes', async () => {
    const { tokens } = await registerMember(app);
    const first = await upload(tokens, jpg(), 'a.jpg').expect(200);
    expect(first.body.photoUrl).toMatch(/\.jpg$/);
    const second = await upload(tokens, webp(), 'a.webp').expect(200);
    expect(second.body.photoUrl).toMatch(/\.webp$/);
  });

  it('replaces the photo and deletes the old file', async () => {
    const { tokens } = await registerMember(app);
    const first = await upload(tokens, png()).expect(200);
    const second = await upload(tokens, jpg(), 'b.jpg').expect(200);

    expect(second.body.photoUrl).not.toBe(first.body.photoUrl);
    await http().get(pathOf(first.body.photoUrl)).expect(404);
    await http().get(pathOf(second.body.photoUrl)).expect(200);
  });

  it('removes the photo, and removing it again is fine', async () => {
    const { tokens } = await registerMember(app);
    const { body } = await upload(tokens, png()).expect(200);

    await http().delete('/api/v1/me/photo').set(authOf(tokens)).expect(204);
    const me = await http().get('/api/v1/me').set(authOf(tokens)).expect(200);
    expect(me.body.photoUrl).toBeNull();
    await http().get(pathOf(body.photoUrl)).expect(404);

    await http().delete('/api/v1/me/photo').set(authOf(tokens)).expect(204);
  });

  it('refuses what is not an image, whatever its name says', async () => {
    const { tokens } = await registerMember(app);
    const res = await upload(tokens, Buffer.from('this is not an image'), 'fake.png').expect(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details).toEqual([expect.objectContaining({ field: 'photo' })]);
  });

  it('refuses a photo over 5 MB, a missing file and a wrong field name', async () => {
    const { tokens } = await registerMember(app);

    const big = Buffer.concat([png(), Buffer.alloc(5 * 1024 * 1024)]);
    const tooBig = await upload(tokens, big).expect(400);
    expect(tooBig.body.error.details[0].field).toBe('photo');

    const missing = await http().put('/api/v1/me/photo').set(authOf(tokens)).field('note', 'hi').expect(400);
    expect(missing.body.error.details[0].field).toBe('photo');

    await upload(tokens, png(), 'me.png', 'file').expect(400);
  });

  it('keeps the old photo when a new upload is refused', async () => {
    const { tokens } = await registerMember(app);
    const { body } = await upload(tokens, png()).expect(200);

    await upload(tokens, Buffer.from('nope'), 'x.png').expect(400);

    const me = await http().get('/api/v1/me').set(authOf(tokens)).expect(200);
    expect(me.body.photoUrl).toBe(body.photoUrl);
    await http().get(pathOf(body.photoUrl)).expect(200);
  });

  it('requires login', async () => {
    const res = await http().put('/api/v1/me/photo').attach('photo', png(), { filename: 'me.png' }).expect(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });
});