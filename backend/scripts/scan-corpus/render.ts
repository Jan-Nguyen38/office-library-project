// Renders the seed templates into scan-like test inputs (spec .scratch/scan-layout-fidelity §4.1).
//   npx ts-node --transpile-only scripts/scan-corpus/render.ts [id ...]
// For each backend/public/templates/<id>.docx, and each synthetic scripts/scan-corpus/sources/<id>.html (samples
// that the seed templates do not cover, such as a size hierarchy for FR-L5), it writes to storage/scan-corpus/ (git-ignored):
//   pages/<id>.clean.p<N>.png   A4 page at 240 DPI, laid out with the editor's .paper styles
//   pages/<id>.scan.p<N>.jpg    the same page degraded like an office scan (ocrbench/degrade.py)
//   inputs/<id>-clean.pdf, inputs/<id>-scan.pdf   image-only PDFs, the files sent to OCR
import { mkdir, readdir, readFile, writeFile } from 'fs/promises';
import { basename, join } from 'path';
import { PDFDocument } from 'pdf-lib';
import { docxToHtml } from '../../src/modules/templates/docx-to-html';
import { Cdp } from './cdp';

const TEMPLATES = join(process.cwd(), 'public', 'templates');
const SOURCES = join(process.cwd(), 'scripts', 'scan-corpus', 'sources');
const OUT = join(process.cwd(), 'storage', 'scan-corpus');
const SCALE = 2.5; // 96 CSS px/in x 2.5 = 240 DPI
const CLEAN_DPI = 96 * SCALE;
const SCAN_DPI = CLEAN_DPI * 0.8; // degrade() scales to 80%
const SEED_TEMPLATE = /^[a-z0-9-]+\.docx$/; // seed files have readable names; uploads are UUIDs

// Same look as frontend/src/app/globals.css (.paper), one fixed-height box per A4 page
const PAGE_CSS = `
  * { box-sizing: border-box; }
  body { margin: 0; background: #fff; }
  .page { width: 210mm; height: 297mm; padding: 20mm 20mm 20mm 30mm; background: #fff; overflow: hidden;
    font-family: 'Times New Roman', serif; font-size: 13pt; line-height: 1.25; color: #000; }
  .content { height: 100%; overflow: hidden; }
  p { margin: 0 0 6pt; }
  h1 { font-size: 16pt; margin: 12pt 0 6pt; }
  h2 { font-size: 14pt; margin: 12pt 0 6pt; }
  h3 { font-size: 13pt; margin: 10pt 0 6pt; }
  ul, ol { margin: 0 0 6pt; padding-left: 24pt; }
  li p { margin: 0 0 3pt; }
  td p, th p { margin: 0; }
  table { border-collapse: collapse; width: 100%; }
  td, th { border: 1px solid #000; padding: 4px 8px; }
  #src { display: none; }
`;

// Runs in the page. paginate() moves top-level blocks into A4 boxes; degrade() is ocrbench/degrade.py on a canvas.
const PAGE_SCRIPT = `
  function paginate() {
    const src = document.getElementById('src');
    const pages = document.getElementById('pages');
    const newPage = () => {
      const page = document.createElement('div'); page.className = 'page';
      const content = document.createElement('div'); content.className = 'content';
      page.appendChild(content); pages.appendChild(page); return content;
    };
    let content = newPage();
    for (const node of [...src.children]) {
      content.appendChild(node);
      if (content.scrollHeight > content.clientHeight && content.children.length > 1) {
        content = newPage(); content.appendChild(node);
      }
    }
    return [...pages.children].map((p) => { const r = p.getBoundingClientRect(); return { x: r.x, y: r.y + scrollY, width: r.width, height: r.height }; });
  }
  async function degrade(pngBase64, seed) {
    let s = seed >>> 0;
    const rnd = () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const gauss = () => Math.sqrt(-2 * Math.log(rnd() || 1e-9)) * Math.cos(2 * Math.PI * rnd());
    const img = new Image(); img.src = 'data:image/png;base64,' + pngBase64; await img.decode();
    const w = Math.round(img.width * 0.8), h = Math.round(img.height * 0.8);
    const angle = [-1.2, -0.8, 0.8, 1.2][Math.floor(rnd() * 4)] * Math.PI / 180;
    const cw = Math.ceil(w * Math.abs(Math.cos(angle)) + h * Math.abs(Math.sin(angle)));
    const ch = Math.ceil(w * Math.abs(Math.sin(angle)) + h * Math.abs(Math.cos(angle)));
    const c = document.createElement('canvas'); c.width = cw; c.height = ch;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cw, ch);
    ctx.translate(cw / 2, ch / 2); ctx.rotate(angle);
    ctx.filter = 'grayscale(1) blur(0.9px)';
    ctx.drawImage(img, -w / 2, -h / 2, w, h);
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.filter = 'none';
    const data = ctx.getImageData(0, 0, cw, ch); const a = data.data;
    for (let i = 0; i < a.length; i += 4) {
      const v = Math.max(0, Math.min(255, a[i] * 0.85 + 25 + gauss() * 12)); // greyish paper + sensor noise
      a[i] = a[i + 1] = a[i + 2] = v;
    }
    ctx.putImageData(data, 0, 0);
    return c.toDataURL('image/jpeg', 0.6).split(',')[1];
  }
`;

interface Rect { x: number; y: number; width: number; height: number }

async function imagePdf(images: Buffer[], kind: 'png' | 'jpg', dpi: number): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  for (const bytes of images) {
    const img = kind === 'png' ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes);
    const w = (img.width * 72) / dpi;
    const h = (img.height * 72) / dpi;
    pdf.addPage([w, h]).drawImage(img, { x: 0, y: 0, width: w, height: h });
  }
  return pdf.save();
}

// Small string hash so each page gets its own reproducible noise and rotation
const seedOf = (s: string) => [...s].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 42);

async function renderTemplate(cdp: Cdp, session: string, id: string, body: string) {
  const html = `<!doctype html><meta charset="utf-8"><style>${PAGE_CSS}</style><script>${PAGE_SCRIPT}</script><div id="pages"></div><div id="src">${body}</div>`;
  const { frameTree } = await cdp.send<{ frameTree: { frame: { id: string } } }>('Page.getFrameTree', {}, session);
  await cdp.send('Page.setDocumentContent', { frameId: frameTree.frame.id, html }, session);
  const rects = await cdp.evaluate<Rect[]>(session, 'document.fonts.ready.then(() => paginate())');

  const clean: Buffer[] = [];
  const scan: Buffer[] = [];
  for (const [i, clip] of rects.entries()) {
    const { data } = await cdp.send<{ data: string }>(
      'Page.captureScreenshot',
      { format: 'png', clip: { ...clip, scale: 1 }, captureBeyondViewport: true },
      session,
    );
    const degraded = await cdp.evaluate<string>(session, `degrade(${JSON.stringify(data)}, ${seedOf(`${id}#${i}`)})`);
    clean.push(Buffer.from(data, 'base64'));
    scan.push(Buffer.from(degraded, 'base64'));
    await writeFile(join(OUT, 'pages', `${id}.clean.p${i + 1}.png`), clean[i]);
    await writeFile(join(OUT, 'pages', `${id}.scan.p${i + 1}.jpg`), scan[i]);
  }
  await writeFile(join(OUT, 'inputs', `${id}-clean.pdf`), await imagePdf(clean, 'png', CLEAN_DPI));
  await writeFile(join(OUT, 'inputs', `${id}-scan.pdf`), await imagePdf(scan, 'jpg', SCAN_DPI));
  console.log(`${id}: ${rects.length} page(s)`);
}

async function main() {
  await mkdir(join(OUT, 'pages'), { recursive: true });
  await mkdir(join(OUT, 'inputs'), { recursive: true });
  const only = new Set(process.argv.slice(2));
  const wanted = (id: string) => !only.size || only.has(id);
  const templates = (await readdir(TEMPLATES)).filter((f) => SEED_TEMPLATE.test(f) && wanted(basename(f, '.docx'))).sort();
  const sources = (await readdir(SOURCES)).filter((f) => f.endsWith('.html') && wanted(basename(f, '.html'))).sort();
  const cdp = await Cdp.launch();
  try {
    const session = await cdp.newPage();
    await cdp.send('Page.enable', {}, session);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 794, height: 1123, deviceScaleFactor: SCALE, mobile: false }, session);
    for (const f of templates) await renderTemplate(cdp, session, basename(f, '.docx'), await docxToHtml(await readFile(join(TEMPLATES, f))));
    for (const f of sources) await renderTemplate(cdp, session, basename(f, '.html'), await readFile(join(SOURCES, f), 'utf8'));
  } finally {
    await cdp.close();
  }
}

main().catch((err: unknown) => {
  console.error(err);
  process.exitCode = 1;
});
