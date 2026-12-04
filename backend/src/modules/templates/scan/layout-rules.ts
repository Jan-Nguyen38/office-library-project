// Engine-neutral layout rules (spec .scratch/scan-layout-fidelity §3, §5). They read only OcrBlock geometry,
// use thresholds relative to the page, and leave a block untouched when they are not sure.
import { BlockAlign, Box, hasGeometry, OcrBlock, OcrLine, OcrTextBlock } from './ocr.types';
import { isMotto, isNationalName } from './vn-admin';

export interface Range { min: number; max: number }
type GeoBlock = OcrTextBlock & { box: Box; lines: OcrLine[] };

// FR-L1: a wrapped paragraph's lines share the left edge, and every line but the last reaches the right side
const SAME_EDGE = 0.02; // of the content width
const REACHES_RIGHT = 0.15; // of the content width
// FR-L1 split on an alignment change only when the two lines' centres are this far apart (of the content width).
// Lines centred in a column (a signature block near the right margin) read as "right" and "left" against the
// page while sharing one centre; a centred heading and a right-aligned date do not.
const CENTRE_SHIFT = 0.1;

// Alignment from where the text sits inside the page's content box (scans have uneven margins)
export function alignOf(x: Range | null, box: Range | null): BlockAlign {
  return alignOrNull(x, box) ?? 'left';
}

// Same as alignOf, but null for a full-width line, whose alignment cannot be told
function alignOrNull(x: Range | null, box: Range | null): BlockAlign | null {
  if (!x || !box) return 'left';
  const width = box.max - box.min;
  if (width <= 0) return 'left';
  const left = x.min - box.min;
  const right = box.max - x.max;
  if (x.max - x.min > 0.85 * width) return null;
  if (Math.abs(left - right) < 0.08 * width && left > 0.05 * width) return 'center';
  if (right < 0.05 * width && left > 0.3 * width) return 'right';
  return 'left';
}

const xOf = (l: OcrLine): Range => ({ min: l.box.x0, max: l.box.x1 });
// Has letters and they are all capitals ("BIÊN BẢN CUỘC HỌP", "[TÊN CÔNG TY]")
const isCaps = (t: string) => /\p{Lu}/u.test(t) && t === t.toLocaleUpperCase('vi');
const squash = (s: string) => s.replace(/\s+/g, ' ').trim();

// Horizontal extent of the page's content. Tables count: they usually span the full text width, and leaving
// them out made a centred title the widest text, hence "right-aligned" (seen on bao-cao-cong-viec-tuan)
export function contentRange(blocks: OcrBlock[]): Range | null {
  const boxes = blocks.flatMap((b) => (b.box ? [b.box] : []));
  if (!boxes.length) return null;
  return { min: Math.min(...boxes.map((b) => b.x0)), max: Math.max(...boxes.map((b) => b.x1)) };
}

// True when the lines are one paragraph that the page width wrapped, so they must be joined, not broken
export function isWrapped(lines: OcrLine[], content: Range): boolean {
  if (lines.length < 2) return true;
  const width = content.max - content.min;
  const left = lines[0].box.x0;
  const sameLeft = lines.every((l) => Math.abs(l.box.x0 - left) <= SAME_EDGE * width);
  const reachRight = lines.slice(0, -1).every((l) => l.box.x1 >= content.max - REACHES_RIGHT * width);
  return sameLeft && reachRight;
}

// A new paragraph starts between two lines when
//  - the alignment changes (a centred heading followed by a right-aligned date), or
//  - in a block the engine marked as a title or heading, a line in capitals is followed by one that is not
//    (title over its subtitle, "HIỆU TRƯỞNG…" over "Căn cứ…"). The national name and motto stay together.
// Line height is NOT used: measured on the corpus, same-size lines differ by up to 1.17x (capitals with
// stacked diacritics) and much more on skewed scans, as much as a 16pt title over 13pt text.
function startsNewPart(prev: OcrLine, next: OcrLine, content: Range, titleLike: boolean): boolean {
  // In a two-column header the national name touches the right margin while the motto is centred under it
  if (isNationalName(prev.text) && isMotto(next.text)) return false;
  const a = alignOrNull(xOf(prev), content);
  const b = alignOrNull(xOf(next), content);
  const centre = (l: OcrLine) => (l.box.x0 + l.box.x1) / 2;
  if (a && b && a !== b && Math.abs(centre(prev) - centre(next)) > CENTRE_SHIFT * (content.max - content.min)) return true;
  return titleLike && isCaps(prev.text) && !isCaps(next.text) && !isMotto(next.text);
}

const partOf = (block: OcrTextBlock, lines: OcrLine[], first: boolean, content: Range): OcrTextBlock => {
  const box = {
    x0: Math.min(...lines.map((l) => l.box.x0)),
    y0: Math.min(...lines.map((l) => l.box.y0)),
    x1: Math.max(...lines.map((l) => l.box.x1)),
    y1: Math.max(...lines.map((l) => l.box.y1)),
    angle: block.box?.angle ?? 0,
  };
  return {
    kind: first ? block.kind : 'paragraph',
    text: lines.map((l) => l.text).join(' '),
    align: alignOf({ min: box.x0, max: box.x1 }, content),
    box,
    lines,
  };
};

// FR-L1: splits a block that the engine merged from several paragraphs. Returns the block itself when it has
// no geometry, when its lines do not spell its text, or when nothing needs splitting.
export function splitMerged(block: OcrBlock, content: Range | null): OcrBlock[] {
  if (!content || !hasGeometry(block) || block.lines.length < 2) return [block];
  const { lines } = block;
  if (squash(lines.map((l) => l.text).join(' ')) !== squash(block.text)) return [block];
  const titleLike = block.kind !== 'paragraph';
  const groups: OcrLine[][] = [[lines[0]]];
  for (let i = 1; i < lines.length; i++) {
    if (startsNewPart(lines[i - 1], lines[i], content, titleLike)) groups.push([]);
    groups[groups.length - 1].push(lines[i]);
  }
  if (groups.length === 1) return [block];
  return groups.map((g, i) => partOf(block, g, i === 0, content));
}

// ---------- FR-L4: stamp and seal text ----------

// Measured on the corpus (spec FR-L4): stamp lines are 0.62-0.72 of the page's median text height, short valid
// lines outside tables 0.84 and up. Tilt: valid lines stay within 1.2 degrees, the stamp's edge text is at -90.
const SMALL_LINE = 0.78;
const MAX_TILT = 10;

const medianOf = (values: number[]) => {
  const s = [...values].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};
const overlaps = (a: OcrLine, b: OcrLine) =>
  a.box.x0 < b.box.x1 && b.box.x0 < a.box.x1 && a.box.y0 < b.box.y1 && b.box.y0 < a.box.y1;
// Stacked lines of one stamp: they share some width and sit less than one text line apart
const nextTo = (a: OcrLine, b: OcrLine, gap: number) =>
  a.box.x0 < b.box.x1 && b.box.x0 < a.box.x1 && Math.max(a.box.y0, b.box.y0) - Math.min(a.box.y1, b.box.y1) <= gap;
const tiltOf = (angle: number, dominant: number) => {
  const d = Math.abs(angle - dominant) % 180;
  return Math.min(d, 180 - d);
};

// Lines to drop among all lines of the page's text blocks
function stampLines(lines: OcrLine[]): Set<OcrLine> {
  const heights = lines.flatMap((l) => (l.height ? [l.height] : []));
  if (heights.length < 3) return new Set();
  const body = medianOf(heights);
  const dominant = medianOf(lines.map((l) => l.box.angle));
  const small = lines.filter((l) => l.height !== undefined && l.height < SMALL_LINE * body);
  const normal = lines.filter((l) => !small.includes(l));
  // Two safety layers for small lines: they must overlap a normal line, or have a small neighbour
  const inCluster = (l: OcrLine) => normal.some((n) => overlaps(l, n)) || small.some((s) => s !== l && nextTo(l, s, body));
  return new Set(lines.filter((l) => tiltOf(l.box.angle, dominant) > MAX_TILT || (small.includes(l) && inCluster(l))));
}

const spells = (block: GeoBlock) => squash(block.lines.map((l) => l.text).join(' ')) === squash(block.text);

function withoutLines(block: GeoBlock, keep: OcrLine[], content: Range | null): OcrTextBlock {
  const box = {
    x0: Math.min(...keep.map((l) => l.box.x0)),
    y0: Math.min(...keep.map((l) => l.box.y0)),
    x1: Math.max(...keep.map((l) => l.box.x1)),
    y1: Math.max(...keep.map((l) => l.box.y1)),
    angle: block.box.angle,
  };
  return { ...block, text: keep.map((l) => l.text).join(' '), align: alignOf({ min: box.x0, max: box.x1 }, content), box, lines: keep };
}

// FR-L4: removes stamp/seal text from the page's text blocks. Returns the blocks and the dropped line texts
// (shown to the admin, never lost silently). Blocks without geometry, or whose lines don't spell their text,
// are never changed.
export function dropStampLines(blocks: OcrBlock[]): { blocks: OcrBlock[]; dropped: string[] } {
  const eligible = new Set(blocks.filter((b) => hasGeometry(b) && spells(b)));
  const drop = stampLines(blocks.flatMap((b) => (hasGeometry(b) ? b.lines : [])));
  const content = contentRange(blocks);
  const dropped: string[] = [];
  const kept = blocks.flatMap((b): OcrBlock[] => {
    if (!eligible.has(b) || !hasGeometry(b)) return [b];
    const keep = b.lines.filter((l) => !drop.has(l));
    if (keep.length === b.lines.length) return [b];
    dropped.push(...b.lines.filter((l) => drop.has(l)).map((l) => l.text));
    return keep.length ? [withoutLines(b, keep, content)] : [];
  });
  return { blocks: kept, dropped };
}

// FR-L2: alignment of a block whose lines are kept apart, by majority of the lines whose alignment can be told
// (full-width lines abstain). Null when the block is one run or no line decides: the caller keeps its own value.
export function lineMajorityAlign(block: OcrBlock, range: Range | null): BlockAlign | null {
  if (!range || !keptLines(block, range) || !hasGeometry(block)) return null;
  const votes = block.lines.flatMap((l) => alignOrNull(xOf(l), range) ?? []);
  if (!votes.length) return null;
  const count = (a: BlockAlign) => votes.filter((v) => v === a).length;
  return votes.reduce((best, v) => (count(v) > count(best) ? v : best), votes[0]);
}

// FR-L1: the line texts to keep as separate lines (joined with <br>), or null to render the block as one run
export function keptLines(block: OcrBlock, content: Range | null): string[] | null {
  if (!content || !hasGeometry(block) || block.lines.length < 2) return null;
  if (squash(block.lines.map((l) => l.text).join(' ')) !== squash(block.text)) return null;
  return isWrapped(block.lines, content) ? null : block.lines.map((l) => l.text);
}
