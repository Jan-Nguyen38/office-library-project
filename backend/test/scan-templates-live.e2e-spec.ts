import request from 'supertest';
import { getModelToken } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { readFileSync } from 'fs';
import { rm } from 'fs/promises';
import { basename, join } from 'path';
import { ADMIN_EMAIL, FRONTEND_URL, createTestApp, identity, signIn } from './helpers/test-app';
import { Template } from '../src/modules/templates/schemas/template.schema';

// Whole scan flow over HTTP against the real OCR service configured in backend/.env (uses OCR quota).
// Skipped unless a file is given:  OCR_LIVE_FILE=/path/to/scan.pdf npm run test:e2e -- scan-templates-live
const file = process.env.OCR_LIVE_FILE;

(file ? describe : describe.skip)('Templates from scans, live OCR (e2e)', () => {
  let server: any;
  let close: (() => Promise<void>) | undefined;
  let templates: Model<Template>;
  let admin: string;
  const created: string[] = [];

  beforeAll(async () => {
    const t = await createTestApp();
    server = t.server;
    close = t.close;
    templates = t.app.get(getModelToken(Template.name));
    admin = (await signIn(server, t.google, identity(ADMIN_EMAIL))).access;
  });

  afterAll(async () => {
    for (const f of created) await rm(join(process.cwd(), 'public', f), { force: true });
    await close?.();
  });

  const as = (req: request.Test) => req.set('Origin', FRONTEND_URL).set('Cookie', `access_token=${admin}`);

  it('uploads, recognises, serves the source, commits and reads back the template', async () => {
    const enabled = await as(request(server).get('/templates/scan/enabled')).expect(200);
    expect(enabled.body.data).toEqual({ enabled: true });

    const t0 = Date.now();
    const start = await as(request(server).post('/templates/scan')).attach('file', readFileSync(file!), basename(file!)).expect(201);
    const id = start.body.data.draftId;
    let draft = start.body.data;
    const progress: string[] = [];
    while (draft.status === 'processing' && Date.now() - t0 < 120_000) {
      await new Promise((r) => setTimeout(r, 1000));
      draft = (await as(request(server).get(`/templates/scan/${id}`)).expect(200)).body.data;
      progress.push(`${draft.processedPages}/${draft.pageCount}`);
    }
    const seconds = ((Date.now() - t0) / 1000).toFixed(1);
    expect(draft.error).toBeUndefined();
    expect(draft.status).toBe('ready');

    const source = await as(request(server).get(`/templates/scan/${id}/source`)).expect(200);
    expect(source.headers['content-type']).toBe(draft.mimeType);
    expect(source.headers['content-security-policy']).toBeUndefined();
    expect(source.headers['x-content-type-options']).toBe('nosniff');
    expect(source.headers['content-disposition']).toMatch(/^inline/);

    const commit = await as(request(server).post(`/templates/scan/${id}/commit`))
      .field('name', 'Live OCR check')
      .field('category', 'Test')
      .field('html', draft.result.html)
      .expect(201);
    const t = await templates.findById(commit.body.data._id).lean();
    created.push(t!.filePath, ...(t!.thumbnail ? [t!.thumbnail] : []));
    const content = await as(request(server).get(`/templates/${String(t!._id)}/content`)).expect(200);
    await as(request(server).get(`/templates/scan/${id}`)).expect(404);

    const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    console.log([
      `file: ${basename(file!)} (${draft.mimeType}, ${draft.pageCount} pages)`,
      `ready after ${seconds}s, progress polls: ${progress.join(' ')}`,
      `fileName as stored: ${draft.fileName}`,
      `blocks: ${(draft.result.html.match(/<(h2|h3|p|li|table)\b/g) ?? []).length}, tables: ${(draft.result.html.match(/<table/g) ?? []).length}, lists: ${(draft.result.html.match(/<ul/g) ?? []).length}`,
      `low confidence: ${draft.result.lowConfidenceCount} ${JSON.stringify(draft.result.lowConfidenceWords)}`,
      `blanks: ${JSON.stringify(draft.result.suggestedBlanks)}`,
      `draft text chars: ${text(draft.result.html).length}, template content chars after .docx round trip: ${text(content.body.data.html).length}`,
    ].join('\n'));
  });
});
