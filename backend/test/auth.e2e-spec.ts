import request from 'supertest';
import { jest } from '@jest/globals';
import { getModelToken } from '@nestjs/mongoose';
import { JwtService } from '@nestjs/jwt';
import { Model, Types } from 'mongoose';
import {
  ADMIN_EMAIL,
  FRONTEND_URL,
  FakeGoogle,
  cookiesOf,
  createTestApp,
  identity,
  setCookieLine,
  signIn,
} from './helpers/test-app';
import { User } from '../src/modules/users/schemas/user.schema';
import { RefreshToken } from '../src/modules/users/schemas/refresh-token.schema';
import { UserDoc } from '../src/modules/documents/schemas/user-doc.schema';
import {
  hashToken,
  MAX_SESSIONS_PER_USER,
  REFRESH_PER_FAMILY_PER_MIN,
} from '../src/modules/users/refresh-tokens.service';
import { UsersService } from '../src/modules/users/users.service';

describe('Authentication and authorization (e2e)', () => {
  let server: any;
  let google: FakeGoogle;
  let close: (() => Promise<void>) | undefined;
  let users: Model<User>;
  let tokens: Model<RefreshToken>;
  let docs: Model<UserDoc>;
  let usersService: UsersService;

  beforeAll(async () => {
    const t = await createTestApp();
    server = t.server;
    google = t.google;
    close = t.close;
    users = t.app.get(getModelToken(User.name));
    tokens = t.app.get(getModelToken(RefreshToken.name));
    docs = t.app.get(getModelToken(UserDoc.name));
    usersService = t.app.get(UsersService);
  });

  afterAll(async () => {
    await close?.();
  });

  const refresh = (token: string) =>
    request(server).post('/auth/refresh').set('Origin', FRONTEND_URL).set('Cookie', `refresh_token=${token}`);

  describe('route protection', () => {
    it('returns 401 for an API call without a session', async () => {
      const res = await request(server).get('/documents').expect(401);
      expect(res.body.message).toBeDefined();
      await request(server).get('/templates').expect(401);
    });

    it('returns 401 for a forged access token', async () => {
      const forged = new JwtService({ secret: 'not-the-real-secret-0123456789abcdef' }).sign({ sub: new Types.ObjectId().toString() });
      await request(server).get('/documents').set('Cookie', `access_token=${forged}`).expect(401);
    });

    it('returns 403 when a user calls an admin API', async () => {
      const s = await signIn(server, google, identity('user1@acme.test'));
      await request(server)
        .post('/templates')
        .set('Origin', FRONTEND_URL)
        .set('Cookie', `access_token=${s.access}`)
        .send({ name: 'x' })
        .expect(403);
      await request(server).get('/users').set('Cookie', `access_token=${s.access}`).expect(403);
      // Reading templates is allowed to every signed-in user
      await request(server).get('/templates').set('Cookie', `access_token=${s.access}`).expect(200);
    });

    it('lets an admin from ADMIN_EMAILS past the role check', async () => {
      const s = await signIn(server, google, identity(ADMIN_EMAIL));
      const me = await request(server).get('/auth/me').set('Cookie', `access_token=${s.access}`).expect(200);
      expect(me.body.data).toMatchObject({ email: ADMIN_EMAIL, role: 'admin' });
      await request(server).get('/users').set('Cookie', `access_token=${s.access}`).expect(200);
    });

    it('rejects a state-changing request from a foreign Origin', async () => {
      const s = await signIn(server, google, identity('user2@acme.test'));
      await request(server)
        .post('/documents')
        .set('Origin', 'https://evil.example')
        .set('Cookie', `access_token=${s.access}`)
        .send({ templateId: new Types.ObjectId().toString() })
        .expect(403);
    });

    it('sends Cache-Control: no-store on API responses', async () => {
      const res = await request(server).get('/documents').expect(401);
      expect(res.headers['cache-control']).toBe('no-store');
    });
  });

  describe('sign-in (registration and login)', () => {
    it('creates a user on first sign-in with role user, and sets httpOnly cookies', async () => {
      const s = await signIn(server, google, identity('new@acme.test'));
      expect(s.callback.headers.location).toBe(`${FRONTEND_URL}/documents`);
      expect(setCookieLine(s.callback, 'access_token')).toMatch(/HttpOnly/);
      expect(setCookieLine(s.callback, 'access_token')).toMatch(/SameSite=Lax/);
      expect(setCookieLine(s.callback, 'refresh_token')).toMatch(/Path=\/api\/auth/);
      const user = await users.findOne({ email: 'new@acme.test' }).lean();
      expect(user).toMatchObject({ role: 'user', status: 'active', provider: 'google', providerId: 'sub-new@acme.test' });
      // Only the hash of the refresh token is stored
      expect(await tokens.countDocuments({ tokenHash: hashToken(s.refresh) })).toBe(1);
      expect(await tokens.countDocuments({ tokenHash: s.refresh })).toBe(0);
    });

    it('rejects a wrong email domain and stores no user', async () => {
      const s = await signIn(server, google, identity('someone@yahoo.test', { hd: undefined }));
      expect(s.callback.headers.location).toBe(`${FRONTEND_URL}/login?error=domain`);
      expect(s.access).toBeUndefined();
      expect(await users.countDocuments({ email: 'someone@yahoo.test' })).toBe(0);
    });

    it('accepts a personal Gmail account (no hd) when gmail.com is allowed', async () => {
      const s = await signIn(server, google, identity('someone@gmail.com', { hd: undefined }));
      expect(s.callback.headers.location).toBe(`${FRONTEND_URL}/documents`);
      expect(s.access).toBeDefined();
      expect(await users.countDocuments({ email: 'someone@gmail.com' })).toBe(1);
    });

    it('rejects a Workspace-domain email without a matching hd, and a gmail.com email with an hd', async () => {
      const a = await signIn(server, google, identity('nohd@acme.test', { hd: undefined }));
      expect(a.callback.headers.location).toBe(`${FRONTEND_URL}/login?error=domain`);
      const b = await signIn(server, google, identity('odd@gmail.com', { hd: 'acme.test' }));
      expect(b.callback.headers.location).toBe(`${FRONTEND_URL}/login?error=domain`);
      expect(await users.countDocuments({ email: { $in: ['nohd@acme.test', 'odd@gmail.com'] } })).toBe(0);
    });

    it('rejects an allowed hd with an email from another domain, and an unverified email', async () => {
      const a = await signIn(server, google, identity('x@other.test', { hd: 'acme.test' }));
      expect(a.callback.headers.location).toBe(`${FRONTEND_URL}/login?error=domain`);
      const b = await signIn(server, google, identity('unverified@acme.test', { emailVerified: false }));
      expect(b.callback.headers.location).toBe(`${FRONTEND_URL}/login?error=domain`);
      expect(await users.countDocuments({ email: { $in: ['x@other.test', 'unverified@acme.test'] } })).toBe(0);
    });

    it('rejects a wrong state without contacting Google', async () => {
      const start = await request(server).get('/auth/google').expect(302);
      const tx = cookiesOf(start).oauth_tx;
      const before = google.exchanges.length;
      const res = await request(server)
        .get('/auth/google/callback?code=whatever&state=not-the-state')
        .set('Cookie', `oauth_tx=${tx}`)
        .expect(302);
      expect(res.headers.location).toBe(`${FRONTEND_URL}/login?error=state`);
      expect(google.exchanges.length).toBe(before);
      expect(cookiesOf(res).access_token).toBeUndefined();
    });

    it('rejects a callback without the oauth_tx cookie or with a tampered one', async () => {
      const start = await request(server).get('/auth/google').expect(302);
      const state = new URL(start.headers.location).searchParams.get('state');
      const missing = await request(server).get(`/auth/google/callback?code=c&state=${state}`).expect(302);
      expect(missing.headers.location).toBe(`${FRONTEND_URL}/login?error=state`);
      const tampered = await request(server)
        .get(`/auth/google/callback?code=c&state=${state}`)
        .set('Cookie', `oauth_tx=${encodeURIComponent(`j:{"state":"${state}","verifier":"v","next":"/"}`)}`)
        .expect(302);
      expect(tampered.headers.location).toBe(`${FRONTEND_URL}/login?error=state`);
    });

    it('sends PKCE S256 and keeps only a safe next path', async () => {
      const start = await request(server).get('/auth/google?next=//evil.example/x').expect(302);
      expect(start.headers.location).toContain('code_challenge_method=S256');
      expect(setCookieLine(start, 'oauth_tx')).toMatch(/HttpOnly/);
      const tx = cookiesOf(start).oauth_tx;
      const state = new URL(start.headers.location).searchParams.get('state');
      google.identities.set('code-next', identity('next@acme.test'));
      const cb = await request(server)
        .get(`/auth/google/callback?code=code-next&state=${state}`)
        .set('Cookie', `oauth_tx=${tx}`)
        .expect(302);
      expect(cb.headers.location).toBe(`${FRONTEND_URL}/`);
    });

    it('rejects an email that already belongs to another account (conflict)', async () => {
      await signIn(server, google, identity('dup@acme.test'));
      const s = await signIn(server, google, identity('dup@acme.test', { sub: 'a-different-sub' }));
      expect(s.callback.headers.location).toBe(`${FRONTEND_URL}/login?error=conflict`);
      expect(await users.countDocuments({ email: 'dup@acme.test' })).toBe(1);
    });

    it('redirects to /login?error=server when sign-in fails unexpectedly (e.g. database down)', async () => {
      const spy = jest.spyOn(usersService, 'findByProvider').mockRejectedValueOnce(new Error('database down') as never);
      try {
        const s = await signIn(server, google, identity('dbdown@acme.test'));
        expect(s.callback.headers.location).toBe(`${FRONTEND_URL}/login?error=server`);
        expect(s.access).toBeUndefined();
        expect(s.refresh).toBeUndefined();
      } finally {
        spy.mockRestore();
      }
    });
  });

  describe('refresh rotation', () => {
    it('rotates: a refresh returns a new pair and marks the old token replaced', async () => {
      const s = await signIn(server, google, identity('rot@acme.test'));
      const res = await refresh(s.refresh).expect(200);
      const next = cookiesOf(res);
      expect(next.refresh_token).toBeDefined();
      expect(next.refresh_token).not.toBe(s.refresh);
      const old = await tokens.findOne({ tokenHash: hashToken(s.refresh) }).lean();
      expect(old?.replacedAt).toBeInstanceOf(Date);
      await request(server).get('/documents').set('Cookie', `access_token=${next.access_token}`).expect(200);
    });

    it('lets two parallel refreshes with the same token both succeed', async () => {
      const s = await signIn(server, google, identity('parallel@acme.test'));
      const [a, b] = await Promise.all([refresh(s.refresh), refresh(s.refresh)]);
      expect(a.status).toBe(200);
      expect(b.status).toBe(200);
      const ca = cookiesOf(a);
      const cb = cookiesOf(b);
      // Both new refresh tokens are usable
      await refresh(ca.refresh_token).expect(200);
      await refresh(cb.refresh_token).expect(200);
    });

    it('creates one new token, not one per request, when many refreshes race with the same token', async () => {
      // Next.js prefetches, several windows sharing one cookie jar, and resume redirects all refresh at once
      const s = await signIn(server, google, identity('burst@acme.test'));
      const family = (await tokens.findOne({ tokenHash: hashToken(s.refresh) }).lean())!.familyId;
      const results = await Promise.all(Array.from({ length: 6 }, () => refresh(s.refresh)));
      expect(results.map((r) => r.status)).toEqual([200, 200, 200, 200, 200, 200]);
      const issued = new Set(results.map((r) => cookiesOf(r).refresh_token));
      expect(issued.size).toBe(1);
      // A straggler a moment later (still inside the grace window) gets the same token too
      const late = await refresh(s.refresh).expect(200);
      expect(cookiesOf(late).refresh_token).toBe([...issued][0]);
      expect(await tokens.countDocuments({ familyId: family })).toBe(2);
    });

    it('treats reuse after 30 seconds as theft and deletes the whole family', async () => {
      const s = await signIn(server, google, identity('reuse@acme.test'));
      const family = (await tokens.findOne({ tokenHash: hashToken(s.refresh) }).lean())!.familyId;
      const rotated = cookiesOf(await refresh(s.refresh).expect(200));
      // Pretend the rotation happened 31 seconds ago
      await tokens.updateOne({ tokenHash: hashToken(s.refresh) }, { replacedAt: new Date(Date.now() - 31_000) });

      const attack = await refresh(s.refresh).expect(401);
      expect(setCookieLine(attack, 'refresh_token')).toMatch(/Expires=Thu, 01 Jan 1970/);

      expect(await tokens.countDocuments({ familyId: family })).toBe(0);
      // The legitimate holder's newest token no longer works either
      await refresh(rotated.refresh_token).expect(401);
    });

    it('limits how many tokens one session can mint per minute, across rotations', async () => {
      const s = await signIn(server, google, identity('spam@acme.test'));
      const family = (await tokens.findOne({ tokenHash: hashToken(s.refresh) }).lean())!.familyId;
      // Each rotation yields a new token, so a per-token limit alone would reset every time
      let current = s.refresh;
      for (let i = 0; i < REFRESH_PER_FAMILY_PER_MIN; i++) {
        current = cookiesOf(await refresh(current).expect(200)).refresh_token;
      }
      const limited = await refresh(current).expect(429);
      // The session survives: no cookie is cleared and the token is not consumed
      expect(limited.headers['set-cookie']).toBeUndefined();
      const live = await tokens.findOne({ tokenHash: hashToken(current) }).lean();
      expect(live?.replacedAt).toBeNull();
      expect(await tokens.countDocuments({ familyId: family })).toBe(REFRESH_PER_FAMILY_PER_MIN + 1);
      // Other sessions of the same user are unaffected
      const other = await signIn(server, google, identity('spam@acme.test'));
      await refresh(other.refresh).expect(200);
    });

    it('returns 401 for a missing or unknown refresh token', async () => {
      await request(server).post('/auth/refresh').set('Origin', FRONTEND_URL).expect(401);
      await refresh('not-a-real-token').expect(401);
    });
  });

  describe('logout', () => {
    it('returns 204, clears both cookies and revokes the family even with an expired access token', async () => {
      const s = await signIn(server, google, identity('logout@acme.test'));
      const user = await users.findOne({ email: 'logout@acme.test' }).lean();
      const expired = new JwtService({ secret: process.env.JWT_SECRET }).sign({
        sub: String(user?._id),
        exp: Math.floor(Date.now() / 1000) - 60,
      });

      const res = await request(server)
        .post('/auth/logout')
        .set('Origin', FRONTEND_URL)
        .set('Cookie', `access_token=${expired}; refresh_token=${s.refresh}`)
        .expect(204);
      expect(setCookieLine(res, 'access_token')).toMatch(/Expires=Thu, 01 Jan 1970/);
      expect(setCookieLine(res, 'refresh_token')).toMatch(/Path=\/api\/auth/);
      expect(setCookieLine(res, 'refresh_token')).toMatch(/Expires=Thu, 01 Jan 1970/);
      await refresh(s.refresh).expect(401);
      // The family's rows are deleted, not kept as revoked
      expect(await tokens.countDocuments({ userId: user?._id })).toBe(0);
    });

    it('is idempotent without any cookie', async () => {
      await request(server).post('/auth/logout').set('Origin', FRONTEND_URL).expect(204);
    });
  });

  describe('documents ownership and sharing', () => {
    it('gives user A a 404 on user B\'s document', async () => {
      const a = await signIn(server, google, identity('alice@acme.test'));
      const b = await signIn(server, google, identity('bob@acme.test'));
      const bob = await users.findOne({ email: 'bob@acme.test' }).lean();
      const doc = await docs.create({ title: 'Bob', templateId: new Types.ObjectId(), ownerId: bob?._id, content: '<p>b</p>' });

      await request(server).get(`/documents/${String(doc._id)}`).set('Cookie', `access_token=${b.access}`).expect(200);
      await request(server).get(`/documents/${String(doc._id)}`).set('Cookie', `access_token=${a.access}`).expect(404);
      await request(server)
        .patch(`/documents/${String(doc._id)}`)
        .set('Origin', FRONTEND_URL)
        .set('Cookie', `access_token=${a.access}`)
        .send({ title: 'stolen' })
        .expect(404);
      await request(server)
        .delete(`/documents/${String(doc._id)}`)
        .set('Origin', FRONTEND_URL)
        .set('Cookie', `access_token=${a.access}`)
        .expect(404);
      const list = await request(server).get('/documents').set('Cookie', `access_token=${a.access}`).expect(200);
      expect(list.body.data).toEqual([]);
      expect(await docs.countDocuments({ _id: doc._id, title: 'Bob' })).toBe(1);
    });

    it('opens a share link without signing in', async () => {
      const owner = await users.findOne({ email: 'bob@acme.test' }).lean();
      await docs.create({ title: 'Shared', templateId: new Types.ObjectId(), ownerId: owner?._id, content: '<p>hi</p><script>x</script>', shareId: 'share-123' });
      const res = await request(server).get('/documents/shared/share-123').expect(200);
      expect(res.body.data).toMatchObject({ title: 'Shared', content: '<p>hi</p>' });
    });

    it('hides legacy documents that have no ownerId without deleting them', async () => {
      const s = await signIn(server, google, identity('legacy@acme.test'));
      await docs.collection.insertOne({ title: 'Legacy', templateId: new Types.ObjectId(), content: '' });
      const list = await request(server).get('/documents').set('Cookie', `access_token=${s.access}`).expect(200);
      expect(list.body.data.find((d: { title: string }) => d.title === 'Legacy')).toBeUndefined();
      expect(await docs.countDocuments({ title: 'Legacy' })).toBe(1);
    });
  });

  describe('session cap', () => {
    it(`keeps at most ${MAX_SESSIONS_PER_USER} sessions per user and ends the least recently used`, async () => {
      const sessions: string[] = [];
      for (let i = 0; i <= MAX_SESSIONS_PER_USER; i++) {
        sessions.push((await signIn(server, google, identity('many@acme.test'))).refresh);
      }
      const user = await users.findOne({ email: 'many@acme.test' }).lean();
      expect(await tokens.distinct('familyId', { userId: user?._id })).toHaveLength(MAX_SESSIONS_PER_USER);
      // The oldest sign-in was ended; the newest still works
      await refresh(sessions[0]).expect(401);
      await refresh(sessions[MAX_SESSIONS_PER_USER]).expect(200);
    });

    it('ranks sessions by last use, so a refreshed old session survives', async () => {
      const first = await signIn(server, google, identity('lru@acme.test'));
      const second = await signIn(server, google, identity('lru@acme.test'));
      // Using the first session makes the second the least recently used
      const firstNow = cookiesOf(await refresh(first.refresh).expect(200)).refresh_token;
      for (let i = 2; i <= MAX_SESSIONS_PER_USER; i++) await signIn(server, google, identity('lru@acme.test'));
      await refresh(second.refresh).expect(401);
      await refresh(firstNow).expect(200);
    });
  });

  describe('admin: disabling users and the last admin', () => {
    it('disabling a user ends their session at once and blocks the next sign-in', async () => {
      const admin = await signIn(server, google, identity(ADMIN_EMAIL));
      const victim = await signIn(server, google, identity('leaver@acme.test'));
      await request(server).get('/documents').set('Cookie', `access_token=${victim.access}`).expect(200);
      const leaver = await users.findOne({ email: 'leaver@acme.test' }).lean();

      await request(server)
        .patch(`/users/${String(leaver?._id)}`)
        .set('Origin', FRONTEND_URL)
        .set('Cookie', `access_token=${admin.access}`)
        .send({ status: 'disabled' })
        .expect(200);

      await request(server).get('/documents').set('Cookie', `access_token=${victim.access}`).expect(401);
      await refresh(victim.refresh).expect(401);
      expect(await tokens.countDocuments({ userId: leaver?._id })).toBe(0);
      const again = await signIn(server, google, identity('leaver@acme.test'));
      expect(again.callback.headers.location).toBe(`${FRONTEND_URL}/login?error=disabled`);
    });

    it('refuses to demote or disable the last active admin', async () => {
      const admin = await signIn(server, google, identity(ADMIN_EMAIL));
      const me = await users.findOne({ email: ADMIN_EMAIL }).lean();
      expect(await users.countDocuments({ role: 'admin', status: 'active' })).toBe(1);
      for (const body of [{ role: 'user' }, { status: 'disabled' }]) {
        await request(server)
          .patch(`/users/${String(me?._id)}`)
          .set('Origin', FRONTEND_URL)
          .set('Cookie', `access_token=${admin.access}`)
          .send(body)
          .expect(409);
      }
    });
  });

  it('rate-limits /auth/google to 20 requests per minute per IP', async () => {
    const ip = '192.0.2.77';
    for (let i = 0; i < 20; i++) {
      await request(server).get('/auth/google').set('X-Forwarded-For', ip).expect(302);
    }
    await request(server).get('/auth/google').set('X-Forwarded-For', ip).expect(429);
    // Another client behind a different address is unaffected
    await request(server).get('/auth/google').set('X-Forwarded-For', '192.0.2.78').expect(302);
  });

  it('keeps GET / public', async () => {
    await request(server).get('/').expect(200);
  });
});
