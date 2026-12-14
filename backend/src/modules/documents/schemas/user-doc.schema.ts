import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import mongoose, { HydratedDocument } from 'mongoose';
import { Template } from '../../templates/schemas/template.schema';
import { User } from '../../users/schemas/user.schema';

export type UserDocDocument = HydratedDocument<UserDoc>;

@Schema({ timestamps: true })
export class UserDoc {
    @Prop({ required: true }) title: string;
    @Prop({ required: true, type: mongoose.Schema.Types.ObjectId, ref: Template.name })
    templateId: mongoose.Types.ObjectId;
    // Required for new documents. Older documents without it stay in the collection but match no query.
    @Prop({ required: true, index: true, type: mongoose.Schema.Types.ObjectId, ref: User.name })
    ownerId: mongoose.Types.ObjectId;
    @Prop({type: String, default: '' }) content: string;
    @Prop({ unique: true, sparse: true }) shareId?: string;
}

export const UserDocSchema = SchemaFactory.createForClass(UserDoc);
UserDocSchema.index({ ownerId: 1, updatedAt: -1 });
