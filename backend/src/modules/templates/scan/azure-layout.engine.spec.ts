import { jest } from '@jest/globals';
import { AzureLayoutOcrEngine } from './azure-layout.engine';
import { AzureAnalyzeResult } from './azure-layout.mapper';
import { OcrProgress } from './ocr.types';

const ENDPOINT = 'https://res.cognitiveservices.azure.com/';
const OPERATION = 'https://res.cognitiveservices.azure.com/documentintelligence/documentModels/prebuilt-layout/analyzeResults/op1';

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

// One result page per requested page, numbered as in the whole file
const resultFor = (pages: string): AzureAnalyzeResult => {
  const [from, to] = pages.split('-').map(Number);
  const list = Array.from({ length: to - from + 1 }, (_, i) => from + i);
  return {
    pages: list.map((n) => ({ pageNumber: n, words: [] })),
    paragraphs: list.map((n, i) => ({ content: `Trang ${n}`, spans: [{ offset: i * 10, length: 7 }], boundingRegions: [{ pageNumber: n }] })),
  };
};

describe('AzureLayoutOcrEngine', () => {
  const realFetch = global.fetch;
  let calls: string[];
  afterEach(() => {
    global.fetch = realFetch;
  });

  function fakeAzure(opts: { throttleFirst?: number } = {}) {
    calls = [];
    let throttled = 0;
    let pending = '';
    global.fetch = jest.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : input.toString();
      calls.push(`${init?.method ?? 'GET'} ${url.replace(ENDPOINT, '/')}`);
      const headers = (init?.headers ?? {}) as Record<string, string>;
      expect(headers['Ocp-Apim-Subscription-Key']).toBe('k');
      if (init?.method === 'POST') {
        if (throttled < (opts.throttleFirst ?? 0)) {
          throttled++;
          return json(429, { error: { code: '429', message: 'rate limit' } }, { 'retry-after': '1' });
        }
        pending = new URL(url).searchParams.get('pages')!;
        return new Response(null, { status: 202, headers: { 'operation-location': OPERATION, 'retry-after': '1' } });
      }
      return json(200, { status: 'succeeded', analyzeResult: resultFor(pending) });
    }) as typeof fetch;
  }

  it('reads a PDF two pages per request (F0) and keeps page numbers', async () => {
    fakeAzure();
    const progress: OcrProgress[] = [];
    const engine = new AzureLayoutOcrEngine({ endpoint: ENDPOINT, key: 'k', pagesPerRequest: 2 });
    const pages = await engine.recognize({ buffer: Buffer.from('%PDF-'), mimeType: 'application/pdf', pageCount: 3, onProgress: (p) => progress.push(p) });
    expect(pages.map((p) => p.index)).toEqual([1, 2, 3]);
    expect(pages.map((p) => p.blocks[0])).toMatchObject([{ text: 'Trang 1' }, { text: 'Trang 2' }, { text: 'Trang 3' }]);
    expect(calls.filter((c) => c.startsWith('POST')).map((c) => c.match(/pages=([\d-]+)/)?.[1])).toEqual(['1-2', '3-3']);
    expect(progress).toEqual([
      { phase: 'ocr', processedPages: 0, currentBatch: { from: 1, to: 2 } },
      { phase: 'ocr', processedPages: 2, currentBatch: { from: 3, to: 3 } },
    ]);
  }, 15_000);

  it('reports each batch before sending it, in order, with the pages done so far', async () => {
    fakeAzure();
    const progress: OcrProgress[] = [];
    const engine = new AzureLayoutOcrEngine({ endpoint: ENDPOINT, key: 'k', pagesPerRequest: 2 });
    await engine.analyzeAll({
      buffer: Buffer.from('%PDF-'),
      mimeType: 'application/pdf',
      pageCount: 4,
      onProgress: (p) => {
        progress.push(p);
        // Told before the request: the batch is not sent yet
        expect(calls.filter((c) => c.startsWith('POST'))).toHaveLength(p.processedPages / 2);
      },
    });
    expect(progress.map((p) => [p.phase, p.currentBatch])).toEqual([
      ['ocr', { from: 1, to: 2 }],
      ['ocr', { from: 3, to: 4 }],
    ]);
  }, 15_000);

  it('waits and retries when the free tier rate limit answers 429, and says so while it waits', async () => {
    fakeAzure({ throttleFirst: 1 });
    const progress: OcrProgress[] = [];
    const engine = new AzureLayoutOcrEngine({ endpoint: ENDPOINT, key: 'k', pagesPerRequest: 2 });
    const pages = await engine.recognize({ buffer: Buffer.from('x'), mimeType: 'image/png', pageCount: 1, onProgress: (p) => progress.push(p) });
    expect(pages).toHaveLength(1);
    expect(calls.filter((c) => c.startsWith('POST'))).toHaveLength(2);
    const batch = { from: 1, to: 1 };
    expect(progress).toEqual([
      { phase: 'ocr', processedPages: 0, currentBatch: batch },
      { phase: 'rate_limited', processedPages: 0, currentBatch: batch, retryAfterSec: 1 },
      { phase: 'ocr', processedPages: 0, currentBatch: batch }, // reading again after the wait
    ]);
  }, 15_000);

  it('gives up with a clear message when 429 keeps coming', async () => {
    fakeAzure({ throttleFirst: 99 });
    const engine = new AzureLayoutOcrEngine({ endpoint: ENDPOINT, key: 'k', pagesPerRequest: 2 });
    await expect(engine.recognize({ buffer: Buffer.from('x'), mimeType: 'image/png', pageCount: 1 })).rejects.toThrow(/vượt hạn mức/);
    expect(calls).toHaveLength(4); // first try + 3 retries
  }, 15_000);
});
