import { removeAccents } from '../../../common/utils/text';
import { OcrBlock, OcrPage } from './ocr.types';

export interface ScanDraftContent {
  html: string;
  // Distinct words below the confidence threshold; the review editor highlights them (never saved)
  lowConfidenceWords: string[];
  lowConfidenceCount: number;
  suggestedBlanks: string[];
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

const NATIONAL_NAME = 'cong hoa xa hoi chu nghia viet nam';
const isNationalName = (t: string) => removeAccents(t).replace(/\s+/g, ' ').includes(NATIONAL_NAME);
const isMotto = (t: string) => {
  const s = removeAccents(t);
  return s.includes('doc lap') && s.includes('tu do') && s.includes('hanh phuc');
};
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
}

function blockHtml(block: OcrBlock, ctx: Context, namer: BlankNamer): string {
  if (block.kind === 'table') {
    const grid: string[][] = Array.from({ length: block.rows }, () => []);
    for (const c of [...block.cells].sort((a, b) => a.row - b.row || a.col - b.col)) {
      const tag = c.header ? 'th' : 'td';
      const span = `${c.colSpan > 1 ? ` colspan="${c.colSpan}"` : ''}${c.rowSpan > 1 ? ` rowspan="${c.rowSpan}"` : ''}`;
      grid[c.row]?.push(`<${tag}${span}><p>${withBlanks(cleanOcr(c.text), namer)}</p></${tag}>`);
    }
    const rows = grid.filter((r) => r.length).map((r) => `<tr>${r.join('')}</tr>`);
    return rows.length ? `<table><tbody>${rows.join('')}</tbody></table>` : '';
  }

  const text = cleanOcr(block.text);
  if (isNationalName(text)) return `<p style="text-align: center"><strong>${escapeHtml(text)}</strong></p>`;
  if (isMotto(text)) return `<p style="text-align: center"><strong><u>${escapeHtml(text)}</u></strong></p>`;

  // Alignment comes from where the text sits on the page: form titles are centred there, CV names are not
  const caps = looksLikeTitle(text) && block.align !== 'right';
  const nearTop = ctx.position < Math.max(3, ctx.total * 0.4);
  if (block.kind === 'title' || (caps && nearTop && !ctx.pageHasTitle)) {
    return `<h2${alignAttr(block.align)}>${withBlanks(text, namer)}</h2>`;
  }
  if (block.kind === 'heading' || (caps && text.length <= 60)) {
    return `<h3${alignAttr(block.align)}>${withBlanks(text, namer)}</h3>`;
  }
  return `<p${alignAttr(block.align)}>${withBlanks(text, namer)}</p>`;
}

const bulletText = (b: OcrBlock) => (b.kind === 'paragraph' && BULLET_RE.test(b.text) ? b.text.replace(BULLET_RE, '') : null);

export function buildDraft(pages: OcrPage[], lowConfidence = 0.7): ScanDraftContent {
  const namer = new BlankNamer();
  const parts: string[] = [];
  for (const page of pages) {
    const pageHasTitle = page.blocks.some((b) => b.kind === 'title');
    let list: string[] = []; // consecutive bullet paragraphs become one <ul>
    const flush = () => {
      if (list.length) parts.push(`<ul>${list.join('')}</ul>`);
      list = [];
    };
    page.blocks.forEach((b, i) => {
      const item = bulletText(b);
      if (item !== null) {
        list.push(`<li><p>${withBlanks(cleanOcr(item), namer)}</p></li>`);
        return;
      }
      flush();
      const html = blockHtml(b, { position: i, total: page.blocks.length, pageHasTitle }, namer);
      if (html) parts.push(html);
    });
    flush();
  }
  const html = parts.join('');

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
    textLength,
  };
}
