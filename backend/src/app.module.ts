import { Module } from '@nestjs/common';
import { createObserveModule } from '@nestjs/observe';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { MongooseModule } from '@nestjs/mongoose';
import { TemplatesModule } from './modules/templates/templates.module';
import { DocumentsModule } from './modules/documents/documents.module';
export const { ObserveModule, ObserveInstrument } = createObserveModule();
import dns from "node:dns/promises";
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core/constants.js';
import { TransformInterceptor } from './core/transform.interceptor';
import { validateEnv } from './config/env.validation';
import { UsersModule } from './modules/users/users.module';
import { AuthModule } from './modules/auth/auth.module';
import { OriginGuard } from './core/origin.guard';
import { JwtAuthGuard } from './modules/auth/guards/jwt-auth.guard';
import { RolesGuard } from './modules/auth/guards/roles.guard';
dns.setServers(["1.1.1.1"]);
@Module({
  imports: [
   // validate: the app refuses to boot when a required variable is missing
   ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }),
   MongooseModule.forRootAsync({
      imports: [ConfigModule],
      useFactory: async (configService: ConfigService) => ({
        uri: configService.get<string>('MONGODB_URI'),
      }),
      inject: [ConfigService],
    }),
   UsersModule,
   AuthModule,
   TemplatesModule,
   DocumentsModule
  ],
  controllers: [AppController],
  providers: [
    AppService,
    { provide: APP_INTERCEPTOR, useClass: TransformInterceptor},
    // Run in this order: CSRF origin check, then authentication, then roles
    { provide: APP_GUARD, useClass: OriginGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
  ],
})
export class AppModule {}
