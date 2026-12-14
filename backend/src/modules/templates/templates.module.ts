import { Logger, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TemplatesService } from './templates.service';
import { TemplatesController } from './templates.controller';
import { Template, TemplateSchema } from './schemas/template.schema';
import { MongooseModule } from '@nestjs/mongoose';
import { ScanTemplatesController } from './scan/scan-templates.controller';
import { ScanDraftsService } from './scan/scan-drafts.service';
import { AzureLayoutOcrEngine } from './scan/azure-layout.engine';
import { OCR_ENGINE, OcrEngine } from './scan/ocr.types';

// OCR_ENGINE=azure with AZURE_DI_ENDPOINT and AZURE_DI_KEY set turns on "upload from scan".
// Anything else leaves the provider null: the feature is hidden and the server still boots (NFR-04).
function ocrEngineFactory(config: ConfigService): OcrEngine | null {
  const engine = config.get<string>('OCR_ENGINE')?.trim().toLowerCase();
  if (!engine) return null;
  if (engine === 'azure') {
    const endpoint = config.get<string>('AZURE_DI_ENDPOINT');
    const key = config.get<string>('AZURE_DI_KEY');
    if (endpoint && key) {
      const pagesPerRequest = Number(config.get('AZURE_DI_PAGES_PER_REQUEST')) || 2;
      return new AzureLayoutOcrEngine({ endpoint, key, pagesPerRequest });
    }
  }
  new Logger('TemplatesModule').warn(`OCR_ENGINE=${engine} is not fully configured; upload from scan is disabled`);
  return null;
}

@Module({
  imports: [ MongooseModule.forFeature([{ name: Template.name, schema: TemplateSchema }])],
  // Scan routes first: /templates/scan/:id must not be matched by /templates/:id/...
  controllers: [ScanTemplatesController, TemplatesController],
  providers: [
    TemplatesService,
    ScanDraftsService,
    { provide: OCR_ENGINE, inject: [ConfigService], useFactory: ocrEngineFactory },
  ],
  exports: [TemplatesService]
})
export class TemplatesModule {}
