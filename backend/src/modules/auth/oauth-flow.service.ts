import { Injectable } from '@nestjs/common';
import { createHash, randomBytes } from 'crypto';
import { GoogleIdentity, GoogleOAuthService } from './google-oauth.service';
import { CallbackQuery, OAuthTx, parseCallback } from './utils/oauth-tx';
import { safeNext } from './utils/safe-next';

export type VerifiedCallback = { ok: true; identity: GoogleIdentity; next: string } | { ok: false; error: 'state' | 'google' };

// The OAuth 2.0 / OIDC half of sign-in: PKCE + state out, verified Google identity back.
// Knows nothing about users or sessions.
@Injectable()
export class OAuthFlowService {
  constructor(private readonly google: GoogleOAuthService) {}

  // Step 1: PKCE pair + state; the caller stores the tx in a signed cookie
  startLogin(next: unknown): { url: string; tx: OAuthTx } {
    const state = randomBytes(32).toString('base64url');
    const verifier = randomBytes(32).toString('base64url');
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    return { url: this.google.buildAuthUrl(state, challenge), tx: { state, verifier, next: safeNext(next) } };
  }

  // Step 2: check the transaction against the callback, then exchange the code with Google
  async verifyCallback(tx: unknown, query: CallbackQuery): Promise<VerifiedCallback> {
    const parsed = parseCallback(tx, query);
    if (!parsed.ok) return parsed;
    try {
      const identity = await this.google.exchangeAndVerify(parsed.code, parsed.verifier);
      return { ok: true, identity, next: safeNext(parsed.next) };
    } catch {
      return { ok: false, error: 'google' }; // never log the error: it can carry the code
    }
  }
}
