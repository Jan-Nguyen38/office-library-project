import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export const ROLES = ['user', 'admin'] as const;
export type Role = (typeof ROLES)[number];
export const USER_STATUSES = ['active', 'disabled'] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

export type UserDocument = HydratedDocument<User>;

@Schema({ timestamps: true })
export class User {
  @Prop({ required: true }) provider: string;
  // Google "sub": the stable identity. Email can change, sub cannot.
  @Prop({ required: true }) providerId: string;
  @Prop({ required: true, unique: true, lowercase: true, trim: true }) email: string;
  @Prop({ type: String, default: '' }) name: string;
  @Prop({ type: String, default: '' }) avatarUrl: string;
  @Prop({ type: String, enum: ROLES, default: 'user' }) role: Role;
  @Prop({ type: String, enum: USER_STATUSES, default: 'active' }) status: UserStatus;
  @Prop() lastLoginAt?: Date;
}

export const UserSchema = SchemaFactory.createForClass(User);
UserSchema.index({ provider: 1, providerId: 1 }, { unique: true });
UserSchema.index({ role: 1, status: 1 });

// What the guards attach to req.user
export interface AuthUser {
  _id: string;
  email: string;
  name: string;
  avatarUrl: string;
  role: Role;
  status: UserStatus;
}
