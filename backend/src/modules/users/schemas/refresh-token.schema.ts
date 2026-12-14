import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import mongoose, { HydratedDocument } from 'mongoose';
import { User } from './user.schema';

export type RefreshTokenDocument = HydratedDocument<RefreshToken>;

// One row per issued refresh token. The raw token is never stored, only its SHA-256.
@Schema({ timestamps: { createdAt: true, updatedAt: false } })
export class RefreshToken {
  @Prop({ required: true, type: mongoose.Schema.Types.ObjectId, ref: User.name })
  userId: mongoose.Types.ObjectId;
  @Prop({ required: true, unique: true }) tokenHash: string;
  // All tokens rotated from one login share a family; reuse revokes the whole family
  @Prop({ required: true }) familyId: string;
  @Prop({ required: true }) expiresAt: Date;
  // Legacy: ended sessions are now deleted, not marked. Old marked rows are removed at startup.
  @Prop({ type: Date, default: null }) revokedAt: Date | null;
  @Prop({ type: Date, default: null }) replacedAt: Date | null;
  @Prop({ type: String, default: '' }) userAgent: string;
  @Prop({ type: String, default: '' }) ip: string;
}

export const RefreshTokenSchema = SchemaFactory.createForClass(RefreshToken);
RefreshTokenSchema.index({ familyId: 1 });
RefreshTokenSchema.index({ userId: 1 });
// TTL: MongoDB deletes each token once it expires
RefreshTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
