import { Logger } from '@nestjs/common';
import { AzureAnalyzeResult, azureLayoutToPages } from './azure-layout.mapper';
import { OcrEngine, OcrInput, OcrPage, OcrProgress, OcrUserError } from './ocr.types';

const API_VERSION = '2024-11-30';
const MAX_POLLS = 120;
const MAX_RETRIES_429 = 3;

// Seconds from the Retry-After header (Azure sends whole seconds)
const retryAfter = (res: Response, fallback: number) => {
  const s = Number(res.headers.get('retry-after'));
  return Number.isFinite(s) && s > 0 ? s : fallback;
};

export interface AzureLayoutConfig {
  endpoint: string;
  key: string;
  // The free F0 tier analyses only the first 2 pages of each request; S0 can take the whole file
  pagesPerRequest: number;
}

interface AnalyzeOperation {
  status: 'notStarted' | 'running' | 'succeeded' | 'failed' | 'canceled';
  analyzeResult?: AzureAnalyzeResult;
  error?: { code?: string; message?: string };
}

// One analyze request: the raw result and the first page (in the whole file) it was asked for
export interface AnalyzeChunk {
  firstPage: number;
  result: AzureAnalyzeResult;
}

// pageNumber should be the page in the whole file; shift it if the service counts from the range instead
export const pagesFromChunks = (chunks: AnalyzeChunk[]): OcrPage[] =>
  chunks.flatMap(({ firstPage, result }) => {
    const lowest = Math.min(...result.pages.map((p) => p.pageNumber));
    return azureLayoutToPages(result, lowest === firstPage ? 0 : firstPage - lowest);
  });

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(t);
      reject(signal.reason);
    }, { once: true });
  });

// Azure Document Intelligence, "prebuilt-layout" model, over its REST API:
// Told before a rate-limit wait (seconds) and when the request is sent again
interface RateLimitHooks {
  onRateLimit?: (sec: number) => void;
  onRetry?: () => void;
}

// POST .../prebuilt-layout:analyze -> 202 + Operation-Location -> poll GET until succeeded.
export class AzureLayoutOcrEngine implements OcrEngine {
  readonly name = 'azure-layout';
  private readonly logger = new Logger(AzureLayoutOcrEngine.name);
  private readonly base: string;

  constructor(private readonly config: AzureLayoutConfig) {
    this.base = config.endpoint.replace(/\/+$/, '');
  }

  async recognize(input: OcrInput): Promise<OcrPage[]> {
    return pagesFromChunks(await this.analyzeAll(input));
  }

  // Raw results, one per request (the scan corpus recorder saves them as test fixtures)
  async analyzeAll({ buffer, pageCount, signal, onProgress }: OcrInput): Promise<AnalyzeChunk[]> {
    const base64Source = buffer.toString('base64');
    const step = Math.max(1, this.config.pagesPerRequest);
    const chunks: AnalyzeChunk[] = [];
    for (let first = 1; first <= pageCount; first += step) {
      const last = Math.min(first + step - 1, pageCount);
      const report = (p: Pick<OcrProgress, 'phase' | 'retryAfterSec'>) =>
        onProgress?.({ ...p, processedPages: first - 1, currentBatch: { from: first, to: last } });
      report({ phase: 'ocr' });
      const onRateLimit = (sec: number) => report({ phase: 'rate_limited', retryAfterSec: sec });
      // After a rate-limit wait the batch is being read again
      const onRetry = () => report({ phase: 'ocr' });
      chunks.push({ firstPage: first, result: await this.analyzeRange(base64Source, `${first}-${last}`, signal, { onRateLimit, onRetry }) });
    }
    return chunks;
  }

  private headers(json = false): Record<string, string> {
    return {
      'Ocp-Apim-Subscription-Key': this.config.key,
      ...(json ? { 'Content-Type': 'application/json' } : {}),
    };
  }

  async analyzeRange(base64Source: string, pages: string, signal?: AbortSignal, waits: RateLimitHooks = {}): Promise<AzureAnalyzeResult> {
    const url =
      `${this.base}/documentintelligence/documentModels/prebuilt-layout:analyze` +
      `?api-version=${API_VERSION}&pages=${pages}` +
      // Offsets in JavaScript string units, so spans can be cut out of the text (handwriting)
      '&stringIndexType=utf16CodeUnit';
    const start = await this.fetchWithRetry(url, {
      method: 'POST',
      headers: this.headers(true),
      body: JSON.stringify({ base64Source }),
      signal,
    }, waits);
    if (start.status !== 202) throw await this.failure(start);
    const operation = start.headers.get('operation-location');
    if (!operation) throw new Error('Azure response has no Operation-Location header');

    let wait = retryAfter(start, 1);
    for (let i = 0; i < MAX_POLLS; i++) {
      await sleep(Math.min(wait, 5) * 1000, signal);
      const res = await this.fetchWithRetry(operation, { headers: this.headers(), signal }, waits);
      if (!res.ok) throw await this.failure(res);
      wait = retryAfter(res, 1);
      const body = (await res.json()) as AnalyzeOperation;
      if (body.status === 'succeeded' && body.analyzeResult) return body.analyzeResult;
      if (body.status === 'failed' || body.status === 'canceled') {
        this.logger.warn(`Azure analyze ${body.status}: ${body.error?.code} ${body.error?.message}`);
        throw new OcrUserError('Dịch vụ OCR không đọc được file này. Hãy thử file khác hoặc bản scan rõ hơn.');
      }
    }
    throw new OcrUserError('Dịch vụ OCR xử lý quá lâu. Vui lòng thử lại.');
  }

  // The free F0 tier allows only a few analyze calls in a burst (measured: 429 after 4 one-page documents,
  // "retry after 17 seconds"). A multi-page PDF needs one call per 2 pages, so wait and retry instead of failing.
  private async fetchWithRetry(url: string, init: RequestInit & { signal?: AbortSignal }, waits: RateLimitHooks = {}): Promise<Response> {
    for (let attempt = 0; ; attempt++) {
      const res = await fetch(url, init);
      if (res.status !== 429 || attempt >= MAX_RETRIES_429) return res;
      const wait = Math.min(retryAfter(res, 10), 30);
      this.logger.log(`Azure rate limit (429), retrying in ${wait}s`);
      await res.body?.cancel();
      waits.onRateLimit?.(Math.ceil(wait));
      await sleep(wait * 1000, init.signal);
      waits.onRetry?.();
    }
  }

  // Maps HTTP errors to messages for the admin; details go to the log only (never the key)
  private async failure(res: Response): Promise<Error> {
    const body = (await res.json().catch(() => null)) as { error?: { code?: string; message?: string; innererror?: { code?: string } } } | null;
    const code = body?.error?.innererror?.code ?? body?.error?.code ?? '';
    this.logger.warn(`Azure Document Intelligence HTTP ${res.status} ${code}: ${body?.error?.message ?? ''}`);
    if (res.status === 401 || res.status === 403) return new Error('Azure rejected the key or endpoint (check AZURE_DI_*)');
    if (res.status === 429) return new OcrUserError('Đã vượt hạn mức của dịch vụ OCR. Vui lòng thử lại sau ít phút.');
    if (/ContentSourceTooLarge|InvalidContentLength|FileTooLarge/i.test(code))
      return new OcrUserError('File vượt giới hạn kích thước của dịch vụ OCR (gói miễn phí F0: 4 MB). Hãy nén hoặc giảm độ phân giải.');
    if (res.status === 400) return new OcrUserError('Dịch vụ OCR không đọc được file này. File có thể bị hỏng hoặc có mật khẩu.');
    return new Error(`Azure Document Intelligence HTTP ${res.status}`);
  }
}
