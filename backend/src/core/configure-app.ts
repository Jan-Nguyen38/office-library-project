import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';

// Shared by main.ts and the e2e tests so both run the same middleware stack
export function configureApp(app: NestExpressApplication) {
  const config = app.get(ConfigService);
  // Only the Next.js proxy in front of us may set X-Forwarded-For (rate limits use req.ip)
  app.set('trust proxy', config.get<string>('TRUST_PROXY') ?? 'loopback');
  app.use(helmet());
  app.use(cookieParser(config.getOrThrow<string>('COOKIE_SECRET')));
  // Every API response is personal now: never let a browser or proxy cache it
  app.use((_req: unknown, res: { setHeader: (k: string, v: string) => void }, next: () => void) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  app.useBodyParser('json', { limit: '5mb' });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }));
  return app;
}
