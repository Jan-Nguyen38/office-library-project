import { CanActivate, ExecutionContext, HttpException, HttpStatus, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { hashToken } from '../../users/refresh-tokens.service';
import { FixedWindow } from '../../../common/rate-limit/fixed-window';
import {
  LOGIN_LIMIT_PER_MIN,
  REFRESH_COOKIE,
  REFRESH_LIMIT_PER_IP_PER_MIN,
  REFRESH_LIMIT_PER_TOKEN_PER_MIN,
  TOO_MANY_REQUESTS_MESSAGE,
} from '../auth.constants';

const tooMany = () => new HttpException(TOO_MANY_REQUESTS_MESSAGE, HttpStatus.TOO_MANY_REQUESTS);

// /auth/google and its callback, per IP and route. A whole office behind one NAT address shares
// this budget (see CLAUDE.md: accepted trade-off, sign-in is rare).
@Injectable()
export class LoginRateLimitGuard implements CanActivate {
  private readonly window = new FixedWindow(LOGIN_LIMIT_PER_MIN);

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    if (!this.window.allow(`${req.path}|${req.ip ?? ''}`)) throw tooMany();
    return true;
  }
}

// /auth/refresh, two layers:
// - per token (or per IP without one): stops hammering with one token without punishing a shared NAT;
// - per IP whatever the token: a generous ceiling so a flood of random tokens cannot grow memory
//   or hit the database without bound.
// RefreshTokensService also limits each session (family) across rotations.
@Injectable()
export class RefreshRateLimitGuard implements CanActivate {
  private readonly perToken = new FixedWindow(REFRESH_LIMIT_PER_TOKEN_PER_MIN);
  private readonly perIp = new FixedWindow(REFRESH_LIMIT_PER_IP_PER_MIN);

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    const ip = req.ip ?? '';
    if (!this.perIp.allow(ip)) throw tooMany();
    const token: unknown = req.cookies?.[REFRESH_COOKIE];
    const key = typeof token === 'string' && token ? `rt:${hashToken(token)}` : `ip:${ip}`;
    if (!this.perToken.allow(key)) throw tooMany();
    return true;
  }
}
