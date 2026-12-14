import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CodeChallengeMethod, OAuth2Client } from 'google-auth-library';
import { parseList } from '../../config/env.validation';
import { CONSUMER_GOOGLE_DOMAINS } from './policies/email-domain';

export interface GoogleIdentity {
  sub: string;
  email: string;
  emailVerified: boolean;
  hd?: string;
  name: string;
  picture: string;
}

// The only class that talks to Google. Tests replace it with a fake.
@Injectable()
export class GoogleOAuthService {
  private readonly client: OAuth2Client;
  private readonly clientId: string;
  private readonly hostedDomain?: string;

  constructor(config: ConfigService) {
    this.clientId = config.getOrThrow<string>('GOOGLE_CLIENT_ID');
    this.client = new OAuth2Client({
      clientId: this.clientId,
      clientSecret: config.getOrThrow<string>('GOOGLE_CLIENT_SECRET'),
      redirectUri: config.getOrThrow<string>('GOOGLE_CALLBACK_URL'),
    });
    // With exactly one allowed domain, ask Google to show only that domain's accounts (a UI hint, not a check)
    const domains = parseList(config.get<string>('ALLOWED_EMAIL_DOMAINS'));
    // (never for gmail.com: personal accounts have no hosted domain)
    this.hostedDomain = domains.length === 1 && !CONSUMER_GOOGLE_DOMAINS.has(domains[0]) ? domains[0] : undefined;
  }

  buildAuthUrl(state: string, codeChallenge: string): string {
    return this.client.generateAuthUrl({
      response_type: 'code',
      scope: ['openid', 'email', 'profile'],
      prompt: 'select_account',
      access_type: 'online',
      state,
      code_challenge: codeChallenge,
      code_challenge_method: CodeChallengeMethod.S256,
      hd: this.hostedDomain,
    });
  }

  // Exchanges the code (with the PKCE verifier) and verifies the ID token: signature, aud, iss and exp
  async exchangeAndVerify(code: string, codeVerifier: string): Promise<GoogleIdentity> {
    const { tokens } = await this.client.getToken({ code, codeVerifier });
    if (!tokens.id_token) throw new Error('Google returned no ID token');
    const ticket = await this.client.verifyIdToken({ idToken: tokens.id_token, audience: this.clientId });
    const p = ticket.getPayload();
    if (!p?.sub || !p.email) throw new Error('ID token is missing sub or email');
    return {
      sub: p.sub,
      email: p.email,
      emailVerified: p.email_verified === true,
      hd: p.hd,
      name: p.name ?? '',
      picture: p.picture ?? '',
    };
  }
}
