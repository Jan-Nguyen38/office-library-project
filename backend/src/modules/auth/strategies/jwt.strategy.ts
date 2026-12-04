import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { Strategy } from 'passport-jwt';
import type { Request } from 'express';
import { ACCESS_COOKIE, JWT_ALGORITHM } from '../auth.constants';
import { UsersService } from '../../users/users.service';
import type { AuthUser } from '../../users/schemas/user.schema';

const fromCookie = (req: Request): string | null => {
  const token: unknown = req?.cookies?.[ACCESS_COOKIE];
  return typeof token === 'string' && token ? token : null;
};

// The access token carries only sub. Role and status come from MongoDB (cached up to 30 s),
// so a disabled or demoted user loses access without waiting for the token to expire.
// Secret and algorithm match the JwtModule registration in auth.module.ts (same env key, same constant).
@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    config: ConfigService,
    private readonly users: UsersService,
  ) {
    super({
      jwtFromRequest: fromCookie,
      secretOrKey: config.getOrThrow<string>('JWT_SECRET'),
      algorithms: [JWT_ALGORITHM],
      ignoreExpiration: false,
    });
  }

  async validate(payload: { sub?: unknown }): Promise<AuthUser> {
    if (typeof payload?.sub !== 'string') throw new UnauthorizedException();
    const user = await this.users.findActiveForAuth(payload.sub);
    if (!user) throw new UnauthorizedException();
    return user;
  }
}
