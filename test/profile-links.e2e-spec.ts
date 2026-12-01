import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createAuthTestApp, registerMember } from './helpers/auth.js';
import { MemoryMailTransport } from './helpers/memory-mail.js';

describe('My links (e2e)', () => {
    let app: INestApplication;
    const http = () => request(app.getHttpServer());
    const authOf = (tokens: { accessToken: string }) => ({ Authorization: `Bearer ${tokens.accessToken}` });

    beforeAll(async () => {
        app = await createAuthTestApp(new MemoryMailTransport());
    });
    afterAll(() => app.close());

    const addLink = (tokens: { accessToken: string }, body: object) =>
        http().post('/api/v1/me/links').set(authOf(tokens)).send(body);

    it('starts empty and lists links oldest first, with only id, name and url', async () => {
        const { tokens } = await registerMember(app); // unverified: allowed (AUTH-05)
        const empty = await http().get('/api/v1/me/links').set(authOf(tokens)).expect(200);
        expect(empty.body).toEqual({ data: [] });

        await addLink(tokens, { name: 'Portfolio', url: 'https://behance.net/a' }).expect(201);
        await addLink(tokens, { name: 'GitHub', url: 'https://github.com/a' }).expect(201);

        const list = await http().get('/api/v1/me/links').set(authOf(tokens)).expect(200);
        expect(list.body.data.map((link: { name: string }) => link.name)).toEqual(['Portfolio', 'GitHub']);
        expect(Object.keys(list.body.data[0]).sort()).toEqual(['id', 'name', 'url']);
    });

    it('refuses links that are not https, and reports the field', async () => {
        const { tokens } = await registerMember(app);
        const res = await addLink(tokens, { name: 'Old', url: 'http://example.com' }).expect(400);
        expect(res.body.error.code).toBe('VALIDATION_ERROR');
        expect(res.body.error.details).toEqual(expect.arrayContaining([expect.objectContaining({ field: 'url' })]));
    });

    it('stops at 10 links with LIMIT_REACHED', async () => {
        const { tokens } = await registerMember(app);
        for (let i = 1; i <= 10; i++) {
            await addLink(tokens, { name: `Link ${i}`, url: `https://example.com/${i}` }).expect(201);
        }
        const res = await addLink(tokens, { name: 'One more', url: 'https://example.com/11' }).expect(422);
        expect(res.body.error.code).toBe('LIMIT_REACHED');
    });

    it('cannot go over the limit with simultaneous requests', async () => {
        const { tokens } = await registerMember(app);
        const results = await Promise.all(
            Array.from({ length: 13 }, (_, i) => addLink(tokens, { name: `Link ${i}`, url: `https://example.com/${i}` })),
        );
        const statuses = results.map((res) => res.status);
        expect(statuses.filter((s) => s === 201)).toHaveLength(10);
        expect(statuses.filter((s) => s === 422)).toHaveLength(3);
    });

    it('updates one field at a time, and an empty body changes nothing', async () => {
        const { tokens } = await registerMember(app);
        const { body: link } = await addLink(tokens, { name: 'Portfolio', url: 'https://behance.net/a' }).expect(201);

        const renamed = await http().patch(`/api/v1/me/links/${link.id}`).set(authOf(tokens)).send({ name: 'Work' }).expect(200);
        expect(renamed.body).toEqual({ id: link.id, name: 'Work', url: 'https://behance.net/a' });

        const moved = await http().patch(`/api/v1/me/links/${link.id}`).set(authOf(tokens)).send({ url: 'https://behance.net/b' }).expect(200);
        expect(moved.body.url).toBe('https://behance.net/b');

        const same = await http().patch(`/api/v1/me/links/${link.id}`).set(authOf(tokens)).send({}).expect(200);
        expect(same.body).toEqual(moved.body);
    });

    it("treats another member's link as not found, and leaves it alone", async () => {
        const owner = await registerMember(app);
        const other = await registerMember(app);
        const { body: link } = await addLink(owner.tokens, { name: 'Mine', url: 'https://example.com/mine' }).expect(201);

        const patched = await http().patch(`/api/v1/me/links/${link.id}`).set(authOf(other.tokens)).send({ name: 'Hacked' }).expect(404);
        expect(patched.body.error.code).toBe('NOT_FOUND');
        await http().delete(`/api/v1/me/links/${link.id}`).set(authOf(other.tokens)).expect(404);

        const list = await http().get('/api/v1/me/links').set(authOf(owner.tokens)).expect(200);
        expect(list.body.data).toEqual([{ id: link.id, name: 'Mine', url: 'https://example.com/mine' }]);
    });

    it('deletes a link, and deleting it again is not found', async () => {
        const { tokens } = await registerMember(app);
        const { body: link } = await addLink(tokens, { name: 'Temp', url: 'https://example.com/t' }).expect(201);

        await http().delete(`/api/v1/me/links/${link.id}`).set(authOf(tokens)).expect(204);
        const list = await http().get('/api/v1/me/links').set(authOf(tokens)).expect(200);
        expect(list.body.data).toEqual([]);
        await http().delete(`/api/v1/me/links/${link.id}`).set(authOf(tokens)).expect(404);
    });

    it('rejects a malformed id and requires login', async () => {
        const { tokens } = await registerMember(app);
        const bad = await http().delete('/api/v1/me/links/not-a-uuid').set(authOf(tokens)).expect(400);
        expect(bad.body.error.code).toBe('VALIDATION_ERROR');

        const anonymous = await http().get('/api/v1/me/links').expect(401);
        expect(anonymous.body.error.code).toBe('UNAUTHENTICATED');
    });
});