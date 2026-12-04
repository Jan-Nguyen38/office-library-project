import { BlockAlign, Box, OcrBlock, OcrLine, OcrPage, OcrTableCell, OcrTextBlock } from './ocr.types';

// Subset of Azure Document Intelligence "prebuilt-layout" analyzeResult (API 2024-11-30) that we read.
// https://learn.microsoft.com/azure/ai-services/document-intelligence/prebuilt/layout
export interface AzureSpan { offset: number; length: number }
export interface AzureRegion { pageNumber: number; polygon?: number[] }
export interface AzureAnalyzeResult {
  pages: Array<{
    pageNumber: number;
    // Page size in `unit`: "pixel" for images, "inch" for PDFs
    unit?: string;
    width?: number;
    height?: number;
    words?: Array<{ content: string; confidence: number; span: AzureSpan }>;
    lines?: Array<{ content: string; polygon?: number[]; spans: AzureSpan[] }>;
  }>;
  paragraphs?: Array<{ content: string; role?: string; spans: AzureSpan[]; boundingRegions?: AzureRegion[] }>;
  tables?: Array<{
    rowCount: number;
    columnCount: number;
    spans: AzureSpan[];
    boundingRegions?: AzureRegion[];
    cells: Array<{
      rowIndex: number;
      columnIndex: number;
      rowSpan?: number;
      columnSpan?: number;
      kind?: string;
      content: string;
      spans?: AzureSpan[];
    }>;
  }>;
  // Returned without add-ons, with isHandwritten only (the styleFont add-on adds fonts and colours)
  styles?: Array<{ isHandwritten?: boolean; confidence?: number; spans: AzureSpan[] }>;
}

// Roles that are not part of the form's content
const SKIPPED_ROLES = new Set(['pageNumber']);

// Signatures and handwritten notes are not part of a template. Measured on a signed form: the signature
// stroke came back as the word "w" with isHandwritten at confidence 0.8, printed text was never flagged.
const HANDWRITING_MIN_CONFIDENCE = 0.8;

const handwrittenRanges = (result: AzureAnalyzeResult): AzureSpan[] =>
  (result.styles ?? [])
    .filter((s) => s.isHandwritten && (s.confidence ?? 0) >= HANDWRITING_MIN_CONFIDENCE)
    .flatMap((s) => s.spans);

const inRanges = (offset: number, ranges: AzureSpan[]) =>
  ranges.some((r) => offset >= r.offset && offset < r.offset + r.length);

// Drops handwritten characters from a paragraph or cell. Offsets are UTF-16 code units (the engine asks for
// stringIndexType=utf16CodeUnit). When the text does not map 1:1 onto one span, it is kept as is: losing
// printed text would be worse than leaving a stray stroke for the admin to delete.
function withoutHandwriting(content: string, spans: AzureSpan[] | undefined, ranges: AzureSpan[]): string {
  if (!ranges.length || spans?.length !== 1 || content.length !== spans[0].length) return content;
  const base = spans[0].offset;
  let out = '';
  for (let i = 0; i < content.length; i++) if (!inRanges(base + i, ranges)) out += content[i];
  return out === content ? content : out.replace(/[ \t]{2,}/g, ' ');
}

// Checkboxes come back as :selected: / :unselected: inside the text
const cleanText = (s: string) =>
  s
    .replace(/:unselected:/g, '☐')
    .replace(/:selected:/g, '☑')
    // "e-\ncommerce" wrapped at the hyphen: keep the word whole
    .replace(/(\p{L})-[ \t]*\n\s*(?=\p{L})/gu, '$1-')
    .replace(/\s*\n\s*/g, ' ')
    .trim();

const inside = (span: AzureSpan, outer: AzureSpan[]) =>
  outer.some((o) => span.offset >= o.offset && span.offset + span.length <= o.offset + o.length);

const xRange = (polygon?: number[]) => {
  if (!polygon?.length) return null;
  const xs = polygon.filter((_, i) => i % 2 === 0);
  return { min: Math.min(...xs), max: Math.max(...xs) };
};

// Alignment from where the text sits inside the page's content box (scans have uneven margins)
function alignOf(x: { min: number; max: number } | null, box: { min: number; max: number } | null): BlockAlign {
  if (!x || !box) return 'left';
  const width = box.max - box.min;
  if (width <= 0) return 'left';
  const left = x.min - box.min;
  const right = box.max - x.max;
  if (x.max - x.min > 0.85 * width) return 'left'; // full-width line: alignment can't be told
  if (Math.abs(left - right) < 0.08 * width && left > 0.05 * width) return 'center';
  if (right < 0.05 * width && left > 0.3 * width) return 'right';
  return 'left';
}

// ---------- geometry (engine-neutral boxes, spec scan-layout-fidelity §6) ----------

type Range = { min: number; max: number };
type Frame = { width: number; height: number };
type Paragraph = NonNullable<AzureAnalyzeResult['paragraphs']>[number];
type Table = NonNullable<AzureAnalyzeResult['tables']>[number];
interface PageLine { line: OcrLine; spans: AzureSpan[] }

const round4 = (n: number) => Math.round(n * 10_000) / 10_000 + 0; // + 0 turns -0 into 0

// Page sizes in the result's own unit. Without both sides no box can be normalised, so geometry is skipped.
function pageFrames(result: AzureAnalyzeResult): Map<number, Frame> {
  const frames = new Map<number, Frame>();
  for (const p of result.pages) {
    if (p.width && p.height && p.width > 0 && p.height > 0) frames.set(p.pageNumber, { width: p.width, height: p.height });
  }
  return frames;
}

// Polygon (x/y pairs, clockwise from the text's top-left corner) -> box normalised to the page.
// The angle uses raw units, where both axes share the same scale.
export function toBox(polygon: number[] | undefined, frame: Frame | undefined): Box | undefined {
  if (!frame || !polygon || polygon.length < 8) return undefined;
  const xs = polygon.filter((_, i) => i % 2 === 0);
  const ys = polygon.filter((_, i) => i % 2 === 1);
  const angle = (Math.atan2(polygon[3] - polygon[1], polygon[2] - polygon[0]) * 180) / Math.PI;
  return {
    x0: round4(Math.min(...xs) / frame.width),
    y0: round4(Math.min(...ys) / frame.height),
    x1: round4(Math.max(...xs) / frame.width),
    y1: round4(Math.max(...ys) / frame.height),
    angle: Math.round(angle * 10) / 10 + 0,
  };
}

// Text lines per page, with handwriting removed the same way as in paragraphs (a lone signature stroke disappears)
function pageLines(result: AzureAnalyzeResult, frames: Map<number, Frame>, handwritten: AzureSpan[]) {
  const byPage = new Map<number, PageLine[]>();
  for (const pg of result.pages) {
    const frame = frames.get(pg.pageNumber);
    if (!frame) continue;
    byPage.set(pg.pageNumber, (pg.lines ?? []).flatMap((l) => {
      const text = cleanText(withoutHandwriting(l.content, l.spans, handwritten));
      const box = toBox(l.polygon, frame);
      return text && box ? [{ line: { text, box }, spans: l.spans }] : [];
    }));
  }
  return byPage;
}

// ---------- blocks ----------

interface Context {
  handwritten: AzureSpan[];
  frames: Map<number, Frame>;
  lines: Map<number, PageLine[]>;
  contentBoxes: Map<number, Range>;
}

type Placed = { page: number; offset: number; block: OcrBlock };

// Content box per page, from every paragraph's horizontal extent
function contentBoxes(paragraphs: Paragraph[]): Map<number, Range> {
  const boxes = new Map<number, Range>();
  for (const p of paragraphs) {
    const r = p.boundingRegions?.[0];
    const x = xRange(r?.polygon);
    if (!r || !x) continue;
    const b = boxes.get(r.pageNumber);
    boxes.set(r.pageNumber, b ? { min: Math.min(b.min, x.min), max: Math.max(b.max, x.max) } : x);
  }
  return boxes;
}

function textBlock(p: Paragraph, ctx: Context): Placed | null {
  const text = cleanText(withoutHandwriting(p.content, p.spans, ctx.handwritten));
  if (!text) return null;
  const r = p.boundingRegions?.[0];
  const page = r?.pageNumber ?? 1;
  const kind = p.role === 'title' ? 'title' : p.role === 'sectionHeading' ? 'heading' : 'paragraph';
  const block: OcrTextBlock = { kind, text, align: alignOf(xRange(r?.polygon), ctx.contentBoxes.get(page) ?? null) };
  const box = toBox(r?.polygon, ctx.frames.get(page));
  if (box) {
    block.box = box;
    // Lines are matched by text position, which stays exact on skewed scans where boxes overlap
    block.lines = (ctx.lines.get(page) ?? []).filter((l) => l.spans.every((s) => inside(s, p.spans))).map((l) => l.line);
  }
  return { page, offset: p.spans[0]?.offset ?? 0, block };
}

function tableBlock(t: Table, ctx: Context): Placed {
  const cells: OcrTableCell[] = t.cells.map((c) => ({
    row: c.rowIndex,
    col: c.columnIndex,
    rowSpan: c.rowSpan ?? 1,
    colSpan: c.columnSpan ?? 1,
    header: c.kind === 'columnHeader',
    text: cleanText(withoutHandwriting(c.content, c.spans, ctx.handwritten)),
  }));
  const r = t.boundingRegions?.[0];
  const page = r?.pageNumber ?? 1;
  const box = toBox(r?.polygon, ctx.frames.get(page));
  return {
    page,
    offset: t.spans[0]?.offset ?? 0,
    block: { kind: 'table', rows: t.rowCount, cols: t.columnCount, cells, ...(box ? { box } : {}) },
  };
}

export function azureLayoutToPages(result: AzureAnalyzeResult, pageOffset = 0): OcrPage[] {
  const tables = result.tables ?? [];
  const handwritten = handwrittenRanges(result);
  const tableSpans = tables.flatMap((t) => t.spans);
  const paragraphs = (result.paragraphs ?? []).filter(
    (p) => !SKIPPED_ROLES.has(p.role ?? '') && !p.spans.some((s) => inside(s, tableSpans)),
  );
  const frames = pageFrames(result);
  const ctx: Context = { handwritten, frames, lines: pageLines(result, frames, handwritten), contentBoxes: contentBoxes(paragraphs) };

  const placed: Placed[] = [
    ...paragraphs.map((p) => textBlock(p, ctx)).filter((x): x is Placed => x !== null),
    ...tables.map((t) => tableBlock(t, ctx)),
  ];
  // Offsets follow Azure's reading order of the whole document
  placed.sort((a, b) => a.offset - b.offset);

  return result.pages.map((pg) => ({
    index: pageOffset + pg.pageNumber,
    blocks: placed.filter((x) => x.page === pg.pageNumber).map((x) => x.block),
    words: (pg.words ?? [])
      .filter((w) => !inRanges(w.span.offset, handwritten))
      .map((w) => ({ text: w.content, confidence: w.confidence })),
  }));
}
