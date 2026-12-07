import type { AuthUser } from '../modules/users/schemas/user.schema';

// What JwtStrategy.validate() returns becomes req.user (typed by @types/passport as Express.User)
declare global {
  namespace Express {
    // oxlint-disable-next-line no-empty-interface
    interface User extends AuthUser {}
  }
}

export {};
