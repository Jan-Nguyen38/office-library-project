import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, QueryFilter, Types } from 'mongoose';
import { BaseRepository, LeanDocument } from '../../../common/repositories/base.repository';
import { User } from '../schemas/user.schema';
import { ACTIVE_STATUS, ADMIN_ROLE, PUBLIC_USER_PROJECTION, PublicUser } from '../users.constants';

export type LeanUser = LeanDocument<User>;
export type NewUser = Pick<User, 'provider' | 'providerId' | 'email' | 'name' | 'avatarUrl' | 'role'>;
export type LoginProfile = Partial<Pick<User, 'email' | 'name' | 'avatarUrl' | 'role'>>;
export type RoleStatusChange = Partial<Pick<User, 'role' | 'status'>>;

@Injectable()
export class UserRepository extends BaseRepository<User> {
  constructor(@InjectModel(User.name) model: Model<User>) {
    super(model);
  }

  findByProvider(provider: string, providerId: string): Promise<LeanUser | null> {
    return this.model.findOne({ provider, providerId }).lean<LeanUser>().exec();
  }

  findByEmail(email: string): Promise<LeanUser | null> {
    return this.model.findOne({ email: email.toLowerCase() }).lean<LeanUser>().exec();
  }

  async create(data: NewUser): Promise<LeanUser> {
    const doc = await this.model.create({ ...data, status: ACTIVE_STATUS, lastLoginAt: new Date() });
    return doc.toObject<LeanUser>();
  }

  updateLoginProfile(id: string, data: LoginProfile): Promise<LeanUser | null> {
    return this.model
      .findByIdAndUpdate(id, { ...data, lastLoginAt: new Date() }, { returnDocument: 'after' })
      .lean<LeanUser>()
      .exec();
  }

  findAllPublic(): Promise<PublicUser[]> {
    return this.model.find().select(PUBLIC_USER_PROJECTION).sort({ createdAt: -1 }).lean<PublicUser[]>().exec();
  }

  updateRoleStatus(id: string, change: RoleStatusChange): Promise<PublicUser | null> {
    return this.model
      .findByIdAndUpdate(id, change, { returnDocument: 'after' })
      .select(PUBLIC_USER_PROJECTION)
      .lean<PublicUser>()
      .exec();
  }

  // excludeId: count the admins that would remain without this user
  countActiveAdmins(excludeId?: string): Promise<number> {
    const filter: QueryFilter<User> = { role: ADMIN_ROLE, status: ACTIVE_STATUS };
    if (excludeId) filter._id = { $ne: new Types.ObjectId(excludeId) };
    return this.count(filter);
  }
}
