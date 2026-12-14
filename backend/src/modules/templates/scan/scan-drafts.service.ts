import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'crypto';
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'fs/promises';
import { join } from 'path';
import { PDFDocument } from 'pdf-lib';
import { sanitizeContent } from '../../../common/utils/sanitize-html';
import { htmlToDocx } from '../../../common/utils/docx';
import { sniffFile, utf8FileName } from '../../../common/utils/file-type';
import { FixedWindow } from '../../../common/rate-limit/fixed-window';
import { TemplatesService, UploadedFile } from '../templates.service';
import { UploadTemplateDto } from '../dto/upload-template.dto';
import { buildDraft, ScanDraftContent } from './ocr-post-processor';
import { OCR_ENGINE, OcrEngine, OcrUserError } from './ocr.types';

export const MAX_SCAN_BYTES = 20 * 1024 * 1024;
export const MAX_SCAN_PAGES = 10;
const DRAFT_TTL_MS = 24 * 60 * 60 * 1000;
const OCR_TIMEOUT_MS = 120_000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
// Accepted scan types (spec FR-02), decided on the bytes, not on the name or the browser's MIME type
const SCAN_MIMES = new Set(['application/pdf', 'image/png', 'image/jpeg']);
// NFR-05: OCR runs per admin per minute. Counted only for valid files, so a wrong pick doesn't lock anyone out.
export const SCANS_PER_MINUTE = 10;
// Each running OCR holds the file, its base64 copy and the request body in memory (about 3.5x the file size)
export const MAX_CONCURRENT_SCANS = 3;

export type ScanDraftStatus = 'processing' | 'ready' | 'failed';
// While processing: file received and waiting for OCR, reading a batch of pages, waiting on the OCR rate limit,
// building the draft from the OCR result
export type ScanPhase = 'uploading' | 'ocr' | 'rate_limited' | 'building';

interface DraftMeta {
  id: string;
  ownerId: string;
  fileName: string;
  mimeType: string;
  ext: string;
  pageCount: number;
  processedPages: number;
  status: ScanDraftStatus;
  createdAt: string;
  error?: string;
  result?: Omit<ScanDraftContent, 'textLength'>;
  // Progress detail, all optional (drafts saved before they existed have none)
  phase?: ScanPhase;
  currentBatch?: { from: number; to: number };
  retryAfterSec?: number;
  // When the current phase (or batch) started, so the client can animate within it
  phaseStartedAt?: string;
}

// What the API returns: no owner id, no file paths
export type ScanDraftView = Omit<DraftMeta, 'ownerId' | 'ext' | 'id'> & { draftId: string };

// Scan drafts live on disk under storage/scan-drafts/<uuid>/ (never under public/): the original file and
// meta.json. OCR runs in the background; the client polls GET /templates/scan/:id for progress.
@Injectable()
export class ScanDraftsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ScanDraftsService.name);
  private readonly root = join(process.cwd(), 'storage', 'scan-drafts');
  private readonly running = new Map<string, AbortController>();
  // Drafts touched since startup. Reads come from here so a poll never sees meta.json half-written.
  private readonly cache = new Map<string, DraftMeta>();
  // Deleted while OCR may still be finishing: a late save must not put them back in the cache
  private readonly discarded = new Set<string>();
  // Pending meta.json writes per draft, chained so they run one at a time in call order: progress saves are
  // fired without waiting, and two overlapping writes of one file could leave invalid JSON on disk
  private readonly saveQueues = new Map<string, Promise<void>>();
  private sweeper?: NodeJS.Timeout;
  private readonly lowConfidence: number;
  private readonly perAdmin = new FixedWindow(SCANS_PER_MINUTE);

  constructor(
    @Inject(OCR_ENGINE) private readonly engine: OcrEngine | null,
    private readonly templates: TemplatesService,
    config: ConfigService,
  ) {
    const t = Number(config.get('OCR_LOW_CONFIDENCE'));
    this.lowConfidence = t > 0 && t <= 1 ? t : 0.7;
  }

  get enabled() {
    return this.engine !== null;
  }

  async onModuleInit() {
    await mkdir(this.root, { recursive: true });
    await this.sweep(true);
    this.sweeper = setInterval(() => void this.sweep(false), 60 * 60 * 1000);
    this.sweeper.unref();
  }

  onModuleDestroy() {
    clearInterval(this.sweeper);
    for (const c of this.running.values()) c.abort(new Error('shutdown'));
  }

  async create(file: UploadedFile, ownerId: string): Promise<ScanDraftView> {
    if (!this.engine) throw new ServiceUnavailableException('Chức năng tạo mẫu từ bản scan chưa được cấu hình');
    // Size is enforced by multer (MAX_SCAN_BYTES) before the file reaches this service
    const type = sniffFile(file.buffer);
    if (!type || !SCAN_MIMES.has(type.mime)) throw new BadRequestException('Chỉ chấp nhận file PDF, JPG hoặc PNG');
    const pageCount = type.mime === 'application/pdf' ? await this.pdfPageCount(file.buffer) : 1;
    if (pageCount > MAX_SCAN_PAGES) throw new BadRequestException(`PDF có ${pageCount} trang, tối đa ${MAX_SCAN_PAGES} trang`);
    if (this.running.size >= MAX_CONCURRENT_SCANS) {
      throw new ServiceUnavailableException('Hệ thống đang nhận dạng nhiều file khác. Vui lòng thử lại sau ít phút.');
    }
    if (!this.perAdmin.allow(ownerId)) {
      throw new HttpException('Quá nhiều lượt nhận dạng, vui lòng thử lại sau 1 phút', HttpStatus.TOO_MANY_REQUESTS);
    }

    const id = randomUUID();
    const cancel = new AbortController();
    this.running.set(id, cancel); // counted by MAX_CONCURRENT_SCANS from here, before any await

    const meta: DraftMeta = {
      id,
      ownerId,
      fileName: utf8FileName(file.originalname),
      mimeType: type.mime,
      ext: type.ext,
      pageCount,
      processedPages: 0,
      status: 'processing',
      createdAt: new Date().toISOString(),
      phase: 'uploading',
      phaseStartedAt: new Date().toISOString(),
    };
    try {
      await mkdir(this.dir(meta.id), { recursive: true });
      await writeFile(join(this.dir(meta.id), `source${type.ext}`), file.buffer);
      await this.save(meta);
    } catch (e) {
      this.running.delete(id);
      throw e;
    }
    void this.process(meta, file.buffer, cancel);
    return this.view(meta);
  }

  async get(id: string, ownerId: string) {
    return this.view(await this.load(id, ownerId));
  }

  async source(id: string, ownerId: string) {
    const meta = await this.load(id, ownerId);
    return { buffer: await readFile(join(this.dir(id), `source${meta.ext}`)), mimeType: meta.mimeType, fileName: meta.fileName };
  }

  async remove(id: string, ownerId: string) {
    await this.load(id, ownerId);
    this.running.get(id)?.abort(new Error('cancelled'));
    await this.discard(id);
    return { draftId: id };
  }

  // Turns the reviewed HTML into a .docx template, then deletes the draft (FR-10, FR-11, FR-13)
  async commit(id: string, ownerId: string, dto: UploadTemplateDto, html: string, thumbnail?: UploadedFile) {
    const meta = await this.load(id, ownerId);
    if (meta.status !== 'ready') throw new BadRequestException('Bản nháp chưa nhận dạng xong');
    const clean = sanitizeContent(html);
    if (!/[\p{L}\p{N}]/u.test(clean.replace(/<[^>]+>/g, ''))) throw new BadRequestException('Bản nháp chưa có nội dung');

    const docx = await htmlToDocx(clean, { font: 'Times New Roman', fontSize: 26 });
    // A scanned image is a fair default thumbnail; a PDF has no rendered page to use
    const thumb = thumbnail ?? (meta.mimeType.startsWith('image/')
      ? { originalname: `scan${meta.ext}`, mimetype: meta.mimeType, buffer: await readFile(join(this.dir(id), `source${meta.ext}`)) }
      : undefined);
    const created = await this.templates.upload(dto, { originalname: 'template.docx', mimetype: '', buffer: docx }, thumb);
    await this.discard(id);
    return created;
  }

  private async process(meta: DraftMeta, buffer: Buffer, cancel: AbortController) {
    const signal = AbortSignal.any([cancel.signal, AbortSignal.timeout(OCR_TIMEOUT_MS)]);
    try {
      const pages = await this.engine!.recognize({
        buffer,
        mimeType: meta.mimeType,
        pageCount: meta.pageCount,
        signal,
        onProgress: ({ phase, processedPages, currentBatch, retryAfterSec }) => {
          Object.assign(meta, { phase, processedPages, currentBatch, retryAfterSec, phaseStartedAt: new Date().toISOString() });
          void this.save(meta).catch(() => undefined);
        },
      });
      Object.assign(meta, {
        phase: 'building',
        processedPages: meta.pageCount,
        currentBatch: undefined,
        retryAfterSec: undefined,
        phaseStartedAt: new Date().toISOString(),
      });
      void this.save(meta).catch(() => undefined);
      const { textLength, ...result } = buildDraft(pages, this.lowConfidence);
      if (!textLength) throw new OcrUserError('Không nhận dạng được nội dung. Hãy thử bản scan rõ nét hơn.');
      result.html = sanitizeContent(result.html);
      // Progress writes still in flight finish first; the final save below is then the last one on disk
      await this.flushSaves(meta.id);
      Object.assign(meta, { status: 'ready', processedPages: meta.pageCount, result });
    } catch (e) {
      if (cancel.signal.aborted) return; // deleted by the admin: nothing left to update
      meta.status = 'failed';
      if (e instanceof OcrUserError) meta.error = e.message;
      else if (signal.aborted) meta.error = 'Nhận dạng quá thời gian. Hãy thử lại hoặc dùng file ít trang hơn.';
      else {
        this.logger.error(`OCR failed for draft ${meta.id}: ${e instanceof Error ? e.message : String(e)}`);
        meta.error = 'Lỗi dịch vụ nhận dạng. Vui lòng thử lại sau.';
      }
    } finally {
      this.running.delete(meta.id);
    }
    await this.save(meta).catch(() => undefined);
  }

  private async pdfPageCount(buffer: Buffer) {
    try {
      const pdf = await PDFDocument.load(buffer, { ignoreEncryption: true, updateMetadata: false });
      return pdf.getPageCount();
    } catch {
      throw new BadRequestException('File PDF bị hỏng hoặc không đọc được');
    }
  }

  private dir(id: string) {
    return join(this.root, id);
  }

  // Updates the cache at once and queues the write. The JSON is taken now, so each write stores the state of
  // its own call even if meta changes before its turn. Fails with ENOENT once the draft folder is deleted, so a
  // cancelled draft is never recreated.
  private save(meta: DraftMeta): Promise<void> {
    if (!this.discarded.has(meta.id)) this.cache.set(meta.id, { ...meta });
    const json = JSON.stringify(meta);
    return this.enqueueSave(meta.id, () => this.writeMeta(meta.id, json));
  }

  // Runs fn after the draft's previous writes, failed ones included, so one error never blocks the queue
  private enqueueSave(id: string, fn: () => Promise<void>): Promise<void> {
    const next = (this.saveQueues.get(id) ?? Promise.resolve()).then(fn, fn);
    this.saveQueues.set(id, next);
    next
      .finally(() => {
        if (this.saveQueues.get(id) === next) this.saveQueues.delete(id);
      })
      .catch(() => undefined); // the caller handles the error; this branch only cleans up
    return next;
  }

  // Resolves once every write queued so far for the draft has finished, whether it succeeded or not
  private async flushSaves(id: string): Promise<void> {
    await this.saveQueues.get(id)?.catch(() => undefined);
  }

  // Atomic replace: a reader (or a crash) sees the old file or the new one, never a half-written one
  private async writeMeta(id: string, json: string): Promise<void> {
    const file = join(this.dir(id), 'meta.json');
    await writeFile(`${file}.tmp`, json);
    await rename(`${file}.tmp`, file);
  }

  private async discard(id: string) {
    this.discarded.add(id);
    this.cache.delete(id);
    await rm(this.dir(id), { recursive: true, force: true });
  }

  private async load(id: string, ownerId: string): Promise<DraftMeta> {
    if (!UUID_RE.test(id)) throw new NotFoundException('Không tìm thấy bản nháp');
    let meta = this.cache.get(id);
    if (!meta) try {
      meta = JSON.parse(await readFile(join(this.dir(id), 'meta.json'), 'utf8')) as DraftMeta;
    } catch {
      throw new NotFoundException('Không tìm thấy bản nháp');
    }
    if (meta.ownerId !== ownerId) throw new NotFoundException('Không tìm thấy bản nháp');
    return { ...meta };
  }

  private view({ id, ownerId: _o, ext: _e, ...rest }: DraftMeta): ScanDraftView {
    return { draftId: id, ...rest };
  }

  // Deletes drafts older than 24 h. At startup, drafts left "processing" by a restart are marked failed.
  private async sweep(atStartup: boolean) {
    const now = Date.now();
    for (const id of await readdir(this.root).catch(() => [] as string[])) {
      if (!UUID_RE.test(id)) continue;
      const dir = this.dir(id);
      try {
        const { mtimeMs } = await stat(dir);
        const meta = JSON.parse(await readFile(join(dir, 'meta.json'), 'utf8')) as DraftMeta;
        if (now - Date.parse(meta.createdAt) > DRAFT_TTL_MS || now - mtimeMs > DRAFT_TTL_MS) {
          this.running.get(id)?.abort(new Error('expired'));
          await this.discard(id);
        } else if (atStartup && meta.status === 'processing') {
          Object.assign(meta, { status: 'failed', error: 'Máy chủ khởi động lại trong lúc nhận dạng. Vui lòng thử lại.' });
          await this.enqueueSave(id, () => this.writeMeta(id, JSON.stringify(meta)));
        }
      } catch {
        await rm(dir, { recursive: true, force: true }); // no readable meta.json: leftover from a failed upload
      }
    }
  }
}
