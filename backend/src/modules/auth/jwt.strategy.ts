import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { Strategy } from 'passport-jwt';
import type { Request } from 'express';
import { ACCESS_COOKIE } from './cookies';
import { UsersService } from '../users/users.service';

const fromCookie = (req: Request): string | null => {
  const token: unknown = req?.cookies?.[ACCESS_COOKIE];
  return typeof token === 'string' && token ? token : null;
};

// The access token carries only sub. Role and status come from MongoDB (cached up to 30 s),
// so a disabled or demoted user loses access without waiting for the token to expire.
@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    config: ConfigService,
    private readonly users: UsersService,
  ) {
    super({
      jwtFromRequest: fromCookie,
      secretOrKey: config.getOrThrow<string>('JWT_SECRET'),
      algorithms: ['HS256'],
      ignoreExpiration: false,
    });
  }

  async validate(payload: { sub?: unknown }) {
    if (typeof payload?.sub !== 'string') throw new UnauthorizedException();
    const user = await this.users.findActiveForAuth(payload.sub);
    if (!user) throw new UnauthorizedException();
    return user;
  }
}
