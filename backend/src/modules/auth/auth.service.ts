import { HttpException, HttpStatus, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { createHash, randomBytes } from 'crypto';
import { parseList } from '../../config/env.validation';
import { UsersService } from '../users/users.service';
import { ClientMeta, RefreshTokensService } from '../users/refresh-tokens.service';
import { GoogleIdentity, GoogleOAuthService } from './google-oauth.service';
import { OAuthTx } from './cookies';
import { isAllowedGoogleAccount } from './email-domain';

export type LoginError = 'domain' | 'disabled' | 'conflict';

export interface SessionPair {
  accessToken: string;
  refreshToken: string;
}

const isDuplicateKey = (e: unknown) => (e as { code?: number })?.code === 11000;

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private readonly allowedDomains: string[];
  private readonly adminEmails: string[];

  constructor(
    config: ConfigService,
    private readonly jwt: JwtService,
    private readonly google: GoogleOAuthService,
    private readonly users: UsersService,
    private readonly refreshTokens: RefreshTokensService,
  ) {
    this.allowedDomains = parseList(config.get<string>('ALLOWED_EMAIL_DOMAINS'));
    this.adminEmails = parseList(config.get<string>('ADMIN_EMAILS'));
  }

  // Step 1: PKCE pair + state; the caller stores the tx in a signed cookie
  startLogin(next: string): { url: string; tx: OAuthTx } {
    const state = randomBytes(32).toString('base64url');
    const verifier = randomBytes(32).toString('base64url');
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    return { url: this.google.buildAuthUrl(state, challenge), tx: { state, verifier, next } };
  }

  // Step 2: after Google returned a verified identity. Registration = first successful sign-in.
  async completeLogin(identity: GoogleIdentity, meta: ClientMeta): Promise<{ error: LoginError } | SessionPair> {
    const email = identity.email.toLowerCase();
    if (!isAllowedGoogleAccount(email, identity.hd, identity.emailVerified, this.allowedDomains)) {
      return { error: 'domain' }; // nothing is stored for rejected accounts
    }

    const isListedAdmin = this.adminEmails.includes(email);
    let user = await this.users.findByProvider('google', identity.sub);

    if (user) {
      if (user.status === 'disabled') return { error: 'disabled' };
      const owner = await this.users.findByEmail(email);
      if (owner && String(owner._id) !== String(user._id)) return { error: 'conflict' };
      try {
        user = await this.users.recordLogin(String(user._id), {
          email,
          name: identity.name,
          avatarUrl: identity.picture,
          // Promote only; never demote automatically
          ...(isListedAdmin && user.role !== 'admin' ? { role: 'admin' as const } : {}),
        });
      } catch (e) {
        if (isDuplicateKey(e)) return { error: 'conflict' };
        throw e;
      }
    } else {
      if (await this.users.findByEmail(email)) return { error: 'conflict' };
      try {
        user = await this.users.create({
          provider: 'google',
          providerId: identity.sub,
          email,
          name: identity.name,
          avatarUrl: identity.picture,
          role: isListedAdmin ? 'admin' : 'user',
        });
      } catch (e) {
        if (isDuplicateKey(e)) return { error: 'conflict' };
        throw e;
      }
      this.logger.log(`New user registered: ${String(user._id)}`);
    }

    if (!user) throw new UnauthorizedException();
    const { token } = await this.refreshTokens.startSession(user._id, meta);
    return { accessToken: this.signAccess(String(user._id)), refreshToken: token };
  }

  async refresh(refreshToken: string, meta: ClientMeta): Promise<SessionPair> {
    const result = await this.refreshTokens.rotate(refreshToken, meta);
    if (!result.ok && result.reason === 'rate_limited') {
      // The session is still valid: the caller keeps its cookies and may retry later
      throw new HttpException('Too many requests, please try again later', HttpStatus.TOO_MANY_REQUESTS);
    }
    if (!result.ok) throw new UnauthorizedException('Session expired, please sign in again');
    const user = await this.users.findActiveForAuth(result.userId);
    if (!user) {
      await this.refreshTokens.revokeFamily(result.familyId);
      throw new UnauthorizedException('Session expired, please sign in again');
    }
    return { accessToken: this.signAccess(result.userId), refreshToken: result.token };
  }

  async logout(refreshToken?: string) {
    if (refreshToken) await this.refreshTokens.revokeByToken(refreshToken);
  }

  private signAccess(userId: string) {
    return this.jwt.sign({ sub: userId });
  }
}
