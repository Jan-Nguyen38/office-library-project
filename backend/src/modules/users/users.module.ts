import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { User, UserSchema } from './schemas/user.schema';
import { RefreshToken, RefreshTokenSchema } from './schemas/refresh-token.schema';
import { Lock, LockSchema } from './schemas/lock.schema';
import { UsersService } from './users.service';
import { UsersController } from './users.controller';
import { RefreshTokensService } from './refresh-tokens.service';
import { UserCacheService } from './user-cache.service';
import { UserRepository } from './repositories/user.repository';
import { RefreshTokenRepository } from './repositories/refresh-token.repository';
import { LockRepository } from './repositories/lock.repository';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: User.name, schema: UserSchema },
      { name: RefreshToken.name, schema: RefreshTokenSchema },
      { name: Lock.name, schema: LockSchema },
    ]),
  ],
  controllers: [UsersController],
  providers: [
    UsersService,
    RefreshTokensService,
    UserCacheService,
    UserRepository,
    RefreshTokenRepository,
    LockRepository,
  ],
  exports: [UsersService, RefreshTokensService],
})
export class UsersModule {}
