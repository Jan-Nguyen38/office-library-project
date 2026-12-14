import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { isDuplicateKeyError } from '../../../common/utils/mongo';
import { Lock } from '../schemas/lock.schema';

@Injectable()
export class LockRepository {
  constructor(@InjectModel(Lock.name) private readonly model: Model<Lock>) {}

  // Atomic: takes the row if it is free or its lease ran out. When someone else holds it, the
  // filter misses, the upsert tries to insert the same _id and the unique _id index refuses it.
  async tryAcquire(key: string, holder: string, ttlMs: number): Promise<boolean> {
    const now = new Date();
    try {
      await this.model
        .updateOne(
          { _id: key, expiresAt: { $lte: now } },
          { $set: { holder, expiresAt: new Date(now.getTime() + ttlMs) } },
          { upsert: true },
        )
        .exec();
      return true;
    } catch (e) {
      if (isDuplicateKeyError(e)) return false;
      throw e;
    }
  }

  async release(key: string, holder: string): Promise<void> {
    await this.model.deleteOne({ _id: key, holder }).exec();
  }
}
