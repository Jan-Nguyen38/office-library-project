import { isValidObjectId, Model, QueryFilter, Types } from 'mongoose';

// What `.lean()` yields for a schema class: the plain fields plus the ObjectId _id
export type LeanDocument<T> = T & { _id: Types.ObjectId };

// Shared read helpers; each domain repository adds its own intention-revealing queries
export abstract class BaseRepository<T> {
  protected constructor(protected readonly model: Model<T>) {}

  // A malformed id matches nothing, like an unknown one, instead of throwing a CastError
  findByIdLean(id: string | Types.ObjectId): Promise<LeanDocument<T> | null> {
    if (!isValidObjectId(id)) return Promise.resolve(null);
    return this.model.findById(id).lean<LeanDocument<T>>().exec();
  }

  count(filter: QueryFilter<T>): Promise<number> {
    return this.model.countDocuments(filter).exec();
  }
}
