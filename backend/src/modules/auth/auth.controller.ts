import { Controller, Get, HttpCode, HttpException, HttpStatus, Logger, Post, Query, Req, Res, UnauthorizedException, UseGuards } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';
import { AuthService } from './auth.service';
import { AuthCookiesService } from './auth-cookies.service';
import { ACCESS_TTL_SEC, CallbackError, OAUTH_TX_COOKIE, REFRESH_COOKIE } from './auth.constants';
import type { CallbackQuery } from './utils/oauth-tx';
import type { ClientMeta } from '../users/refresh-tokens.service';
import { Public } from '../../common/decorators/public.decorator';
import { CurrentUser } from './decorators/current-user.decorator';
import type { AuthUser } from '../users/schemas/user.schema';
import { LoginRateLimitGuard, RefreshRateLimitGuard } from './guards/rate-limit.guard';

const clientMeta = (req: Request): ClientMeta => ({ userAgent: req.get('user-agent') ?? '', ip: req.ip ?? '' });

const cookieString = (value: unknown): string | undefined => (typeof value === 'string' && value ? value : undefined);

@Controller('auth')
export class AuthController {
  private readonly logger = new Logger(AuthController.name);
  private readonly frontendUrl: string;

  constructor(
    config: ConfigService,
    private readonly authService: AuthService,
    private readonly cookies: AuthCookiesService,
  ) {
    this.frontendUrl = new URL(config.getOrThrow<string>('FRONTEND_URL')).origin;
  }

  @Public()
  @UseGuards(LoginRateLimitGuard)
  @Get('google')
  googleLogin(@Query('next') next: unknown, @Res() res: Response) {
    const { url, tx } = this.authService.startLogin(next);
    this.cookies.setOAuthTx(res, tx);
    res.redirect(302, url);
  }

  // Always ends in a redirect: to the requested page, or to /login?error=<code>
  @Public()
  @UseGuards(LoginRateLimitGuard)
  @Get('google/callback')
  async callback(@Query() query: CallbackQuery, @Req() req: Request, @Res() res: Response) {
    const tx: unknown = req.signedCookies?.[OAUTH_TX_COOKIE];
    this.cookies.clearOAuthTx(res); // single use, whatever happens next
    const fail = (error: CallbackError) => res.redirect(302, `${this.frontendUrl}/login?error=${error}`);
    try {
      const result = await this.authService.handleGoogleCallback(tx, query, clientMeta(req));
      if ('error' in result) return fail(result.error);
      this.cookies.setSession(res, result.session.accessToken, result.session.refreshToken);
      res.redirect(302, `${this.frontendUrl}${result.next}`);
    } catch (e) {
      // Google errors were handled (and not logged) before this point
      this.logger.error(`Sign-in failed: ${e instanceof Error ? e.message : 'unknown error'}`);
      fail('server');
    }
  }

  @Public()
  @UseGuards(RefreshRateLimitGuard)
  @Post('refresh')
  @HttpCode(200)
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const token = cookieString(req.cookies?.[REFRESH_COOKIE]);
    try {
      if (!token) throw new UnauthorizedException('Not signed in');
      const pair = await this.authService.refresh(token, clientMeta(req));
      this.cookies.setSession(res, pair.accessToken, pair.refreshToken);
      return { expiresIn: ACCESS_TTL_SEC };
    } catch (e) {
      // A rate-limited refresh leaves the session intact; any other failure ends it in the browser too
      if (!(e instanceof HttpException && e.getStatus() === HttpStatus.TOO_MANY_REQUESTS)) this.cookies.clearSession(res);
      throw e;
    }
  }

  // Public and idempotent: works with an expired access token or no cookies at all
  @Public()
  @Post('logout')
  @HttpCode(204)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    try {
      await this.authService.logout(cookieString(req.cookies?.[REFRESH_COOKIE]));
    } finally {
      this.cookies.clearSession(res);
    }
  }

  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    const { _id, email, name, avatarUrl, role } = user;
    return { _id, email, name, avatarUrl, role };
  }
}
