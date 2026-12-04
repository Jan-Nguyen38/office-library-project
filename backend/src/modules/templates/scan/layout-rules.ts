// Engine-neutral layout rules (spec .scratch/scan-layout-fidelity §3, §5). They read only OcrBlock geometry,
// use thresholds relative to the page, and leave a block untouched when they are not sure.
import { BlockAlign, hasGeometry, OcrBlock, OcrLine, OcrTextBlock } from './ocr.types';
import { isMotto, isNationalName } from './vn-admin';

export interface Range { min: number; max: number }

// FR-L1: a wrapped paragraph's lines share the left edge, and every line but the last reaches the right side
const SAME_EDGE = 0.02; // of the content width
const REACHES_RIGHT = 0.15; // of the content width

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
  if (a && b && a !== b) return true;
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

// FR-L1: the line texts to keep as separate lines (joined with <br>), or null to render the block as one run
export function keptLines(block: OcrBlock, content: Range | null): string[] | null {
  if (!content || !hasGeometry(block) || block.lines.length < 2) return null;
  if (squash(block.lines.map((l) => l.text).join(' ')) !== squash(block.text)) return null;
  return isWrapped(block.lines, content) ? null : block.lines.map((l) => l.text);
}
