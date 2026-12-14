import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export type LockDocument = HydratedDocument<Lock>;

// A lease that serialises a critical section across processes (MongoDB here may be a standalone
// server, so multi-document transactions are not available). One row per held lock.
@Schema({ collection: 'locks', versionKey: false })
export class Lock {
  @Prop({ type: String, required: true }) _id: string;
  @Prop({ type: String, required: true }) holder: string;
  @Prop({ type: Date, required: true }) expiresAt: Date;
}

export const LockSchema = SchemaFactory.createForClass(Lock);
// A holder that crashed leaves its row behind; it stops counting at expiresAt and is purged later
LockSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 60 });
