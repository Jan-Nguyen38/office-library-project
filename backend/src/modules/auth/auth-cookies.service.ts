import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { CookieOptions, Response } from 'express';
import {
  ACCESS_COOKIE,
  ACCESS_PATH,
  ACCESS_TTL_SEC,
  OAUTH_TX_COOKIE,
  OAUTH_TX_PATH,
  OAUTH_TX_TTL_MS,
  REFRESH_COOKIE,
  REFRESH_PATH,
  REFRESH_TTL_MS,
} from './auth.constants';
import type { OAuthTx } from './utils/oauth-tx';

// Every auth cookie is httpOnly and SameSite=Lax; Secure only when NODE_ENV=production
// (local dev runs on plain http://localhost).
@Injectable()
export class AuthCookiesService {
  constructor(private readonly config: ConfigService) {}

  setSession(res: Response, accessToken: string, refreshToken: string) {
    res.cookie(ACCESS_COOKIE, accessToken, { ...this.base(), path: ACCESS_PATH, maxAge: ACCESS_TTL_SEC * 1000 });
    res.cookie(REFRESH_COOKIE, refreshToken, { ...this.base(), path: REFRESH_PATH, maxAge: REFRESH_TTL_MS });
  }

  clearSession(res: Response) {
    res.clearCookie(ACCESS_COOKIE, { ...this.base(), path: ACCESS_PATH });
    res.clearCookie(REFRESH_COOKIE, { ...this.base(), path: REFRESH_PATH });
  }

  setOAuthTx(res: Response, tx: OAuthTx) {
    res.cookie(OAUTH_TX_COOKIE, tx, { ...this.base(), path: OAUTH_TX_PATH, maxAge: OAUTH_TX_TTL_MS, signed: true });
  }

  clearOAuthTx(res: Response) {
    res.clearCookie(OAUTH_TX_COOKIE, { ...this.base(), path: OAUTH_TX_PATH, signed: true });
  }

  // Read per call, like the previous process.env lookup, so tests can switch NODE_ENV
  private base(): CookieOptions {
    return { httpOnly: true, sameSite: 'lax', secure: this.config.get<string>('NODE_ENV') === 'production' };
  }
}
