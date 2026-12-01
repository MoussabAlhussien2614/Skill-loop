import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { createAuthTestApp, registerMember, unique } from './helpers/auth.js';
import { MemoryMailTransport } from './helpers/memory-mail.js';

describe('Profile tables (e2e)', () => {
  let app: INestApplication;
  let db: DataSource;
  let userId: string;
  let categoryId: string;
  let otherId: string;

  const addCategory = (id: string, customName: string | null, nameKey: string, suggestionId: string | null) =>
    db.query(
      `INSERT INTO user_categories (user_id, category_id, custom_name, name_key, suggestion_id)
       VALUES ($1, $2, $3, $4, $5)`,
      [userId, id, customName, nameKey, suggestionId],
    );

  const newSuggestion = async () => {
    const key = `name-${unique()}`;
    const rows = await db.query(
      `INSERT INTO category_suggestions (name, normalized_name) VALUES ($1, $1) RETURNING id`,
      [key],
    );
    return rows[0].id as string;
  };

  beforeAll(async () => {
    app = await createAuthTestApp(new MemoryMailTransport());
    db = app.get(DataSource);
    const { email } = await registerMember(app);
    userId = (await db.query(`SELECT id FROM users WHERE email = $1`, [email]))[0].id;
    categoryId = (await db.query(`SELECT id FROM categories WHERE is_other = false LIMIT 1`))[0].id;
    otherId = (await db.query(`SELECT id FROM categories WHERE is_other = true`))[0].id;
  });
  afterAll(() => app.close());

  it('refuses the same category twice for one member', async () => {
    await addCategory(categoryId, null, '', null);
    await expect(addCategory(categoryId, null, '', null)).rejects.toThrow(/uq_user_categories_member_category/);
  });

  it('allows different names under Other, but not the same name twice', async () => {
    await addCategory(otherId, 'Calligraphy', 'calligraphy', await newSuggestion());
    await addCategory(otherId, 'Pottery', 'pottery', await newSuggestion());
    await expect(
      addCategory(otherId, 'CALLIGRAPHY', 'calligraphy', await newSuggestion()),
    ).rejects.toThrow(/uq_user_categories_member_category/);
  });

  it('keeps the custom name and its suggestion together', async () => {
    const { rows } = { rows: await db.query(`SELECT id FROM categories WHERE is_other = false OFFSET 1 LIMIT 1`) };
    await expect(addCategory(rows[0].id, 'Alone', 'alone', null)).rejects.toThrow(/chk_user_categories_other/);
  });

  it('accepts only https links', async () => {
    await db.query(`INSERT INTO user_links (user_id, name, url) VALUES ($1, 'Site', 'https://example.com')`, [userId]);
    await expect(
      db.query(`INSERT INTO user_links (user_id, name, url) VALUES ($1, 'Old', 'http://example.com')`, [userId]),
    ).rejects.toThrow(/chk_user_links_url/);
  });

  it('seeds the profile limits', async () => {
    const rows = await db.query(
      `SELECT key, value FROM settings WHERE key IN ('limits.max_profile_categories', 'limits.max_links')`,
    );
    expect(Object.fromEntries(rows.map((r: { key: string; value: number }) => [r.key, r.value]))).toEqual({
      'limits.max_profile_categories': 10,
      'limits.max_links': 10,
    });
  });
});