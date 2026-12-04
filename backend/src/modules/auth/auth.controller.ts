import { Controller, Get, HttpCode, HttpException, HttpStatus, Post, Query, Req, Res, UnauthorizedException, UseGuards } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { timingSafeEqual } from 'crypto';
import type { Request, Response } from 'express';
import { AuthService } from './auth.service';
import { GoogleOAuthService, GoogleIdentity } from './google-oauth.service';
import {
  ACCESS_TTL_SEC,
  OAUTH_TX_COOKIE,
  OAuthTx,
  REFRESH_COOKIE,
  clearOAuthTxCookie,
  clearSessionCookies,
  setOAuthTxCookie,
  setSessionCookies,
} from './cookies';
import { safeNext } from './safe-next';
import { CurrentUser, Public } from '../../decorator/customize';
import type { AuthUser } from '../users/schemas/user.schema';
import { LoginRateLimitGuard, RefreshRateLimitGuard } from './guards/rate-limit.guard';

const sameString = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

const isTx = (v: unknown): v is OAuthTx =>
  !!v && typeof v === 'object' &&
  typeof (v as OAuthTx).state === 'string' &&
  typeof (v as OAuthTx).verifier === 'string' &&
  typeof (v as OAuthTx).next === 'string';

const clientMeta = (req: Request) => ({ userAgent: req.get('user-agent') ?? '', ip: req.ip ?? '' });

@Controller('auth')
export class AuthController {
  private readonly frontendUrl: string;

  constructor(
    config: ConfigService,
    private readonly authService: AuthService,
    private readonly google: GoogleOAuthService,
  ) {
    this.frontendUrl = new URL(config.getOrThrow<string>('FRONTEND_URL')).origin;
  }

  @Public()
  @UseGuards(LoginRateLimitGuard)
  @Get('google')
  googleLogin(@Query('next') next: unknown, @Res() res: Response) {
    const { url, tx } = this.authService.startLogin(safeNext(next));
    setOAuthTxCookie(res, tx);
    res.redirect(302, url);
  }

  @Public()
  @UseGuards(LoginRateLimitGuard)
  @Get('google/callback')
  async callback(@Query() query: Record<string, unknown>, @Req() req: Request, @Res() res: Response) {
    const tx: unknown = req.signedCookies?.[OAUTH_TX_COOKIE];
    clearOAuthTxCookie(res); // single use, whatever happens next
    const fail = (error: string) => res.redirect(302, `${this.frontendUrl}/login?error=${error}`);

    // A tampered signed cookie comes back as false, a missing one as undefined
    if (!isTx(tx) || typeof query.state !== 'string' || !sameString(tx.state, query.state)) return fail('state');
    if (query.error || typeof query.code !== 'string' || !query.code) return fail('google');

    let identity: GoogleIdentity;
    try {
      identity = await this.google.exchangeAndVerify(query.code, tx.verifier);
    } catch {
      return fail('google'); // never log the error: it can carry the code
    }

    const result = await this.authService.completeLogin(identity, clientMeta(req));
    if ('error' in result) return fail(result.error);
    setSessionCookies(res, result.accessToken, result.refreshToken);
    res.redirect(302, `${this.frontendUrl}${safeNext(tx.next)}`);
  }

  @Public()
  @UseGuards(RefreshRateLimitGuard)
  @Post('refresh')
  @HttpCode(200)
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const token: unknown = req.cookies?.[REFRESH_COOKIE];
    try {
      if (typeof token !== 'string' || !token) throw new UnauthorizedException('Not signed in');
      const pair = await this.authService.refresh(token, clientMeta(req));
      setSessionCookies(res, pair.accessToken, pair.refreshToken);
      return { expiresIn: ACCESS_TTL_SEC };
    } catch (e) {
      // A rate-limited refresh leaves the session intact; any other failure ends it in the browser too
      if (!(e instanceof HttpException && e.getStatus() === HttpStatus.TOO_MANY_REQUESTS)) clearSessionCookies(res);
      throw e;
    }
  }

  // Public and idempotent: works with an expired access token or no cookies at all
  @Public()
  @Post('logout')
  @HttpCode(204)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const token: unknown = req.cookies?.[REFRESH_COOKIE];
    try {
      if (typeof token === 'string' && token) await this.authService.logout(token);
    } finally {
      clearSessionCookies(res);
    }
  }

  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    const { _id, email, name, avatarUrl, role } = user;
    return { _id, email, name, avatarUrl, role };
  }
}
