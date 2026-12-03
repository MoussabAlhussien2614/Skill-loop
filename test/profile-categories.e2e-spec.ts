import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { createAuthTestApp, registerMember, unique } from './helpers/auth.js';
import { MemoryMailTransport } from './helpers/memory-mail.js';

describe('My categories (e2e)', () => {
  let app: INestApplication;
  let normalIds: string[];
  let otherId: string;
  const http = () => request(app.getHttpServer());
  const authOf = (tokens: { accessToken: string }) => ({ Authorization: `Bearer ${tokens.accessToken}` });
  const sql = (query: string, params: unknown[] = []) => app.get(DataSource).query(query, params);

  beforeAll(async () => {
    app = await createAuthTestApp(new MemoryMailTransport());
    normalIds = (
      await sql(`SELECT id FROM categories WHERE is_active AND NOT is_other ORDER BY sort_order LIMIT 3`)
    ).map((row: { id: string }) => row.id);
    otherId = (await sql(`SELECT id FROM categories WHERE is_other`))[0].id;
  });
  afterAll(() => app.close());

  const add = (tokens: { accessToken: string }, body: object) =>
    http().post('/api/v1/me/categories').set(authOf(tokens)).send(body);
  const list = (tokens: { accessToken: string }) => http().get('/api/v1/me/categories').set(authOf(tokens));
  const suggestionCount = async (name: string): Promise<number> =>
    (await sql(`SELECT request_count FROM category_suggestions WHERE normalized_name = $1`, [name.toLowerCase()]))[0]
      ?.request_count ?? 0;

  it('adds a category before any service exists, even for an unverified member', async () => {
    const { tokens } = await registerMember(app);
    expect((await list(tokens).expect(200)).body).toEqual({ data: [] });

    const res = await add(tokens, { categoryId: normalIds[0] }).expect(201);
    expect(res.body).toMatchObject({ customName: null, category: { id: normalIds[0], isOther: false } });
    expect(Object.keys(res.body.category).sort()).toEqual(['icon', 'id', 'isOther', 'nameAr', 'nameEn','slug', 'sortOrder']);

    const after = await list(tokens).expect(200);
    expect(after.body.data).toHaveLength(1);
  });

  it('asks for a name under Other, and refuses one anywhere else', async () => {
    const { tokens } = await registerMember(app);

    const missing = await add(tokens, { categoryId: otherId }).expect(400);
    expect(missing.body.error.code).toBe('VALIDATION_ERROR');
    expect(missing.body.error.details).toEqual(expect.arrayContaining([expect.objectContaining({ field: 'customName' })]));

    const extra = await add(tokens, { categoryId: normalIds[0], customName: 'Calligraphy' }).expect(400);
    expect(extra.body.error.details).toEqual(expect.arrayContaining([expect.objectContaining({ field: 'customName' })]));
  });

  it('counts a custom name towards its suggestion once per member, and refused requests do not count', async () => {
    const name = `Calligraphy ${unique()}`;
    const first = await registerMember(app);
    const second = await registerMember(app);

    const created = await add(first.tokens, { categoryId: otherId, customName: `  ${name}  ` }).expect(201);
    expect(created.body.customName).toBe(name); // tidied
    expect(await suggestionCount(name)).toBe(1);

    // the same member again, in other letters and spacing: refused, and the counter stays at 1
    const again = await add(first.tokens, { categoryId: otherId, customName: name.toUpperCase().replace(' ', '   ') }).expect(409);
    expect(again.body.error.code).toBe('ALREADY_EXISTS');
    expect(await suggestionCount(name)).toBe(1);

    // another member suggesting the same name joins it
    await add(second.tokens, { categoryId: otherId, customName: name.toLowerCase() }).expect(201);
    expect(await suggestionCount(name)).toBe(2);
  });

  it('refuses the same category twice, and unknown categories', async () => {
    const { tokens } = await registerMember(app);
    await add(tokens, { categoryId: normalIds[1] }).expect(201);

    const duplicate = await add(tokens, { categoryId: normalIds[1] }).expect(409);
    expect(duplicate.body.error.code).toBe('ALREADY_EXISTS');

    const unknown = await add(tokens, { categoryId: '3f6c2a9e-8b1d-4c7a-9e2f-1a2b3c4d5e6f' }).expect(404);
    expect(unknown.body.error.code).toBe('NOT_FOUND');
  });

  it('hides a category the admin deactivated, and shows it again when reactivated', async () => {
    const { tokens } = await registerMember(app);
    await add(tokens, { categoryId: normalIds[2] }).expect(201);

    try {
      await sql(`UPDATE categories SET is_active = false WHERE id = $1`, [normalIds[2]]);
      expect((await list(tokens).expect(200)).body.data).toEqual([]);
    } finally {
      await sql(`UPDATE categories SET is_active = true WHERE id = $1`, [normalIds[2]]);
    }
    expect((await list(tokens).expect(200)).body.data).toHaveLength(1);
  });

  it('stops at 10 categories', async () => {
    const { tokens } = await registerMember(app);
    const prefix = unique();
    for (let i = 1; i <= 10; i++) {
      await add(tokens, { categoryId: otherId, customName: `Skill ${prefix} ${i}` }).expect(201);
    }
    const res = await add(tokens, { categoryId: otherId, customName: `Skill ${prefix} 11` }).expect(422);
    expect(res.body.error.code).toBe('LIMIT_REACHED');
  });

  it('cannot go over the limit with simultaneous requests', async () => {
    const { tokens } = await registerMember(app);
    const prefix = unique();
    const results = await Promise.all(
      Array.from({ length: 13 }, (_, i) => add(tokens, { categoryId: otherId, customName: `Skill ${prefix} ${i}` })),
    );
    const statuses = results.map((res) => res.status);
    expect(statuses.filter((status) => status === 201)).toHaveLength(10);
    expect(statuses.filter((status) => status === 422)).toHaveLength(3);
  });

  it('deletes my own category, and not anyone else\'s', async () => {
    const owner = await registerMember(app);
    const other = await registerMember(app);
    const { body: row } = await add(owner.tokens, { categoryId: normalIds[0] }).expect(201);

    const denied = await http().delete(`/api/v1/me/categories/${row.id}`).set(authOf(other.tokens)).expect(404);
    expect(denied.body.error.code).toBe('NOT_FOUND');
    expect((await list(owner.tokens).expect(200)).body.data).toHaveLength(1);

    await http().delete(`/api/v1/me/categories/${row.id}`).set(authOf(owner.tokens)).expect(204);
    expect((await list(owner.tokens).expect(200)).body.data).toEqual([]);
    await add(owner.tokens, { categoryId: normalIds[0] }).expect(201); // can be added again
  });

  it('rejects a malformed id and requires login', async () => {
    const { tokens } = await registerMember(app);
    const bad = await http().delete('/api/v1/me/categories/not-a-uuid').set(authOf(tokens)).expect(400);
    expect(bad.body.error.code).toBe('VALIDATION_ERROR');

    const anonymous = await http().get('/api/v1/me/categories').expect(401);
    expect(anonymous.body.error.code).toBe('UNAUTHENTICATED');
  });
});