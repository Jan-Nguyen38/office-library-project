import { alignOf, contentRange, dropStampLines, keptLines, lineMajorityAlign, Range, splitMerged } from './layout-rules';
import { Item, LayoutTable, Piece, withLayoutTables } from './layout-table';
import { BlockAlign, OcrBlock, OcrPage, OcrTableBlock } from './ocr.types';
import { pageSizeClasses, SizeOf } from './size-class';
import { withCentredHeader, withSignatureTable } from './vn-admin-layout';
import { isMotto, isNationalName } from './vn-admin';

export interface ScanDraftContent {
  html: string;
  // Distinct words below the confidence threshold; the review editor highlights them (never saved)
  lowConfidenceWords: string[];
  lowConfidenceCount: number;
  suggestedBlanks: string[];
  // Stamp/seal text left out of the draft (FR-L4), listed so the admin can see it and copy it back if needed
  droppedText: string[];
  // Letters and digits recognised, blanks excluded; 0 means nothing usable was read
  textLength: number;
}

const escapeHtml = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

const HAS_LETTER = /[\p{L}\p{N}]/u;
const DOTS_ONLY = /^[\s.…_-]*$/;

// Candidates for a blank, tolerant of OCR noise seen in the benchmark ([ read as | or /, ] as J, 1 or |):
//  1 exact [Label] or [....]   2 named with one noisy bracket   3 dots between noisy brackets   4 dot/underscore leaders
const BLANK_RE = new RegExp(
  [
    String.raw`\[([^\[\]\n]{1,60})\]`,
    String.raw`\[([^\[\]|\n]{1,60}?)\s?[J|](?![\p{L}])|\|([^\[\]|\n]{1,60}?)\]`,
    String.raw`[\[|/]\s*([-.…_\s]*[.…_]{2,}[-.…_\s]*)[\]J1|l]`,
    String.raw`([._…](?:\s?[._…])+)`,
  ].join('|'),
  'gu',
);

// "…" counts as three dots
const leaderWeight = (s: string) => s.replace(/\s/g, '').replace(/…/g, '...').length;

// "1. Họ và tên (viết hoa):" -> "Họ và tên"
function labelBefore(text: string): string | null {
  const t = text.trimEnd();
  if (!t.endsWith(':')) return null;
  const segment = t
    .slice(0, -1)
    .replace(/\([^)]*\)/g, ' ')
    .split(/[.;,:!?()[\]|]/)
    .pop()!
    .replace(/^\s*(?:\d+|[a-zđ]|[IVX]+)[.)]\s*/i, '')
    .trim();
  if (!HAS_LETTER.test(segment)) return null;
  const words = segment.split(/\s+/);
  const label = words.slice(-6).join(' ');
  return label.charAt(0).toUpperCase() + label.slice(1);
}

class BlankNamer {
  private readonly used = new Map<string, number>();
  private unnamed = 0;
  readonly labels: string[] = [];

  // Labels written by the author are kept as they are, even when repeated (same value everywhere)
  keep(label: string) {
    if (!this.used.has(label)) this.used.set(label, 1);
    this.labels.push(label);
    return label;
  }

  // Suggested labels are made unique so two "Địa chỉ" fields don't get filled together
  suggest(label: string | null) {
    let name = label ?? `Chỗ trống ${++this.unnamed}`;
    const n = this.used.get(name);
    if (n) {
      this.used.set(name, n + 1);
      name = `${name} ${n + 1}`;
    }
    this.used.set(name, 1);
    this.labels.push(name);
    return name;
  }
}

// Escaped HTML for one run of text, with blank candidates replaced by [Label]
function withBlanks(text: string, namer: BlankNamer): string {
  let out = '';
  let last = 0;
  let segmentStart = 0; // labels only look back to the previous blank
  for (const m of text.matchAll(BLANK_RE)) {
    const [whole, exact, noisyOpen, noisyClose, noisyDots, leader] = m;
    const before = text.slice(last, m.index);
    let label: string | null = null;

    if (exact !== undefined) {
      label = DOTS_ONLY.test(exact)
        ? namer.suggest(labelBefore(text.slice(segmentStart, m.index)))
        : namer.keep(exact.trim());
    } else if (noisyOpen !== undefined || noisyClose !== undefined) {
      const inner = (noisyOpen ?? noisyClose).trim();
      if (HAS_LETTER.test(inner)) label = namer.keep(inner);
    } else if (noisyDots !== undefined) {
      label = namer.suggest(labelBefore(text.slice(segmentStart, m.index)));
    } else if (leader !== undefined && leaderWeight(leader) >= 4) {
      label = namer.suggest(labelBefore(text.slice(segmentStart, m.index)));
    }

    if (label === null) continue; // not a blank: leave it in the text
    out += escapeHtml(before) + escapeHtml(`[${label}]`);
    last = segmentStart = m.index + whole.length;
  }
  return out + escapeHtml(text.slice(last));
}

// Short ALL-CAPS line such as "ĐƠN XIN NGHỈ PHÉP"
const looksLikeTitle = (t: string) =>
  t.length <= 100 && t.split(/\s+/).length >= 2 && /\p{Lu}/u.test(t) && t === t.toLocaleUpperCase('vi');

const alignAttr = (align: string) => (align === 'left' ? '' : ` style="text-align: ${align}"`);

// Bullet markers; OCR often reads the middle dot "·" as "." (seen on real PDFs)
const BULLET_RE = /^(?:[·•●▪◦‣*–-]|\.(?=\s+\p{Lu}))\s+/u;
// OCR punctuation noise, engine-neutral:
//  "HTML . CSS . Bootstrap": a lone dot between words is a misread middle dot (dot leaders are untouched)
//  "e- commerce": a word wrapped at its hyphen, rejoined with a space by the engine
const cleanOcr = (t: string) =>
  t.replace(/(?<=[\p{L}\p{N})]) \. (?=[\p{L}\p{N}(])/gu, ' · ').replace(/(?<=\p{L})- (?=\p{Ll})/gu, '-');

interface Context {
  position: number;
  total: number;
  // The engine marked a title on this page, so ALL-CAPS lines are section headings, not the title
  pageHasTitle: boolean;
  // Horizontal extent of the page's text (null when the engine gave no geometry); a column inside a layout table
  content: Range | null;
  // Inside a layout-table cell: header columns (agency name, signature title) are never the document title
  inCell?: boolean;
  // Alignment imposed by a Decree 30 pattern (FR-L3), over anything measured
  align?: BlockAlign;
  // FR-L5: size class of a block against the page's text of the same case (null: cannot tell)
  sizeOf?: SizeOf;
}

function tableHtml(block: OcrTableBlock, namer: BlankNamer): string {
  const grid: string[][] = Array.from({ length: block.rows }, () => []);
  for (const c of [...block.cells].sort((a, b) => a.row - b.row || a.col - b.col)) {
    const tag = c.header ? 'th' : 'td';
    const span = `${c.colSpan > 1 ? ` colspan="${c.colSpan}"` : ''}${c.rowSpan > 1 ? ` rowspan="${c.rowSpan}"` : ''}`;
    grid[c.row]?.push(`<${tag}${span}><p>${withBlanks(cleanOcr(c.text), namer)}</p></${tag}>`);
  }
  const rows = grid.filter((r) => r.length).map((r) => `<tr>${r.join('')}</tr>`);
  return rows.length ? `<table><tbody>${rows.join('')}</tbody></table>` : '';
}

// National name in bold, motto in bold and underlined, one line each when the scan has them on separate lines
const nationalLine = (l: string) =>
  isNationalName(l) ? `<strong>${escapeHtml(l)}</strong>` : isMotto(l) ? `<strong><u>${escapeHtml(l)}</u></strong>` : escapeHtml(l);

function blockHtml(block: OcrBlock, ctx: Context, namer: BlankNamer): string {
  if (block.kind === 'table') return tableHtml(block, namer);

  const text = cleanOcr(block.text);
  // FR-L1: lines the scan sets apart (headers, titles, signature blocks) stay apart; wrapped text is one run
  const runs = keptLines(block, ctx.content)?.map(cleanOcr) ?? [text];
  if (isNationalName(text) || isMotto(text)) return `<p style="text-align: center">${runs.map(nationalLine).join('<br>')}</p>`;
  const inner = runs.map((r) => withBlanks(r, namer)).join('<br>');
  // FR-L2: a block whose lines stay apart takes the alignment most of its lines have
  const align = ctx.align ?? lineMajorityAlign(block, ctx.content) ?? block.align;

  // Alignment comes from where the text sits on the page: form titles are centred there, CV names are not
  const caps = looksLikeTitle(text) && align !== 'right';
  // FR-L5: measured size raises the level; engine roles still keep a block a heading. Never inside a cell
  // (agency name, signature title) and never for right-aligned text (dates, signatures)
  const size = ctx.inCell || align === 'right' ? null : (ctx.sizeOf?.(block) ?? null);
  if (size === 'largest') return `<h1${alignAttr(align)}>${inner}</h1>`;
  if (size === 'larger' && (block.kind !== 'paragraph' || (caps && text.length <= 60))) {
    return `<h2${alignAttr(align)}>${inner}</h2>`;
  }
  const nearTop = ctx.position < Math.max(3, ctx.total * 0.4);
  // A block measured at body size is not guessed to be the title from its capitals (a section label near the top)
  if (block.kind === 'title' || (caps && nearTop && !ctx.pageHasTitle && !ctx.inCell && size !== 'body')) {
    return `<h2${alignAttr(align)}>${inner}</h2>`;
  }
  if (block.kind === 'heading' || (caps && text.length <= 60)) {
    return `<h3${alignAttr(align)}>${inner}</h3>`;
  }
  return `<p${alignAttr(align)}>${inner}</p>`;
}

// FR-L2: borderless table; each cell measures alignment and line wrapping against its own column
function layoutTableHtml(table: LayoutTable, ctx: Context, namer: BlankNamer): string {
  const rows = table.rows.map((row) => {
    const cells = row.map((cell, k) => {
      const column = table.columns[k];
      const cellCtx = { ...ctx, content: column, inCell: true, align: cell.align };
      const html = cell.blocks
        .map((b) => blockHtml({ ...b, align: alignOf({ min: b.box.x0, max: b.box.x1 }, column) }, cellCtx, namer))
        .join('');
      return `<td colwidth="${table.widths[k]}">${html || '<p></p>'}</td>`;
    });
    return `<tr>${cells.join('')}</tr>`;
  });
  return `<table class="layout"><tbody>${rows.join('')}</tbody></table>`;
}

const bulletText = (b: OcrBlock) => (b.kind === 'paragraph' && BULLET_RE.test(b.text) ? b.text.replace(BULLET_RE, '') : null);

// HTML parts of one page. Stamp text it removes is added to `dropped`.
function pageHtml(page: OcrPage, namer: BlankNamer, dropped: string[]): string[] {
  const parts: string[] = [];
  const pageHasTitle = page.blocks.some((b) => b.kind === 'title');
  let list: string[] = []; // consecutive bullet paragraphs become one <ul>
  const flush = () => {
    if (list.length) parts.push(`<ul>${list.join('')}</ul>`);
    list = [];
  };
  // FR-L4 first, so stamp text takes no part in splitting or line breaks
  const clean = dropStampLines(page.blocks);
  dropped.push(...clean.dropped);
  const content = contentRange(clean.blocks);
  const sizeOf = pageSizeClasses(clean.blocks);
  // Blocks the engine merged from several paragraphs are split (FR-L1); parts keep the block's position
  const split: Item<Piece>[] = clean.blocks.flatMap((b, i) => splitMerged(b, content).map((item) => ({ item, i })));
  // Decree 30 signature block first (FR-L3), then side-by-side blocks become layout tables (FR-L2)
  withLayoutTables(withSignatureTable(split, content), content).forEach(({ item: b, i }) => {
    const ctx = { position: i, total: clean.blocks.length, pageHasTitle, content, sizeOf };
    if (b.kind === 'layout') {
      flush();
      parts.push(layoutTableHtml(withCentredHeader(b), ctx, namer));
      return;
    }
    const item = bulletText(b);
    if (item !== null) {
      list.push(`<li><p>${withBlanks(cleanOcr(item), namer)}</p></li>`);
      return;
    }
    flush();
    const html = blockHtml(b, ctx, namer);
    if (html) parts.push(html);
  });
  flush();
  return parts;
}

export function buildDraft(pages: OcrPage[], lowConfidence = 0.7): ScanDraftContent {
  const namer = new BlankNamer();
  const droppedText: string[] = [];
  const html = pages.flatMap((page) => pageHtml(page, namer, droppedText)).join('');

  // Dot leaders and punctuation often score low and mean nothing to review
  const low = pages.flatMap((p) => p.words).filter((w) => w.confidence < lowConfidence && HAS_LETTER.test(w.text));
  const lowConfidenceWords = [...new Set(low.map((w) => w.text.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')))].filter(Boolean);

  const textLength = html
    .replace(/<[^>]+>/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/[^\p{L}\p{N}]/gu, '').length;

  return {
    html,
    lowConfidenceWords,
    lowConfidenceCount: low.length,
    suggestedBlanks: [...new Set(namer.labels)],
    droppedText,
    textLength,
  };
}
