import request from 'supertest';
import { getModelToken } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { jest } from '@jest/globals';
import { existsSync } from 'fs';
import { readdir, rm } from 'fs/promises';
import { join } from 'path';
import { PDFDocument } from 'pdf-lib';
import { ADMIN_EMAIL, FRONTEND_URL, FakeGoogle, createTestApp, identity, signIn } from './helpers/test-app';
import { Template } from '../src/modules/templates/schemas/template.schema';
import { OCR_ENGINE, OcrEngine, OcrInput, OcrPage } from '../src/modules/templates/scan/ocr.types';

// Stands in for Azure: each test decides what the next recognition returns
class FakeOcr implements OcrEngine {
  readonly name = 'fake';
  next: (input: OcrInput) => Promise<OcrPage[]> = async () => [];
  recognize(input: OcrInput) {
    return this.next(input);
  }
}

const FORM: OcrPage[] = [{
  index: 1,
  words: [{ text: 'Họ', confidence: 0.98 }, { text: 'tến', confidence: 0.3 }],
  blocks: [
    { kind: 'paragraph', text: 'CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM', align: 'center' },
    { kind: 'paragraph', text: 'ĐƠN XIN NGHỈ PHÉP', align: 'center' },
    { kind: 'paragraph', text: 'Họ và tên: ......................', align: 'left' },
  ],
}];

// Smallest bytes that pass the PNG signature check
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64)]);

describe('Templates from scans (e2e)', () => {
  let server: any;
  let close: (() => Promise<void>) | undefined;
  let templates: Model<Template>;
  const ocr = new FakeOcr();
  let admin: string;
  let user: string;
  const created: string[] = [];

  beforeAll(async () => {
    const t = await createTestApp((b) => b.overrideProvider(OCR_ENGINE).useValue(ocr));
    server = t.server;
    close = t.close;
    templates = t.app.get(getModelToken(Template.name));
    const google: FakeGoogle = t.google;
    admin = (await signIn(server, google, identity(ADMIN_EMAIL))).access;
    user = (await signIn(server, google, identity('staff@acme.test'))).access;
  });

  afterAll(async () => {
    for (const f of created) await rm(join(process.cwd(), 'public', f), { force: true });
    await close?.();
  });

  const as = (token: string, req: request.Test) => req.set('Origin', FRONTEND_URL).set('Cookie', `access_token=${token}`);
  const upload = (buf: Buffer, name: string, token = admin) =>
    as(token, request(server).post('/templates/scan')).attach('file', buf, name);

  async function waitForDraft(id: string) {
    for (let i = 0; i < 50; i++) {
      const res = await as(admin, request(server).get(`/templates/scan/${id}`)).expect(200);
      if (res.body.data.status !== 'processing') return res.body.data;
      await new Promise((r) => setTimeout(r, 50));
    }
    throw new Error('draft still processing');
  }

  it('is admin-only (FR-01)', async () => {
    await upload(PNG, 'form.png', user).expect(403);
    await as(user, request(server).get('/templates/scan/enabled')).expect(403);
    const res = await as(admin, request(server).get('/templates/scan/enabled')).expect(200);
    expect(res.body.data).toEqual({ enabled: true });
  });

  it('rejects files that are not really PDF/JPG/PNG (FR-02)', async () => {
    const exe = Buffer.concat([Buffer.from('MZ'), Buffer.alloc(100)]);
    const res = await upload(exe, 'form.pdf').expect(400);
    expect(res.body.message).toMatch(/PDF, JPG hoặc PNG/);
  });

  it('rejects a PDF over 10 pages (FR-03)', async () => {
    const pdf = await PDFDocument.create();
    for (let i = 0; i < 11; i++) pdf.addPage();
    const res = await upload(Buffer.from(await pdf.save()), 'long.pdf').expect(400);
    expect(res.body.message).toMatch(/11 trang/);
  });

  it('creates a draft, then a .docx template from the reviewed HTML', async () => {
    ocr.next = async () => FORM;
    const start = await upload(PNG, 'đơn nghỉ phép.png').expect(201);
    // Vietnamese file names survive multer's latin1 decoding (shown on the review screen and in downloads)
    expect(start.body.data).toMatchObject({ status: 'processing', pageCount: 1, mimeType: 'image/png', fileName: 'đơn nghỉ phép.png' });
    const id = start.body.data.draftId;

    const draft = await waitForDraft(id);
    expect(draft.status).toBe('ready');
    expect(draft.result.html).toContain('<h2 style="text-align:center">ĐƠN XIN NGHỈ PHÉP</h2>');
    expect(draft.result.html).toContain('Họ và tên: [Họ và tên]');
    expect(draft.result.suggestedBlanks).toEqual(['Họ và tên']);
    expect(draft.result.lowConfidenceWords).toEqual(['tến']);
    expect(draft.result.droppedText).toEqual([]); // no geometry from this engine: nothing filtered

    const source = await as(admin, request(server).get(`/templates/scan/${id}/source`)).expect(200);
    expect(source.headers['content-type']).toBe('image/png');
    expect(source.headers['content-disposition']).toContain(`filename*=UTF-8''${encodeURIComponent('đơn nghỉ phép.png')}`);

    // A <script> sneaked into the edited HTML is removed before the .docx is built (FR-11)
    const commit = await as(admin, request(server).post(`/templates/scan/${id}/commit`))
      .field('name', 'Đơn nghỉ phép (scan)')
      .field('category', 'Hành chính')
      .field('tags', 'scan, nghỉ phép')
      .field('html', `${draft.result.html}<script>alert(1)</script>`)
      .expect(201);

    const t = await templates.findById(commit.body.data._id).lean();
    expect(t).toMatchObject({ name: 'Đơn nghỉ phép (scan)', category: 'Hành chính', tags: ['scan', 'nghỉ phép'] });
    created.push(t!.filePath, t!.thumbnail);
    expect(t!.filePath).toMatch(/^templates\/[0-9a-f-]{36}\.docx$/);
    expect(t!.thumbnail).toMatch(/^thumbnails\/[0-9a-f-]{36}\.png$/);
    expect(existsSync(join(process.cwd(), 'public', t!.filePath))).toBe(true);

    // The new template goes through the normal content route (FR-10), and the draft is gone (FR-13)
    const content = await as(admin, request(server).get(`/templates/${String(t!._id)}/content`)).expect(200);
    expect(content.body.data.html).toContain('[Họ và tên]');
    expect(content.body.data.html).not.toContain('script');
    await as(admin, request(server).get(`/templates/scan/${id}`)).expect(404);
  });

  it('leaves stamp text out of the draft and lists it in droppedText (FR-L4)', async () => {
    const line = (text: string, x0: number, x1: number, y0: number, height = 0.02, angle = 0) =>
      ({ text, box: { x0, y0, x1, y1: y0 + height, angle }, height });
    const block = (lines: ReturnType<typeof line>[]) => ({
      kind: 'paragraph' as const,
      text: lines.map((l) => l.text).join(' '),
      align: 'left' as const,
      box: { x0: Math.min(...lines.map((l) => l.box.x0)), y0: lines[0].box.y0, x1: Math.max(...lines.map((l) => l.box.x1)), y1: lines[lines.length - 1].box.y1, angle: 0 },
      lines,
    });
    ocr.next = async () => [{
      index: 1,
      words: [],
      blocks: [
        block([line('Nhà trường đề nghị Cơ quan Quân sự địa phương', 0.1, 0.9, 0.3)]),
        block([line('xét tạm hoãn nghĩa vụ quân sự theo quy định.', 0.1, 0.9, 0.34)]),
        block([line('Thời gian đào tạo: 04 năm.', 0.1, 0.5, 0.38)]),
        // Round stamp over the signature: its edge text is vertical
        block([line('BỘ', 0.55, 0.57, 0.6, 0.014, -90), line('TS. Phan Quốc Việt', 0.6, 0.85, 0.62)]),
      ],
    }];
    const id = (await upload(PNG, 'stamp.png').expect(201)).body.data.draftId;
    const draft = await waitForDraft(id);
    expect(draft.status).toBe('ready');
    expect(draft.result.droppedText).toEqual(['BỘ']);
    expect(draft.result.html).toContain('TS. Phan Quốc Việt');
    expect(draft.result.html).not.toContain('BỘ');
    await as(admin, request(server).delete(`/templates/scan/${id}`)).expect(200);
  });

  it('keeps a side-by-side header as a borderless layout table through the saved .docx (FR-L2)', async () => {
    const line = (text: string, x0: number, x1: number, y0: number) => ({ text, box: { x0, y0, x1, y1: y0 + 0.02, angle: 0 }, height: 0.02 });
    const block = (text: string, x0: number, x1: number, y0: number) => ({
      kind: 'paragraph' as const, text, align: 'left' as const, box: { x0, y0, x1, y1: y0 + 0.02, angle: 0 }, lines: [line(text, x0, x1, y0)],
    });
    ocr.next = async () => [{
      index: 1,
      words: [],
      blocks: [
        block('Trường Đại học Giao thông', 0.1, 0.45, 0.1),
        block('CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM', 0.5, 0.9, 0.1),
        block('Nội dung thân bài trải hết chiều rộng của trang giấy.', 0.1, 0.9, 0.3),
      ],
    }];
    const id = (await upload(PNG, 'header.png').expect(201)).body.data.draftId;
    const draft = await waitForDraft(id);
    // The row holding the national name is centred (FR-L3)
    expect(draft.result.html).toMatch(/^<table class="layout"><tbody><tr><td colwidth="\d+"><p style="text-align:center">Trường Đại học Giao thông<\/p><\/td>/);

    const commit = await as(admin, request(server).post(`/templates/scan/${id}/commit`))
      .field('name', 'Mẫu có phần đầu hai cột')
      .field('category', 'Hành chính')
      .field('html', draft.result.html)
      .expect(201);
    const t = await templates.findById(commit.body.data._id).lean();
    created.push(t!.filePath, t!.thumbnail);

    // Read back from the saved .docx: still a layout table, so the editor shows it without borders
    const content = await as(admin, request(server).get(`/templates/${String(t!._id)}/content`)).expect(200);
    expect(content.body.data.html).toMatch(/^<table class="layout">/);
    expect(content.body.data.html).toContain('CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM');
  });

  it('cancels a draft while OCR is still running (FR-13)', async () => {
    let started!: () => void;
    const running = new Promise<void>((r) => (started = r));
    ocr.next = ({ signal }) => new Promise((_, reject) => {
      started();
      signal?.addEventListener('abort', () => reject(signal.reason));
    });
    const id = (await upload(PNG, 'x.png').expect(201)).body.data.draftId;
    await running;
    await as(admin, request(server).delete(`/templates/scan/${id}`)).expect(200);
    await as(admin, request(server).get(`/templates/scan/${id}`)).expect(404);
  });

  it('fails with a clear message when nothing is recognised (FR-14)', async () => {
    ocr.next = async () => [{ index: 1, words: [], blocks: [{ kind: 'paragraph', text: '.........', align: 'left' }] }];
    const id = (await upload(PNG, 'blank.png').expect(201)).body.data.draftId;
    const draft = await waitForDraft(id);
    expect(draft).toMatchObject({ status: 'failed', error: expect.stringMatching(/Không nhận dạng được nội dung/) });
    await as(admin, request(server).post(`/templates/scan/${id}/commit`)).field('name', 'x').field('category', 'y').field('html', '<p>x</p>').expect(400);
    await as(admin, request(server).delete(`/templates/scan/${id}`)).expect(200);
  });

  describe('security and limits', () => {
    // The tests above use most of the admin's 10 scans per minute (NFR-05). These tests are about other limits,
    // so they start in a fresh minute: the clock moves 61 s ahead (access tokens stay valid for 15 minutes).
    beforeAll(() => {
      const realNow = Date.now.bind(Date);
      jest.spyOn(Date, 'now').mockImplementation(() => realNow() + 61_000);
    });
    afterAll(() => jest.restoreAllMocks());

    const readyDraft = async () => {
      ocr.next = async () => FORM;
      const id = (await upload(PNG, 'form.png').expect(201)).body.data.draftId;
      expect((await waitForDraft(id)).status).toBe('ready');
      return id;
    };
    const commit = (id: string) =>
      as(admin, request(server).post(`/templates/scan/${id}/commit`)).field('name', 'x').field('category', 'y').field('html', '<p>Họ tên: [Họ tên]</p>');
    const publicFiles = async () => [
      ...(await readdir(join(process.cwd(), 'public', 'templates'))),
      ...(await readdir(join(process.cwd(), 'public', 'thumbnails')).catch(() => [])),
    ];

    it('stores a thumbnail by its bytes, never by the client name or MIME type', async () => {
      const id = await readyDraft();
      const before = await publicFiles();
      const html = Buffer.from('<script>alert(document.cookie)</script>');
      const res = await commit(id).attach('thumbnail', html, { filename: 'x.html', contentType: 'image/png' }).expect(400);
      expect(res.body.message).toMatch(/PNG, JPG, GIF or WebP/);
      expect(await publicFiles()).toEqual(before);

      // A real image sent under a misleading name is saved with the extension of what it really is
      const ok = await commit(id).attach('thumbnail', PNG, { filename: 'x.svg', contentType: 'image/svg+xml' }).expect(201);
      const t = await templates.findById(ok.body.data._id).lean();
      created.push(t!.filePath, t!.thumbnail);
      expect(t!.thumbnail).toMatch(/\.png$/);
    });

    it('rejects a non-DOCX sent to the Word upload route under a .docx MIME type', async () => {
      const res = await as(admin, request(server).post('/templates/upload'))
        .field('name', 'x')
        .field('category', 'y')
        .attach('file', Buffer.from('<html><script>alert(1)</script></html>'), {
          filename: 'x.html',
          contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        })
        .expect(400);
      expect(res.body.message).toMatch(/not a valid DOCX/);
    });

    it('removes the saved files when the template record cannot be created', async () => {
      const id = await readyDraft();
      const before = await publicFiles();
      const spy = jest.spyOn(templates, 'create').mockRejectedValueOnce(new Error('database down') as never);
      await commit(id).expect(500);
      spy.mockRestore();
      expect(await publicFiles()).toEqual(before);
      await as(admin, request(server).delete(`/templates/scan/${id}`)).expect(200);
    });

    it('answers an oversized scan in Vietnamese (FR-03)', async () => {
      const res = await upload(Buffer.alloc(20 * 1024 * 1024 + 1), 'big.pdf').expect(413);
      expect(res.body.message).toMatch(/bản scan tối đa 20 MB/);
    });

    it('does not count rejected files towards the per-minute limit', async () => {
      for (let i = 0; i < 12; i++) await upload(Buffer.from('not a scan'), 'x.pdf').expect(400);
    });

    it('caps how many OCR runs happen at the same time', async () => {
      ocr.next = ({ signal }) => new Promise((_, reject) => signal?.addEventListener('abort', () => reject(signal.reason)));
      const ids: string[] = [];
      for (let i = 0; i < 3; i++) ids.push((await upload(PNG, `p${i}.png`).expect(201)).body.data.draftId);
      const res = await upload(PNG, 'p4.png').expect(503);
      expect(res.body.message).toMatch(/đang nhận dạng nhiều file/);
      for (const id of ids) await as(admin, request(server).delete(`/templates/scan/${id}`)).expect(200);
      ocr.next = async () => FORM;
      const again = (await upload(PNG, 'p5.png').expect(201)).body.data.draftId;
      await waitForDraft(again);
      await as(admin, request(server).delete(`/templates/scan/${again}`)).expect(200);
    });
  });

  it('returns 404 for unknown or malformed draft ids', async () => {
    await as(admin, request(server).get('/templates/scan/00000000-0000-4000-8000-000000000000')).expect(404);
    await as(admin, request(server).get('/templates/scan/..%2F..%2Fpackage.json')).expect(404);
  });
});
