import type { Types } from 'mongoose';
import type { Role, User, UserStatus } from './schemas/user.schema';

export const ADMIN_ROLE: Role = 'admin';
export const DEFAULT_ROLE: Role = 'user';
export const ACTIVE_STATUS: UserStatus = 'active';
export const DISABLED_STATUS: UserStatus = 'disabled';

// Fields the admin API returns; provider identity stays internal
export const PUBLIC_USER_FIELDS = ['_id', 'email', 'name', 'avatarUrl', 'role', 'status', 'lastLoginAt', 'createdAt'] as const;
export const PUBLIC_USER_PROJECTION = PUBLIC_USER_FIELDS.join(' ');

export type PublicUser = Pick<User, 'email' | 'name' | 'avatarUrl' | 'role' | 'status' | 'lastLoginAt'> & {
  _id: Types.ObjectId;
  createdAt: Date;
};

// Serialises every change that can take admin rights away (see UsersService.update)
export const ADMIN_CHANGE_LOCK = 'users:admin-membership';
export const ADMIN_CHANGE_LOCK_TTL_MS = 10_000;
export const ADMIN_CHANGE_LOCK_WAIT_MS = 5_000;

// Lifetime of a refresh token (one session can stay signed in this long without activity).
// Lives here, not in auth, so users never imports from auth: auth -> users is the only direction.
export const REFRESH_TTL_MS = 7 * 24 * 60 * 60 * 1000;
