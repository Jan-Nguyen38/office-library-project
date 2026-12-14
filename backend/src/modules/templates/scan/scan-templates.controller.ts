import {
  ArgumentsHost,
  BadRequestException,
  Body,
  Catch,
  Controller,
  Delete,
  ExceptionFilter,
  Get,
  Param,
  PayloadTooLargeException,
  Post,
  Res,
  UploadedFile as UploadedFileParam,
  UploadedFiles,
  UseFilters,
  UseInterceptors,
} from '@nestjs/common';
import { FileFieldsInterceptor, FileInterceptor } from '@nestjs/platform-express';
import { IsNotEmpty, IsString } from 'class-validator';
import type { Response } from 'express';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { Roles } from '../../auth/decorators/roles.decorator';
import type { AuthUser } from '../../users/schemas/user.schema';
import { UploadTemplateDto } from '../dto/upload-template.dto';
import type { UploadedFile } from '../templates.service';
import { MAX_SCAN_BYTES, ScanDraftsService } from './scan-drafts.service';

export class CommitScanDto extends UploadTemplateDto {
  @IsString()
  @IsNotEmpty({ message: 'Nội dung bản nháp là bắt buộc' })
  html: string;
}

const THUMBNAIL_MAX_BYTES = 10 * 1024 * 1024;

// multer rejects oversized files with an English "File too large" before our code runs (spec FR-03)
@Catch(PayloadTooLargeException)
export class FileTooLargeFilter implements ExceptionFilter {
  catch(_e: PayloadTooLargeException, host: ArgumentsHost) {
    host.switchToHttp().getResponse<Response>().status(413).json({
      statusCode: 413,
      message: `File quá lớn: bản scan tối đa ${MAX_SCAN_BYTES / 1024 / 1024} MB, ảnh thumbnail tối đa ${THUMBNAIL_MAX_BYTES / 1024 / 1024} MB`,
      error: 'Payload Too Large',
    });
  }
}

// Template creation from a scanned PDF/image (spec: .scratch/scan-template-upload/spec.md).
// Registered before TemplatesController so /templates/scan/... never reaches /templates/:id.
@Roles('admin')
@UseFilters(FileTooLargeFilter)
@Controller('templates/scan')
export class ScanTemplatesController {
  constructor(private readonly drafts: ScanDraftsService) {}

  // The frontend shows the "Từ bản scan" tab only when an OCR engine is configured
  @Get('enabled')
  enabled() {
    return { enabled: this.drafts.enabled };
  }

  // Rate and concurrency limits are applied by the service, after the file is known to be valid
  @Post()
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_SCAN_BYTES, files: 1 } }))
  create(@UploadedFileParam() file: UploadedFile | undefined, @CurrentUser() user: AuthUser) {
    if (!file) throw new BadRequestException('Chưa chọn file scan');
    return this.drafts.create(file, user._id);
  }

  @Get(':draftId')
  get(@Param('draftId') id: string, @CurrentUser() user: AuthUser) {
    return this.drafts.get(id, user._id);
  }

  // The original scan, for side-by-side review. Bypasses the JSON envelope.
  @Get(':draftId/source')
  async source(@Param('draftId') id: string, @CurrentUser() user: AuthUser, @Res() res: Response) {
    const { buffer, mimeType, fileName } = await this.drafts.source(id, user._id);
    // helmet's CSP (object-src 'none') would stop the browser's PDF viewer. This is the only CSP on this
    // response: Next.js does not add its headers() to /api responses proxied to the backend (checked on 14.2.5).
    // Safe enough here: admin-only, the admin's own upload, type sniffed on upload, served with nosniff.
    res.removeHeader('Content-Security-Policy');
    res.attachment(fileName);
    res.set({
      'Content-Type': mimeType,
      'Content-Length': String(buffer.length),
      'Content-Disposition': res.get('Content-Disposition')?.replace(/^attachment/, 'inline') ?? 'inline',
    });
    return res.send(buffer);
  }

  @Post(':draftId/commit')
  @UseInterceptors(
    FileFieldsInterceptor([{ name: 'thumbnail', maxCount: 1 }], {
      // html travels as a text field; long forms can exceed multer's 1 MB default
      // The image type is checked on the bytes when the file is saved (TemplatesService)
      limits: { fileSize: THUMBNAIL_MAX_BYTES, fieldSize: 4 * 1024 * 1024 },
    }),
  )
  commit(
    @Param('draftId') id: string,
    @Body() dto: CommitScanDto,
    @UploadedFiles() files: { thumbnail?: UploadedFile[] } | undefined,
    @CurrentUser() user: AuthUser,
  ) {
    const { html, ...meta } = dto;
    return this.drafts.commit(id, user._id, meta, html, files?.thumbnail?.[0]);
  }

  @Delete(':draftId')
  remove(@Param('draftId') id: string, @CurrentUser() user: AuthUser) {
    return this.drafts.remove(id, user._id);
  }
}
