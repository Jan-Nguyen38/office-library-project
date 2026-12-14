import { jest } from '@jest/globals';
import * as realFs from 'fs/promises'; // static imports load before the mock below: this is the real module
import type { ConfigService } from '@nestjs/config';
import { tmpdir } from 'os';
import { basename, join } from 'path';
import { ServiceUnavailableException } from '@nestjs/common';
import type { TemplatesService } from '../templates.service';
import type { OcrEngine, OcrInput, OcrPage } from './ocr.types';

// Real file system, except that a progress save ("processing", phase "ocr") is written slowly: it is still on
// its way when the final save starts, which is the race seen after the last batch. Without the per-draft
// queue the slow write lands last and leaves "processing" on disk.
const SLOW_PROGRESS_WRITE_MS = 40;
let failSourceWrite = false; // when set, saving the uploaded source file fails
jest.unstable_mockModule('fs/promises', () => ({
  ...realFs,
  writeFile: async (...args: Parameters<typeof realFs.writeFile>) => {
    if (failSourceWrite && typeof args[0] === 'string' && basename(args[0]).startsWith('source')) throw new Error('disk full');
    const data = args[1];
    if (typeof data === 'string' && data.includes('"status":"processing"') && data.includes('"phase":"ocr"')) {
      await new Promise((r) => setTimeout(r, SLOW_PROGRESS_WRITE_MS));
    }
    return realFs.writeFile(...args);
  },
}));
const { mkdtemp, readdir, readFile, rm } = realFs;
// Imported after the mock (in beforeAll) so the service gets the mocked fs. The path goes through a variable:
// with "nodenext" TypeScript wants an extension on a dynamic import in this file, which Jest's resolver would
// not find; the module's type is still checked through typeof import().
type ServiceModule = typeof import('./scan-drafts.service');
const SERVICE_MODULE: string = './scan-drafts.service';
let ScanDraftsService: ServiceModule['ScanDraftsService'];
let MAX_CONCURRENT_SCANS: ServiceModule['MAX_CONCURRENT_SCANS'];

// Smallest buffer the file sniffer accepts as PNG (one page)
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(16)]);
const PAGE: OcrPage = { index: 1, blocks: [{ kind: 'paragraph', text: 'Đơn xin nghỉ phép của nhân viên', align: 'left' }], words: [] };
const file = { originalname: 'scan.png', mimetype: 'image/png', buffer: PNG, size: PNG.length };

describe('ScanDraftsService progress and meta.json', () => {
  beforeAll(async () => {
    ({ ScanDraftsService, MAX_CONCURRENT_SCANS } =(await import(SERVICE_MODULE)) as ServiceModule);
  });

  let cwd: string;
  let service: InstanceType<typeof ScanDraftsService>;

  async function init(engine: OcrEngine) {
    jest.spyOn(process, 'cwd').mockReturnValue(cwd); // drafts go to <tmp>/storage/scan-drafts
    service = new ScanDraftsService(engine, {} as TemplatesService, { get: () => undefined } as unknown as ConfigService);
    await service.onModuleInit();
  }

  async function start(engine: OcrEngine) {
    await init(engine);
    return service.create(file as never, 'owner-1');
  }

  // Never finishes by itself: the slot stays taken until the service aborts it
  const hangingEngine: OcrEngine = {
    name: 'fake',
    recognize: ({ signal }: OcrInput) => new Promise<OcrPage[]>((_, reject) => signal?.addEventListener('abort', () => reject(new Error('aborted')))),
  };

  async function waitUntilDone(id: string) {
    for (let i = 0; i < 200; i++) {
      const view = await service.get(id, 'owner-1');
      if (view.status !== 'processing') return view;
      await new Promise((r) => setTimeout(r, 10));
    }
    throw new Error('draft still processing');
  }

  const metaOnDisk = async (id: string) => JSON.parse(await readFile(join(cwd, 'storage', 'scan-drafts', id, 'meta.json'), 'utf8')) as Record<string, unknown>;

  beforeEach(async () => {
    cwd = await mkdtemp(join(tmpdir(), 'scan-drafts-'));
  });
  afterEach(async () => {
    failSourceWrite = false;
    service?.onModuleDestroy();
    jest.restoreAllMocks();
    await rm(cwd, { recursive: true, force: true });
  });

  it('keeps meta.json valid and ends "ready" when progress saves race with the final save', async () => {
    // Many progress events fired right before the result, as the engine does after its last batch
    const engine: OcrEngine = {
      name: 'fake',
      recognize: async ({ onProgress }: OcrInput) => {
        await new Promise((r) => setTimeout(r, 0));
        for (let n = 0; n < 20; n++) onProgress?.({ phase: n % 5 ? 'ocr' : 'rate_limited', processedPages: 0, currentBatch: { from: 1, to: 1 }, retryAfterSec: 1 });
        onProgress?.({ phase: 'ocr', processedPages: 0, currentBatch: { from: 1, to: 1 } }); // the slow one, last
        return [PAGE];
      },
    };
    const { draftId } = await start(engine);
    expect((await waitUntilDone(draftId)).status).toBe('ready');
    await new Promise((r) => setTimeout(r, SLOW_PROGRESS_WRITE_MS * 3)); // let any write still in flight land
    const meta = await metaOnDisk(draftId);
    expect(meta).toMatchObject({ status: 'ready', processedPages: 1 });
    expect(await readdir(join(cwd, 'storage', 'scan-drafts', draftId))).not.toContain('meta.json.tmp');
  });

  it('exposes the phase, the batch and the rate-limit wait while processing', async () => {
    let release!: () => void;
    const engine: OcrEngine = {
      name: 'fake',
      recognize: async ({ onProgress }: OcrInput) => {
        await new Promise((r) => setTimeout(r, 0)); // a real engine sends a request before its first report
        onProgress?.({ phase: 'rate_limited', processedPages: 0, currentBatch: { from: 1, to: 1 }, retryAfterSec: 17 });
        await new Promise<void>((r) => (release = r));
        return [PAGE];
      },
    };
    const created = await start(engine);
    expect(created).toMatchObject({ status: 'processing', phase: 'uploading' });
    await new Promise((r) => setTimeout(r, 10));
    const view = await service.get(created.draftId, 'owner-1');
    expect(view).toMatchObject({ phase: 'rate_limited', currentBatch: { from: 1, to: 1 }, retryAfterSec: 17 });
    expect(Date.parse(view.phaseStartedAt ?? '')).not.toBeNaN();
    release();
    expect((await waitUntilDone(created.draftId)).status).toBe('ready');
  });

  it('lets only MAX_CONCURRENT_SCANS of simultaneous create() calls through and rejects the rest with 503', async () => {
    await init(hangingEngine);
    const results = await Promise.allSettled(Array.from({ length: MAX_CONCURRENT_SCANS + 2 }, () => service.create(file as never, 'owner-1')));
    const rejected = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(MAX_CONCURRENT_SCANS);
    expect(rejected).toHaveLength(2);
    rejected.forEach((r) => expect(r.reason).toBeInstanceOf(ServiceUnavailableException));
  });

  it('rethrows a setup failure and gives the slot back', async () => {
    await init(hangingEngine);
    failSourceWrite = true;
    await expect(service.create(file as never, 'owner-1')).rejects.toThrow('disk full');
    failSourceWrite = false;
    for (let n = 0; n < MAX_CONCURRENT_SCANS; n++) await service.create(file as never, 'owner-1');
    await expect(service.create(file as never, 'owner-1')).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
