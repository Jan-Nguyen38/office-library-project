import { Test, TestingModule } from '@nestjs/testing';
import { MongooseModule, getModelToken } from '@nestjs/mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Model } from 'mongoose';
import { UsersModule } from '../../src/modules/users/users.module';
import { User } from '../../src/modules/users/schemas/user.schema';
import { RefreshToken } from '../../src/modules/users/schemas/refresh-token.schema';

// Real MongoDB (in memory) behind UsersModule, so the specs pin behaviour, not implementation
export async function createUsersTestingModule(): Promise<{
  moduleRef: TestingModule;
  userModel: Model<User>;
  tokenModel: Model<RefreshToken>;
  close: () => Promise<void>;
}> {
  const mongo = await MongoMemoryServer.create();
  const moduleRef = await Test.createTestingModule({
    imports: [MongooseModule.forRoot(mongo.getUri('users-spec')), UsersModule],
  }).compile();
  const userModel = moduleRef.get<Model<User>>(getModelToken(User.name));
  const tokenModel = moduleRef.get<Model<RefreshToken>>(getModelToken(RefreshToken.name));
  await userModel.syncIndexes();
  await tokenModel.syncIndexes();
  const close = async () => {
    await moduleRef.close();
    await mongo.stop();
  };
  return { moduleRef, userModel, tokenModel, close };
}

let seq = 0;
export const userData = (overrides: Partial<User> = {}): User => {
  seq += 1;
  return {
    provider: 'google',
    providerId: `sub-${seq}`,
    email: `user${seq}@acme.test`,
    name: `User ${seq}`,
    avatarUrl: '',
    role: 'user',
    status: 'active',
    ...overrides,
  };
};
