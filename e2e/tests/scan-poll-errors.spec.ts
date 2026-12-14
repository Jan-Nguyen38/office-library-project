// Scan polling errors (fix #4): a failed status poll must not delete a running OCR draft.
// Every /api/templates/scan* call is mocked with page.route (upload, status polls, delete), so Azure is never called.
// Still needs the real frontend and backend running (the page checks /templates/scan/enabled server-side).
import { join } from 'path';
import { expect, test, type Page, type Route } from '@playwright/test';

const FILE = join(__dirname, '..', 'fixtures', 'mau-don-xin-nghi-phep.pdf');
const DRAFT_ID = 'draft-poll-errors';
const POLL_WAIT_MS = 15_000; // the page polls every 1.5 s

// What one status poll gets: a mock HTTP error, a dropped connection, or a draft in the given state
type Step = 'abort' | 'processing' | 'ready' | { status: number; message: string };

const BAD_GATEWAY: Step = { status: 502, message: 'Bad Gateway' };
const NOT_FOUND: Step = { status: 404, message: 'Không tìm thấy bản nháp' };

const draft = (status: 'processing' | 'ready') => ({
  draftId: DRAFT_ID,
  fileName: 'mau-don-xin-nghi-phep.pdf',
  mimeType: 'application/pdf',
  pageCount: 1,
  processedPages: status === 'ready' ? 1 : 0,
  status,
  createdAt: new Date().toISOString(),
  ...(status === 'ready' && {
    result: { html: '<p>Đơn xin nghỉ phép của [Họ tên]</p>', lowConfidenceWords: [], lowConfidenceCount: 0, suggestedBlanks: ['Họ tên'] },
  }),
});
const envelope = (statusCode: number, message: string, data: unknown = null) => JSON.stringify({ statusCode, message, data });
const json = (route: Route, status: number, body: string) => route.fulfill({ status, contentType: 'application/json', body });

// Mocks the whole scan API. Poll n (0-based) gets steps[n]; past the end, the last step repeats.
function mockScan(page: Page, steps: Step[]) {
  const calls = { polls: 0, deletes: 0 };
  return page.route(/\/api\/templates\/scan(\/|$)/, (route) => {
    const method = route.request().method();
    if (method === 'POST') return json(route, 201, envelope(201, 'OK', draft('processing')));
    if (method === 'DELETE') {
      calls.deletes++;
      return json(route, 200, envelope(200, 'OK'));
    }
    const step = steps[Math.min(calls.polls++, steps.length - 1)];
    if (step === 'abort') return route.abort();
    if (typeof step === 'object') return json(route, step.status, envelope(step.status, step.message));
    return json(route, 200, envelope(200, 'OK', draft(step)));
  }).then(() => calls);
}

async function startUpload(page: Page) {
  await page.goto('/templates/new');
  await page.getByRole('tab', { name: 'Từ bản scan' }).click();
  await page.getByRole('tabpanel', { name: 'Từ bản scan' }).locator('input[type="file"]').setInputFiles(FILE);
  await expect(page.getByRole('button', { name: 'Hủy' })).toBeVisible(); // processing screen
}

const uploadZone = (page: Page) => page.getByText('Kéo thả hoặc bấm để chọn bản scan');

test.describe('Scan polling errors', () => {
  // Criterion 1: one transient error (502 or dropped connection) does not delete the draft
  for (const [label, first] of [['502', BAD_GATEWAY], ['network error', 'abort']] as const) {
    test(`one ${label} then processing then ready: no DELETE, review opens`, async ({ page }) => {
      const calls = await mockScan(page, [first, 'processing', 'ready']);
      await startUpload(page);
      await expect.poll(() => calls.polls, { timeout: POLL_WAIT_MS }).toBeGreaterThanOrEqual(1);
      await expect(page.getByRole('button', { name: 'Hủy' })).toBeVisible();
      await expect(page.locator('.ant-progress')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Lưu mẫu' })).toBeVisible({ timeout: POLL_WAIT_MS });
      expect(calls.deletes).toBe(0);
    });
  }

  // Criterion 2: 404 means the draft is gone for good: show the server message, back to upload, stop polling
  test('404: shows the server message, returns to the upload box and stops polling', async ({ page }) => {
    const calls = await mockScan(page, [NOT_FOUND]);
    await startUpload(page);
    await expect(page.getByText('Không tìm thấy bản nháp')).toBeVisible({ timeout: POLL_WAIT_MS });
    await expect(uploadZone(page)).toBeVisible();
    const seen = calls.polls;
    await page.waitForTimeout(3_500); // more than two poll periods
    expect(calls.polls).toBe(seen);
  });

  // Criterion 3: after 20 consecutive errors the old behavior applies
  test('20 consecutive errors: shows the error, returns to the upload box, deletes the draft, stops polling', async ({ page }) => {
    test.setTimeout(90_000);
    const calls = await mockScan(page, [BAD_GATEWAY]);
    await startUpload(page);
    await expect(uploadZone(page)).toBeVisible({ timeout: 45_000 });
    await expect(page.locator('.ant-message-error')).toBeVisible(); // the error text is the proxy's message, or "Mất kết nối khi chờ nhận dạng"
    expect(calls.polls).toBeGreaterThanOrEqual(20); // it gave up only at the 20th error
    await expect.poll(() => calls.deletes).toBe(1);
    const seen = calls.polls;
    await page.waitForTimeout(3_500);
    expect(calls.polls).toBe(seen);
  });

  // Criterion 4: a successful poll resets the error counter
  test('502, 502, processing, 502, 502, ready: no DELETE, review opens', async ({ page }) => {
    const calls = await mockScan(page, [BAD_GATEWAY, BAD_GATEWAY, 'processing', BAD_GATEWAY, BAD_GATEWAY, 'ready']);
    await startUpload(page);
    await expect(page.getByRole('button', { name: 'Lưu mẫu' })).toBeVisible({ timeout: 30_000 });
    expect(calls.polls).toBe(6);
    expect(calls.deletes).toBe(0);
  });

  // Criterion 5: Hủy during transient errors still deletes the draft (FR-13)
  test('Hủy while polls are failing sends DELETE', async ({ page }) => {
    const calls = await mockScan(page, [BAD_GATEWAY]);
    await startUpload(page);
    await expect.poll(() => calls.polls, { timeout: POLL_WAIT_MS }).toBeGreaterThanOrEqual(2); // still failing, still waiting
    await page.getByRole('button', { name: 'Hủy' }).click();
    await expect(uploadZone(page)).toBeVisible();
    await expect.poll(() => calls.deletes).toBe(1);
  });
});
