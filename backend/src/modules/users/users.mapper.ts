import type { Types } from 'mongoose';
import type { AuthUser, User } from './schemas/user.schema';

type UserWithId = Pick<User, 'email' | 'name' | 'avatarUrl' | 'role' | 'status'> & { _id: Types.ObjectId | string };

export const toAuthUser = (u: UserWithId): AuthUser => ({
  _id: String(u._id),
  email: u.email,
  name: u.name,
  avatarUrl: u.avatarUrl,
  role: u.role,
  status: u.status,
});
