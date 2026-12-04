import { CanActivate, ExecutionContext, HttpException, HttpStatus, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { hashToken } from '../../users/refresh-tokens.service';
import { REFRESH_COOKIE } from '../cookies';
import { FixedWindow } from '../../../core/fixed-window';

const tooMany = () => new HttpException('Too many requests, please try again later', HttpStatus.TOO_MANY_REQUESTS);

// /auth/google and its callback: 20 requests per minute per IP and route
@Injectable()
export class LoginRateLimitGuard implements CanActivate {
  private readonly window = new FixedWindow(20);

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    if (!this.window.allow(`${req.path}|${req.ip ?? ''}`)) throw tooMany();
    return true;
  }
}

// /auth/refresh: per token, not per IP, because a whole office shares one NAT address. This only stops
// hammering with one token; RefreshTokensService also limits each session (family) across rotations.
@Injectable()
export class RefreshRateLimitGuard implements CanActivate {
  private readonly window = new FixedWindow(30);

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    const token: unknown = req.cookies?.[REFRESH_COOKIE];
    const key = typeof token === 'string' && token ? `rt:${hashToken(token)}` : `ip:${req.ip ?? ''}`;
    if (!this.window.allow(key)) throw tooMany();
    return true;
  }
}
