import { NestFactory } from '@nestjs/core';
import { AppModule, ObserveInstrument } from './app.module';
import { NestExpressApplication } from '@nestjs/platform-express';
import { join } from 'path';
import { configureApp } from './core/configure-app';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    instrument: ObserveInstrument,
  });
  // Static files (template files, thumbnails) are served before guards run
  app.useStaticAssets(join(__dirname, '..', 'public'));
  //app.setGlobalPrefix('api/v1', { exclude: [''] });
  configureApp(app);
  // No CORS: the browser reaches this API only through the Next.js /api proxy (same origin)
  await app.listen(process.env.PORT ?? 3000);
}
void bootstrap();
