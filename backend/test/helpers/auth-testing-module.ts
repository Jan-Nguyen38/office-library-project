import { Test, TestingModule } from '@nestjs/testing';
import { ConfigModule } from '@nestjs/config';
import { MongooseModule, getModelToken } from '@nestjs/mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Model } from 'mongoose';
import { AuthModule } from '../../src/modules/auth/auth.module';
import { GoogleOAuthService } from '../../src/modules/auth/google-oauth.service';
import { User } from '../../src/modules/users/schemas/user.schema';
import { RefreshToken } from '../../src/modules/users/schemas/refresh-token.schema';
import { FakeGoogle } from './test-app';

export const AUTH_TEST_ENV = {
  GOOGLE_CLIENT_ID: 'test-client-id',
  GOOGLE_CLIENT_SECRET: 'test-client-secret',
  GOOGLE_CALLBACK_URL: 'http://localhost:3000/api/auth/google/callback',
  JWT_SECRET: 'unit-jwt-secret-0123456789abcdef0123456789',
  FRONTEND_URL: 'http://localhost:3000',
  ALLOWED_EMAIL_DOMAINS: 'acme.test,gmail.com',
  ADMIN_EMAILS: 'boss@acme.test',
};

// AuthModule on a real (in-memory) MongoDB with Google replaced by a fake
export async function createAuthTestingModule(): Promise<{
  moduleRef: TestingModule;
  google: FakeGoogle;
  userModel: Model<User>;
  tokenModel: Model<RefreshToken>;
  close: () => Promise<void>;
}> {
  const mongo = await MongoMemoryServer.create();
  const google = new FakeGoogle();
  const moduleRef = await Test.createTestingModule({
    imports: [
      ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true, load: [() => AUTH_TEST_ENV] }),
      MongooseModule.forRoot(mongo.getUri('auth-spec')),
      AuthModule,
    ],
  })
    .overrideProvider(GoogleOAuthService)
    .useValue(google)
    .compile();
  const userModel = moduleRef.get<Model<User>>(getModelToken(User.name));
  const tokenModel = moduleRef.get<Model<RefreshToken>>(getModelToken(RefreshToken.name));
  await userModel.syncIndexes();
  await tokenModel.syncIndexes();
  const close = async () => {
    await moduleRef.close();
    await mongo.stop();
  };
  return { moduleRef, google, userModel, tokenModel, close };
}
