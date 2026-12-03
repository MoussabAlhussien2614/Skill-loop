import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { Service } from '../src/services/service.entity.js';
import { createAuthTestApp, registerMember } from './helpers/auth.js';
import { MemoryMailTransport } from './helpers/memory-mail.js';

const png = () => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32, 1)]);

describe('Public profile (e2e)', () => {
    let app: INestApplication;
    let categoryId: string;
    const http = () => request(app.getHttpServer());
    const authOf = (tokens: { accessToken: string }) => ({ Authorization: `Bearer ${tokens.accessToken}` });
    const sql = (query: string, params: unknown[] = []) => app.get(DataSource).query(query, params);

    beforeAll(async () => {
        app = await createAuthTestApp(new MemoryMailTransport());
        categoryId = (await sql(`SELECT id FROM categories WHERE is_active AND NOT is_other ORDER BY sort_order LIMIT 1`))[0].id;
    });
    afterAll(() => app.close());

    async function memberWithProfile() {
        const { email, tokens } = await registerMember(app);
        const [{ id, phone }] = await sql(`SELECT id, phone FROM users WHERE email = $1`, [email]);
        await http().patch('/api/v1/me').set(authOf(tokens)).send({ bio: 'English teacher', city: 'Amman' }).expect(200);
        await http().post('/api/v1/me/links').set(authOf(tokens)).send({ name: 'Portfolio', url: 'https://behance.net/a' }).expect(201);
        await http().post('/api/v1/me/categories').set(authOf(tokens)).send({ categoryId }).expect(201);
        return { email, phone: phone as string, id: id as string, tokens };
    }

    const addService = (providerId: string, title: string, status: 'ACTIVE' | 'PAUSED') =>
        app.get(DataSource).getRepository(Service).insert({
            providerId,
            categoryId,
            title,
            description: 'A description that is long enough to be valid.',
            type: 'SESSION',
            durationMinutes: 60,
            level: 'BEGINNER',
            mode: 'ONLINE',
            pricePoints: 20,
            suggestedPoints: 20,
            status,
        });

    it('shows the profile to anyone, with exactly the public fields', async () => {
        const member = await memberWithProfile();
        await sql(`UPDATE users SET verified_badge_at = now() WHERE id = $1`, [member.id]);

        const res = await http().get(`/api/v1/users/${member.id}`).expect(200); // no login
        expect(Object.keys(res.body).sort()).toEqual([
            'bio', 'categories', 'city', 'completedBookingsCount', 'fullName', 'hasVerifiedBadge',
            'id', 'links', 'memberSince', 'photoUrl', 'ratingAvg', 'ratingCount', 'services',
        ]);
        expect(res.body).toMatchObject({
            id: member.id, bio: 'English teacher', city: 'Amman', hasVerifiedBadge: true, photoUrl: null,
            ratingCount: 0, completedBookingsCount: 0,
        });
        expect(res.body.links).toEqual([expect.objectContaining({ name: 'Portfolio', url: 'https://behance.net/a' })]);
        expect(res.body.categories).toEqual([expect.objectContaining({ category: expect.objectContaining({ id: categoryId }) })]);
    });

    it('never shows the email or the phone, anywhere in the response (PROF-07)', async () => {
        const member = await memberWithProfile();
        await addService(member.id, 'Spoken English practice', 'ACTIVE');

        const res = await http().get(`/api/v1/users/${member.id}`).expect(200);
        const text = JSON.stringify(res.body);
        expect(text).not.toContain(member.email);
        expect(text).not.toContain(member.phone);
        expect(text).not.toMatch(/"(email|phone|role|pointsAvailable|status)"/);
    });

    it('lists active services only', async () => {
        const member = await memberWithProfile();
        await addService(member.id, 'Spoken English practice', 'ACTIVE');
        await addService(member.id, 'Paused lesson', 'PAUSED');

        const res = await http().get(`/api/v1/users/${member.id}`).expect(200);
        expect(res.body.services.map((card: { title: string }) => card.title)).toEqual(['Spoken English practice']);
        expect(res.body.services[0].provider).toMatchObject({ id: member.id });
    });

    it('shows the photo', async () => {
        const member = await memberWithProfile();
        const uploaded = await http().put('/api/v1/me/photo').set(authOf(member.tokens)).attach('photo', png(), { filename: 'me.png' }).expect(200);

        const res = await http().get(`/api/v1/users/${member.id}`).expect(200);
        expect(res.body.photoUrl).toBe(uploaded.body.photoUrl);
    });

    it('answers 404 for an unknown id, a malformed id and a suspended member', async () => {
        const member = await memberWithProfile();
        await http().get(`/api/v1/users/${member.id}`).expect(200);

        await sql(`UPDATE users SET status = 'SUSPENDED' WHERE id = $1`, [member.id]);
        const suspended = await http().get(`/api/v1/users/${member.id}`).expect(404);
        expect(suspended.body.error.code).toBe('NOT_FOUND');

        await http().get('/api/v1/users/3f6c2a9e-8b1d-4c7a-9e2f-1a2b3c4d5e6f').expect(404);
        await http().get('/api/v1/users/not-a-uuid').expect(404);
    });
});