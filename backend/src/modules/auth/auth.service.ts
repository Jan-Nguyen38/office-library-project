import { HttpException, HttpStatus, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { parseList } from '../../config/env.validation';
import { isDuplicateKeyError } from '../../common/utils/mongo';
import { UsersService } from '../users/users.service';
import { ClientMeta, RefreshTokensService } from '../users/refresh-tokens.service';
import type { LeanUser } from '../users/repositories/user.repository';
import { ADMIN_ROLE, DEFAULT_ROLE, DISABLED_STATUS } from '../users/users.constants';
import { GoogleIdentity } from './google-oauth.service';
import { OAuthFlowService } from './oauth-flow.service';
import { CallbackQuery } from './utils/oauth-tx';
import { isAllowedGoogleAccount } from './policies/email-domain';
import {
  LoginError,
  PROVIDER_GOOGLE,
  SESSION_EXPIRED_MESSAGE,
  TOO_MANY_REQUESTS_MESSAGE,
} from './auth.constants';

export type { LoginError } from './auth.constants';

export interface SessionPair {
  accessToken: string;
  refreshToken: string;
}

type LoginFailure = { error: LoginError };
type UserOrFailure = { user: LeanUser } | LoginFailure;

const CONFLICT: LoginFailure = { error: 'conflict' };

// A unique index refused the write: another account already owns this email or identity
async function conflictOnDuplicate(write: () => Promise<LeanUser | null>): Promise<LeanUser | null | LoginFailure> {
  try {
    return await write();
  } catch (e) {
    if (isDuplicateKeyError(e)) return CONFLICT;
    throw e;
  }
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private readonly allowedDomains: string[];
  private readonly adminEmails: string[];

  constructor(
    config: ConfigService,
    private readonly jwt: JwtService,
    private readonly oauth: OAuthFlowService,
    private readonly users: UsersService,
    private readonly refreshTokens: RefreshTokensService,
  ) {
    this.allowedDomains = parseList(config.get<string>('ALLOWED_EMAIL_DOMAINS'));
    this.adminEmails = parseList(config.get<string>('ADMIN_EMAILS'));
  }

  startLogin(next: unknown) {
    return this.oauth.startLogin(next);
  }

  // The whole Google callback: verify the OAuth transaction, then sign the user in.
  // Unexpected errors (database down...) are thrown; the controller turns them into error=server.
  async handleGoogleCallback(
    tx: unknown,
    query: CallbackQuery,
    meta: ClientMeta,
  ): Promise<{ error: LoginError | 'state' | 'google' } | { session: SessionPair; next: string }> {
    const verified = await this.oauth.verifyCallback(tx, query);
    if (!verified.ok) return { error: verified.error };
    const result = await this.completeLogin(verified.identity, meta);
    if ('error' in result) return result;
    return { session: result, next: verified.next };
  }

  // After Google returned a verified identity. Registration = first successful sign-in.
  async completeLogin(identity: GoogleIdentity, meta: ClientMeta): Promise<LoginFailure | SessionPair> {
    const email = identity.email.toLowerCase();
    if (!isAllowedGoogleAccount(email, identity.hd, identity.emailVerified, this.allowedDomains)) {
      return { error: 'domain' }; // nothing is stored for rejected accounts
    }
    const existing = await this.users.findByProvider(PROVIDER_GOOGLE, identity.sub);
    const outcome = existing ? await this.loginExisting(existing, identity, email) : await this.registerNew(identity, email);
    if ('error' in outcome) return outcome;
    return this.issueSession(outcome.user, meta);
  }

  private async loginExisting(user: LeanUser, identity: GoogleIdentity, email: string): Promise<UserOrFailure> {
    if (user.status === DISABLED_STATUS) return { error: 'disabled' };
    const owner = await this.users.findByEmail(email);
    if (owner && String(owner._id) !== String(user._id)) return CONFLICT;
    const updated = await conflictOnDuplicate(() =>
      this.users.recordLogin(String(user._id), {
        email,
        name: identity.name,
        avatarUrl: identity.picture,
        // Promote only; never demote automatically (see CLAUDE.md: ADMIN_EMAILS)
        ...(this.isListedAdmin(email) && user.role !== ADMIN_ROLE ? { role: ADMIN_ROLE } : {}),
      }),
    );
    if (updated && 'error' in updated) return updated;
    // Deleted between the lookup and the update
    if (!updated) throw new Error('User disappeared during sign-in');
    return { user: updated };
  }

  private async registerNew(identity: GoogleIdentity, email: string): Promise<UserOrFailure> {
    if (await this.users.findByEmail(email)) return CONFLICT;
    const created = await conflictOnDuplicate(() =>
      this.users.create({
        provider: PROVIDER_GOOGLE,
        providerId: identity.sub,
        email,
        name: identity.name,
        avatarUrl: identity.picture,
        role: this.isListedAdmin(email) ? ADMIN_ROLE : DEFAULT_ROLE,
      }),
    );
    if (!created) throw new Error('User was not created');
    if ('error' in created) return created;
    this.logger.log(`New user registered: ${String(created._id)}`);
    return { user: created };
  }

  private async issueSession(user: LeanUser, meta: ClientMeta): Promise<SessionPair> {
    const { token } = await this.refreshTokens.startSession(user._id, meta);
    return { accessToken: this.signAccess(String(user._id)), refreshToken: token };
  }

  async refresh(refreshToken: string, meta: ClientMeta): Promise<SessionPair> {
    const result = await this.refreshTokens.rotate(refreshToken, meta);
    if (!result.ok && result.reason === 'rate_limited') {
      // The session is still valid: the caller keeps its cookies and may retry later
      throw new HttpException(TOO_MANY_REQUESTS_MESSAGE, HttpStatus.TOO_MANY_REQUESTS);
    }
    if (!result.ok) throw new UnauthorizedException(SESSION_EXPIRED_MESSAGE);
    const user = await this.users.findActiveForAuth(result.userId);
    if (!user) {
      await this.refreshTokens.revokeFamily(result.familyId);
      throw new UnauthorizedException(SESSION_EXPIRED_MESSAGE);
    }
    return { accessToken: this.signAccess(result.userId), refreshToken: result.token };
  }

  async logout(refreshToken?: string) {
    if (refreshToken) await this.refreshTokens.revokeByToken(refreshToken);
  }

  private isListedAdmin(email: string) {
    return this.adminEmails.includes(email);
  }

  private signAccess(userId: string) {
    return this.jwt.sign({ sub: userId });
  }
}
