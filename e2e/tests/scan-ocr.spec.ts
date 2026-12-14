// Scan OCR end to end: upload a file on "Thêm mẫu > Từ bản scan", wait for OCR, compare the draft the API returns
// with fixtures/<name>.expected.json (key texts, h1/h2 hierarchy, data tables), then delete the draft.
// Calls Azure Document Intelligence for real: one request per file.
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { expect, test, type Page } from '@playwright/test';
import { DEFAULT_MIN_TEXT_SCORE, DraftExpected, MIN_ITEM_SCORE, readDraft, scoreTexts, similarity } from '../lib/draft-compare';

const FIXTURES = join(__dirname, '..', 'fixtures');
const FILES = ['02.-Mau-hoa-don-van-tai.pdf', 'mau-don-xin-nghi-phep.pdf'];
const OCR_TIMEOUT_MS = 30_000;

interface Envelope<T> { statusCode: number; message: string; data: T }
interface ScanDraft { draftId: string; status: 'processing' | 'ready' | 'failed'; error?: string; result?: { html: string } }

const expectedFor = (file: string): DraftExpected =>
  JSON.parse(readFileSync(join(FIXTURES, file.replace(/\.pdf$/, '.expected.json')), 'utf8')) as DraftExpected;

// Uploads through the UI and returns the draft id from the API response
async function upload(page: Page, file: string): Promise<string> {
  await page.goto('/templates/new');
  await page.getByRole('tab', { name: 'Từ bản scan' }).click();
  const created = page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/templates/scan');
  await page.getByRole('tabpanel', { name: 'Từ bản scan' }).locator('input[type="file"]').setInputFiles(join(FIXTURES, file));
  const res = await created;
  expect(res.status(), await res.text()).toBe(201);
  return ((await res.json()) as Envelope<ScanDraft>).data.draftId;
}

// Waits for the page's own polling to see the draft leave "processing"
async function finished(page: Page, draftId: string): Promise<ScanDraft> {
  const res = await page.waitForResponse(
    async (r) => {
      if (r.request().method() !== 'GET' || new URL(r.url()).pathname !== `/api/templates/scan/${draftId}`) return false;
      return ((await r.json()) as Envelope<ScanDraft>).data.status !== 'processing';
    },
    { timeout: OCR_TIMEOUT_MS },
  );
  return ((await res.json()) as Envelope<ScanDraft>).data;
}

test.describe('Scan OCR', () => {
  for (const file of FILES) {
    test(`${file} matches its expected draft`, async ({ page }, testInfo) => {
      // The invoice PDF is not committed (third-party sample): skip with the way to build it
      test.skip(!existsSync(join(FIXTURES, file)), `${file} missing: cd backend && npx ts-node --transpile-only scripts/e2e-invoice-pdf.ts [image.png]`);
      const expected = expectedFor(file);
      // Known product defect: expected to fail until it is fixed (then Playwright flags the unexpected pass)
      test.fail(Boolean(expected.knownIssue), expected.knownIssue);
      let draftId: string | undefined;
      try {
        draftId = await upload(page, file);
        // Progress smoke check: the status line names the step, and the bar moves before OCR is done
        await expect(page.getByText(/Đang (tải tài liệu lên|nhận dạng trang \d+(–\d+)?\/\d+)…/)).toBeVisible();
        await expect.poll(async () => Number(await page.locator('.ant-progress').getAttribute('aria-valuenow')), { timeout: 5_000 }).toBeGreaterThan(0);
        const draft = await finished(page, draftId);
        expect(draft.status, draft.error).toBe('ready');
        await expect(page.getByRole('button', { name: 'Lưu mẫu' })).toBeVisible(); // the review screen opened

        const html = draft.result?.html ?? '';
        await testInfo.attach('draft.html', { body: html, contentType: 'text/html' });
        const got = await page.evaluate(readDraft, html);

        // 1. Key texts: mean similarity of the fields to their best match in the draft
        const texts = scoreTexts(expected.texts, got.blocks);
        const report = texts.items.map((i) => `${i.score.toFixed(3)}  ${i.text}${i.score < 1 ? `\n       got: ${i.best}` : ''}`).join('\n');
        await testInfo.attach('text-scores.txt', { body: `mean ${texts.mean.toFixed(3)}\n${report}`, contentType: 'text/plain' });
        expect.soft(texts.mean, `mean text similarity\n${report}`).toBeGreaterThanOrEqual(expected.minTextScore ?? DEFAULT_MIN_TEXT_SCORE);

        // 2. Title hierarchy: the draft's h1/h2, in order, are exactly the expected ones
        const headings = got.headings.map((h) => `${h.tag} ${h.text}`);
        const wanted = expected.headings.map((h) => `${h.tag} ${h.text}`);
        const sameHeadings =
          headings.length === wanted.length &&
          got.headings.every((h, i) => h.tag === expected.headings[i].tag && similarity(h.text, expected.headings[i].text) >= MIN_ITEM_SCORE);
        expect.soft(sameHeadings, `h1/h2 hierarchy\n  expected: ${JSON.stringify(wanted)}\n  got:      ${JSON.stringify(headings)}`).toBe(true);

        // 3. Data tables: same count, same header cells (so the same columns), same row count when given
        expect.soft(got.tables.length, `data tables: ${JSON.stringify(got.tables.map((t) => t.header))}`).toBe(expected.tables.length);
        expected.tables.forEach((want, i) => {
          const table = got.tables[i];
          if (!table) return;
          expect.soft(table.header.length, `table ${i + 1} columns: ${JSON.stringify(table.header)}`).toBe(want.header.length);
          want.header.forEach((cell, c) => {
            expect.soft(similarity(table.header[c] ?? '', cell), `table ${i + 1} header cell ${c + 1}: "${table.header[c]}" vs "${cell}"`).toBeGreaterThanOrEqual(MIN_ITEM_SCORE);
          });
          if (want.rows !== undefined) expect.soft(table.rows, `table ${i + 1} rows`).toBe(want.rows);
        });
      } finally {
        // Always remove the draft, even when an assertion failed
        if (draftId) {
          // OriginGuard (CSRF) accepts state-changing calls only from the frontend's origin, which browsers send
          // themselves and Playwright's API client does not
          const origin = new URL(page.url()).origin;
          const res = await page.request.delete(`/api/templates/scan/${draftId}`, { headers: { Origin: origin } });
          expect(res.ok(), `delete draft ${draftId}: HTTP ${res.status()}`).toBe(true);
        }
      }
    });
  }
});
