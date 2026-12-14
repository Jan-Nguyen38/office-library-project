import { Test, TestingModuleBuilder } from '@nestjs/testing';
import { NestExpressApplication } from '@nestjs/platform-express';
import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import { GoogleIdentity, GoogleOAuthService } from '../../src/modules/auth/google-oauth.service';

export const FRONTEND_URL = 'http://localhost:3000';
export const ALLOWED_DOMAIN = 'acme.test';
export const ADMIN_EMAIL = 'boss@acme.test';

// Stands in for Google: the tests decide which identity each authorization code yields
export class FakeGoogle {
  readonly identities = new Map<string, GoogleIdentity>();
  readonly exchanges: Array<{ code: string; verifier: string }> = [];

  buildAuthUrl(state: string, codeChallenge: string) {
    return `https://accounts.google.test/o/oauth2/v2/auth?state=${state}&code_challenge=${codeChallenge}&code_challenge_method=S256`;
  }

  async exchangeAndVerify(code: string, verifier: string): Promise<GoogleIdentity> {
    this.exchanges.push({ code, verifier });
    const identity = this.identities.get(code);
    if (!identity) throw new Error('invalid_grant');
    return identity;
  }
}

export const identity = (email: string, overrides: Partial<GoogleIdentity> = {}): GoogleIdentity => ({
  sub: `sub-${email}`,
  email,
  emailVerified: true,
  hd: email.split('@')[1],
  name: email.split('@')[0],
  picture: 'https://lh3.googleusercontent.com/a/test',
  ...overrides,
});

// override: extra provider overrides for one suite (e.g. a fake OCR engine)
export async function createTestApp(override?: (b: TestingModuleBuilder) => TestingModuleBuilder) {
  const mongo = await MongoMemoryServer.create();
  Object.assign(process.env, {
    MONGODB_URI: mongo.getUri('auth-e2e'),
    GOOGLE_CLIENT_ID: 'test-client-id',
    GOOGLE_CLIENT_SECRET: 'test-client-secret',
    GOOGLE_CALLBACK_URL: `${FRONTEND_URL}/api/auth/google/callback`,
    JWT_SECRET: 'test-jwt-secret-0123456789abcdef0123456789',
    COOKIE_SECRET: 'test-cookie-secret-0123456789abcdef01234567',
    FRONTEND_URL,
    ALLOWED_EMAIL_DOMAINS: `${ALLOWED_DOMAIN},gmail.com`,
    ADMIN_EMAILS: ADMIN_EMAIL,
    NODE_ENV: 'test',
  });

  // Imported only now: ConfigModule.forRoot() reads and validates process.env when app.module loads
  const { AppModule } = await import('../../src/app.module.js');
  const { configureApp } = await import('../../src/core/configure-app.js');

  const google = new FakeGoogle();
  let app: NestExpressApplication;
  try {
    let builder = Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(GoogleOAuthService)
      .useValue(google);
    if (override) builder = override(builder);
    const moduleRef = await builder.compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({ logger: ['error'] });
    configureApp(app);
    await app.init();
  } catch (e) {
    await mongo.stop();
    throw e;
  }

  const close = async () => {
    await app.close();
    await mongo.stop();
  };
  return { app, google, server: app.getHttpServer(), close };
}

// "name=value" pairs from Set-Cookie, as a browser would send them back
export function cookiesOf(res: request.Response): Record<string, string> {
  const raw = res.headers['set-cookie'] as unknown as string[] | undefined;
  const out: Record<string, string> = {};
  for (const line of raw ?? []) {
    const [pair] = line.split(';');
    const i = pair.indexOf('=');
    out[pair.slice(0, i)] = pair.slice(i + 1);
  }
  return out;
}

export function setCookieLine(res: request.Response, name: string): string | undefined {
  const raw = res.headers['set-cookie'] as unknown as string[] | undefined;
  return raw?.find((l) => l.startsWith(`${name}=`));
}

export interface Session {
  access: string;
  refresh: string;
  callback: request.Response;
}

let codeCounter = 0;

// Full browser round trip: /auth/google -> (fake Google) -> /auth/google/callback
export async function signIn(server: any, google: FakeGoogle, who: ReturnType<typeof identity>): Promise<Session> {
  // Each simulated browser gets its own client IP (trusted from the loopback proxy hop),
  // so the 20/min per-IP login limit does not trip across the whole suite
  const ip = `10.0.${Math.floor(++codeCounter / 250)}.${codeCounter % 250}`;
  const start = await request(server).get('/auth/google?next=/documents').set('X-Forwarded-For', ip).expect(302);
  const tx = cookiesOf(start).oauth_tx;
  const state = new URL(start.headers.location).searchParams.get('state') ?? '';
  const code = `code-${codeCounter}`;
  google.identities.set(code, who);
  const callback = await request(server)
    .get(`/auth/google/callback?code=${code}&state=${state}`)
    .set('Cookie', `oauth_tx=${tx}`)
    .set('X-Forwarded-For', ip)
    .expect(302);
  const c = cookiesOf(callback);
  return { access: c.access_token, refresh: c.refresh_token, callback };
}
