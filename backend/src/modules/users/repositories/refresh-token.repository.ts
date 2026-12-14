import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { LeanDocument } from '../../../common/repositories/base.repository';
import { toObjectId } from '../../../common/utils/mongo';
import { RefreshToken } from '../schemas/refresh-token.schema';

export type LeanRefreshToken = LeanDocument<RefreshToken>;
export type NewRefreshToken = Pick<RefreshToken, 'familyId' | 'tokenHash' | 'expiresAt' | 'userAgent' | 'ip'> & {
  userId: string | Types.ObjectId;
};

@Injectable()
export class RefreshTokenRepository {
  constructor(@InjectModel(RefreshToken.name) private readonly model: Model<RefreshToken>) {}

  async create(data: NewRefreshToken): Promise<void> {
    await this.model.create({ ...data, userId: toObjectId(data.userId) });
  }

  findByHash(tokenHash: string): Promise<LeanRefreshToken | null> {
    return this.model.findOne({ tokenHash }).lean<LeanRefreshToken>().exec();
  }

  async findFamilyIdByHash(tokenHash: string): Promise<string | null> {
    const found = await this.model.findOne({ tokenHash }).select('familyId').lean<Pick<RefreshToken, 'familyId'>>().exec();
    return found?.familyId ?? null;
  }

  // Marks a live token replaced; of two concurrent claims (even across processes) only one gets the row
  claim(id: Types.ObjectId, at: Date): Promise<LeanRefreshToken | null> {
    return this.model
      .findOneAndUpdate({ _id: id, replacedAt: null, revokedAt: null }, { $set: { replacedAt: at } })
      .lean<LeanRefreshToken>()
      .exec();
  }

  // Families of the user beyond the newest `keep`, ranked by their newest live token (last use)
  async findSurplusFamilies(userId: string | Types.ObjectId, keep: number): Promise<string[]> {
    const surplus = await this.model.aggregate<{ _id: string }>([
      { $match: { userId: toObjectId(userId), replacedAt: null, revokedAt: null, expiresAt: { $gt: new Date() } } },
      { $group: { _id: '$familyId', lastUsed: { $max: '$createdAt' } } },
      { $sort: { lastUsed: -1 } },
      { $skip: keep },
    ]);
    return surplus.map((f) => f._id);
  }

  async deleteFamilies(familyIds: string[]): Promise<void> {
    await this.model.deleteMany({ familyId: { $in: familyIds } }).exec();
  }

  async deleteByUser(userId: string | Types.ObjectId): Promise<void> {
    await this.model.deleteMany({ userId: toObjectId(userId) }).exec();
  }

  // Rows revoked by older versions (which marked instead of deleting)
  async deleteLegacyRevoked(): Promise<number> {
    const { deletedCount } = await this.model.deleteMany({ revokedAt: { $ne: null } }).exec();
    return deletedCount;
  }
}
