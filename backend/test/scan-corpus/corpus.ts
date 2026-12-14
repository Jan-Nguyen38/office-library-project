// Scan corpus scoring (spec .scratch/scan-layout-fidelity §4). Shared by the Jest suite and the scripts.
import { existsSync, readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { sanitizeContent } from '../../src/common/utils/sanitize-html';
import { AnalyzeChunk, pagesFromChunks } from '../../src/modules/templates/scan/azure-layout.engine';
import { buildDraft } from '../../src/modules/templates/scan/ocr-post-processor';

export const FIXTURES = join(process.cwd(), 'test', 'fixtures', 'scan');
export const BASELINE = join(FIXTURES, 'baseline.json');

export type Align = 'left' | 'center' | 'right';
export type SizeClass = 'smaller' | 'body' | 'larger' | 'largest';

export interface Block {
  tag: string;
  text: string;
  align: Align;
  lines: number;
  table?: { index: number; layout: boolean; row: number; col: number };
}

export interface ExpectedBlock {
  anchor: string;
  align?: Align;
  lines?: number;
  size?: SizeClass;
  row?: string;
  column?: number;
}

export interface Expected {
  blocks: ExpectedBlock[];
  absent?: Array<{ block: string } | { contains: string }>;
}

export const PROPS = ['presence', 'align', 'lines', 'size', 'column', 'absent'] as const;
export type Prop = (typeof PROPS)[number];
export type Tally = Record<Prop, { hit: number; total: number }>;
export interface SampleScore { tally: Tally; cer: number }

// ---------- HTML -> blocks ----------

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", nbsp: ' ' };
const decode = (s: string) => s.replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_, e: string) => ENTITIES[e]);
const BLOCK_TAGS = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li']);

const alignOf = (attrs: string): Align | undefined => {
  const m = attrs.match(/text-align:\s*(left|center|right|justify)/);
  if (!m) return undefined;
  return m[1] === 'justify' ? 'left' : (m[1] as Align); // OCR cannot tell justified text from left-aligned
};

// Flat list of text blocks in document order. Handles only the HTML our pipeline and mammoth produce.
export function parseBlocks(html: string): Block[] {
  const blocks: Block[] = [];
  let open: (Block & { closeTag: string }) | null = null;
  let tableIndex = -1;
  let table: Block['table'] | undefined;
  let cellAlign: Align | undefined;
  const finish = () => {
    if (open && open.text.trim()) {
      const { closeTag: _closeTag, ...b } = open;
      blocks.push({ ...b, text: normalise(b.text) });
    }
    open = null;
  };

  for (const m of html.matchAll(/<(\/?)([a-zA-Z0-9]+)([^>]*)>|([^<]+)/g)) {
    const [, closing, rawTag, attrs = '', text] = m;
    if (text !== undefined) {
      if (open) open.text += decode(text);
      continue;
    }
    const tag = rawTag.toLowerCase();
    if (!closing && tag === 'table') {
      table = { index: ++tableIndex, layout: /class="[^"]*\blayout\b/.test(attrs), row: -1, col: -1 };
    } else if (closing && tag === 'table') {
      table = undefined;
    } else if (!closing && tag === 'tr' && table) {
      table = { ...table, row: table.row + 1, col: -1 };
    } else if (!closing && (tag === 'td' || tag === 'th') && table) {
      table = { ...table, col: table.col + 1 };
      cellAlign = alignOf(attrs);
    } else if (!closing && BLOCK_TAGS.has(tag)) {
      finish();
      open = { tag, text: '', align: alignOf(attrs) ?? (table ? cellAlign : undefined) ?? 'left', lines: 1, table, closeTag: tag };
    } else if (!closing && tag === 'br' && open) {
      open.lines++;
      open.text += ' ';
    } else if (closing && open && (tag === open.closeTag || tag === 'td' || tag === 'th')) {
      finish();
    } else if (!closing && (tag === 'ul' || tag === 'ol')) {
      finish(); // nested list inside an <li>: the text so far is its own block
    }
  }
  finish();
  return blocks;
}

// ---------- text helpers ----------

export const normalise = (s: string) =>
  s.normalize('NFC').replace(/[–—]/g, '-').replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim();

// Blank labels are renamed by the pipeline ("[..]" -> "[Chỗ trống 1]"), so they are left out of matching and CER
export const withoutBlanks = (s: string) => normalise(s.replace(/\[[^\]]*\]/g, ' '));

export const sizeOfTag = (tag: string): SizeClass => (tag === 'h1' ? 'largest' : tag === 'h2' ? 'larger' : 'body');

// First words of the block's own text (blanks removed), long enough to be distinctive
export function anchorOf(text: string): string | null {
  const words = withoutBlanks(text).split(' ').filter(Boolean);
  let anchor = '';
  for (const w of words.slice(0, 6)) {
    anchor = anchor ? `${anchor} ${w}` : w;
    if (anchor.length >= 16) break;
  }
  return anchor.length >= 6 ? anchor : null;
}

export function cer(reference: string, hypothesis: string): number {
  const a = Array.from(withoutBlanks(reference)); // NFC Vietnamese letters are single code points
  const b = Array.from(withoutBlanks(hypothesis));
  if (!a.length) return b.length ? 1 : 0;
  let prev = Int32Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = new Int32Array(b.length + 1);
    cur[0] = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return Math.round((prev[b.length] / a.length) * 10_000) / 10_000;
}

// ---------- scoring ----------

const emptyTally = (): Tally =>
  Object.fromEntries(PROPS.map((p) => [p, { hit: 0, total: 0 }])) as Tally;

function matchBlocks(expected: ExpectedBlock[], draft: Block[]): Array<Block | undefined> {
  const used = new Set<number>();
  let cursor = 0;
  return expected.map((e) => {
    const fits = (b: Block, i: number) => !used.has(i) && withoutBlanks(b.text).includes(e.anchor);
    let idx = draft.findIndex((b, i) => i >= cursor && fits(b, i));
    if (idx < 0) idx = draft.findIndex(fits);
    if (idx < 0) return undefined;
    used.add(idx);
    cursor = idx + 1;
    return draft[idx];
  });
}

function sameRow(a?: Block['table'], b?: Block['table']) {
  return !!a && !!b && a.layout && b.layout && a.index === b.index && a.row === b.row;
}

export function scoreDraft(html: string, expected: Expected, reference: string): SampleScore {
  const draft = parseBlocks(html);
  const matched = matchBlocks(expected.blocks, draft);
  const tally = emptyTally();
  const count = (prop: Prop, ok: boolean) => {
    tally[prop].total++;
    if (ok) tally[prop].hit++;
  };

  expected.blocks.forEach((e, i) => {
    const b = matched[i];
    count('presence', !!b);
    if (e.align) count('align', b?.align === e.align);
    if (e.lines) count('lines', b?.lines === e.lines);
    if (e.size) count('size', !!b && sizeOfTag(b.tag) === e.size);
    if (e.row !== undefined && e.column !== undefined) {
      const peers = expected.blocks.map((p, j) => (p.row === e.row && j !== i ? matched[j] : undefined)).filter(Boolean);
      const inPlace = !!b?.table?.layout && b.table.col + 1 === e.column;
      count('column', inPlace && peers.every((p) => sameRow(b?.table, p?.table)));
    }
  });

  const fullText = draft.map((b) => b.text).join(' ');
  for (const a of expected.absent ?? []) {
    const present =
      'block' in a
        ? draft.some((b) => normalise(b.text) === normalise(a.block))
        : normalise(fullText).includes(normalise(a.contains));
    count('absent', !present);
  }

  return { tally, cer: cer(reference, draft.map((b) => b.text).join('\n')) };
}

// ---------- fixtures ----------

export interface Sample {
  id: string;
  chunks: AnalyzeChunk[];
  expected: Expected;
  reference: string;
}

export function loadSamples(): Sample[] {
  return readdirSync(FIXTURES, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(FIXTURES, d.name, 'analyze.json')))
    .map((d) => d.name)
    .sort()
    .map((id) => {
      const dir = join(FIXTURES, id);
      const read = (f: string) => readFileSync(join(dir, f), 'utf8');
      return {
        id,
        chunks: (JSON.parse(read('analyze.json')) as { chunks: AnalyzeChunk[] }).chunks,
        expected: JSON.parse(read('expected.json')) as Expected,
        reference: read('gt.txt'),
      };
    });
}

// The draft HTML exactly as the API returns it (ScanDraftsService: buildDraft, then sanitizeContent)
export const draftHtml = (chunks: AnalyzeChunk[]) => sanitizeContent(buildDraft(pagesFromChunks(chunks)).html);

export const scoreSample = (s: Sample) => scoreDraft(draftHtml(s.chunks), s.expected, s.reference);

export type Baseline = Record<string, SampleScore>;

// Differences that make the suite fail: a lower hit count, a changed total, or a higher CER
export function regressions(current: Baseline, baseline: Baseline): string[] {
  const out: string[] = [];
  for (const [id, now] of Object.entries(current)) {
    const was = baseline[id];
    if (!was) {
      out.push(`${id}: not in baseline.json (run npm run scan:baseline)`);
      continue;
    }
    for (const p of PROPS) {
      if (now.tally[p].total !== was.tally[p].total) out.push(`${id}.${p}: total ${was.tally[p].total} -> ${now.tally[p].total} (expected.json changed; run npm run scan:baseline)`);
      else if (now.tally[p].hit < was.tally[p].hit) out.push(`${id}.${p}: ${was.tally[p].hit} -> ${now.tally[p].hit}/${now.tally[p].total}`);
    }
    if (now.cer > was.cer + 1e-4) out.push(`${id}.cer: ${was.cer} -> ${now.cer}`);
  }
  for (const id of Object.keys(baseline)) if (!current[id]) out.push(`${id}: in baseline.json but its fixture is gone`);
  return out;
}
