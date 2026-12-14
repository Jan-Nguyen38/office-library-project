import { createHash } from 'crypto';
import { OAuthFlowService } from './oauth-flow.service';
import { GoogleOAuthService } from './google-oauth.service';
import { FakeGoogle, identity } from '../../../test/helpers/test-app';

describe('OAuthFlowService', () => {
  const google = new FakeGoogle();
  const flow = new OAuthFlowService(google as unknown as GoogleOAuthService);

  it('startLogin issues state + PKCE S256 and keeps only a safe next path', () => {
    const { url, tx } = flow.startLogin('//evil.example/x');
    const params = new URL(url).searchParams;
    expect(params.get('state')).toBe(tx.state);
    expect(params.get('code_challenge')).toBe(createHash('sha256').update(tx.verifier).digest('base64url'));
    expect(params.get('code_challenge_method')).toBe('S256');
    expect(tx.next).toBe('/');
    expect(flow.startLogin('/documents').tx.next).toBe('/documents');
  });

  it('verifyCallback exchanges the code with the PKCE verifier and returns the identity', async () => {
    const { tx } = flow.startLogin('/documents');
    google.identities.set('good-code', identity('a@acme.test'));
    const result = await flow.verifyCallback(tx, { state: tx.state, code: 'good-code' });
    expect(result).toEqual({ ok: true, identity: identity('a@acme.test'), next: '/documents' });
    expect(google.exchanges.at(-1)).toEqual({ code: 'good-code', verifier: tx.verifier });
  });

  it("maps a failed exchange to 'google' and a bad state to 'state' without calling Google", async () => {
    const { tx } = flow.startLogin('/');
    expect(await flow.verifyCallback(tx, { state: tx.state, code: 'unknown-code' })).toEqual({ ok: false, error: 'google' });
    const before = google.exchanges.length;
    expect(await flow.verifyCallback(tx, { state: 'forged', code: 'good-code' })).toEqual({ ok: false, error: 'state' });
    expect(google.exchanges.length).toBe(before);
  });

  it('re-checks next from the cookie (defence in depth)', async () => {
    google.identities.set('code-2', identity('b@acme.test'));
    const tx = { state: 's', verifier: 'v', next: 'https://evil.example' };
    expect(await flow.verifyCallback(tx, { state: 's', code: 'code-2' })).toMatchObject({ ok: true, next: '/' });
  });
});
