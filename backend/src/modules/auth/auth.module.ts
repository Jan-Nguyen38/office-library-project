import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { UsersModule } from '../users/users.module';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { AuthCookiesService } from './auth-cookies.service';
import { GoogleOAuthService } from './google-oauth.service';
import { OAuthFlowService } from './oauth-flow.service';
import { JwtStrategy } from './strategies/jwt.strategy';
import { ACCESS_TTL_SEC, JWT_ALGORITHM } from './auth.constants';
import { LoginRateLimitGuard, RefreshRateLimitGuard } from './guards/rate-limit.guard';

@Module({
  imports: [
    UsersModule,
    PassportModule,
    // Same secret and algorithm as JwtStrategy, which verifies what this signs
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: config.getOrThrow<string>('JWT_SECRET'),
        signOptions: { algorithm: JWT_ALGORITHM, expiresIn: ACCESS_TTL_SEC },
        verifyOptions: { algorithms: [JWT_ALGORITHM] },
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [
    AuthService,
    AuthCookiesService,
    GoogleOAuthService,
    OAuthFlowService,
    JwtStrategy,
    LoginRateLimitGuard,
    RefreshRateLimitGuard,
  ],
})
export class AuthModule {}
