import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { join } from 'path';
import { AppModule } from './app.module';
import { ObserveInstrument } from './observe';
import { configureApp } from './core/configure-app';
import { applyDnsServers } from './config/dns';

async function bootstrap() {
  // Before the app is created: the MongoDB connection (mongodb+srv:// SRV lookup) starts during create()
  applyDnsServers(process.env.DNS_SERVERS);
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    instrument: ObserveInstrument,
  });
  // Static files (template files, thumbnails) are served before guards run
  app.useStaticAssets(join(__dirname, '..', 'public'));
  configureApp(app);
  // No CORS: the browser reaches this API only through the Next.js /api proxy (same origin)
  await app.listen(process.env.PORT ?? 3000);
}
void bootstrap();
