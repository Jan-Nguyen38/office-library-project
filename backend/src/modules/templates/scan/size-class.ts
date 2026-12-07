// FR-L5: relative size class (spec .scratch/scan-layout-fidelity §5). Engine-neutral: reads only the measured
// text height of each line (OcrLine.height, taken across the text direction) and compares a block with the
// page's own text, so it does not depend on resolution or scan quality.
import { hasGeometry, OcrBlock, OcrLine } from './ocr.types';
import { isMotto, isNationalName } from './vn-admin';

export type SizeClass = 'body' | 'larger' | 'largest';
export type SizeOf = (block: OcrBlock) => SizeClass | null;

// Measured on the corpus (ticket 07), against the page's sentence-case median: titles and headings set larger are
// 1.17-1.47x, body-size lines reach 1.16x ("Điều 2. …" in bold). 1.25 keeps a margin above that noise; a 22pt
// title measures 1.47x. Capitals with stacked or underdot diacritics ("KẾ HOẠCH") measure up to ~15% taller than
// capitals without, so a 17pt and a 20pt heading in capitals can measure the same (1.35x and 1.37x): "largest"
// is only claimed well above that.
const LARGER = 1.25;
// "body" is only claimed clearly below the smallest title measured: a 16pt title in capitals measured 1.13x on a
// degraded scan. Between this and LARGER the classifier cannot tell and today's rules decide.
const BODY = 1.1;
const LARGEST = 1.4;
// Fewer lines than this give no reliable median
const MIN_LINES = 3;
// A stray handwriting stroke read as "w" measured 3.5x: too few letters to tell a size from
const MIN_LETTERS = 4;

const isCaps = (t: string) => /\p{Lu}/u.test(t) && t === t.toLocaleUpperCase('vi');

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

// Builds the size classifier of one page from all lines of its text blocks (after stamp text is dropped).
// Every line is compared with the median of the page's sentence-case lines: body text is mostly sentence case, so
// that median is the body size even on a page with many headings. A median of the capitals instead was pulled up
// by the headings themselves on pages with few capitals at body size (a 17pt chapter heading measured 1.21x).
// Body-size capitals measure 0.93-0.97x of it. With too few sentence-case lines, capitals are compared with
// capitals. The classifier returns null when it cannot tell: no geometry, an unmeasured line, no base, too few
// letters, the national name and motto (set by their own rule), or a ratio between BODY and LARGER.
export function pageSizeClasses(blocks: OcrBlock[]): SizeOf {
  const measured = blocks.flatMap((b) => (hasGeometry(b) ? b.lines : [])).filter((l) => l.height);
  const baseOf = (caps: boolean) => {
    const heights = measured.filter((l) => isCaps(l.text) === caps).map((l) => l.height as number);
    return heights.length >= MIN_LINES ? median(heights) : null;
  };
  const sentence = baseOf(false);
  const caps = sentence ? null : baseOf(true);
  const ratioOf = (l: OcrLine) => {
    const b = sentence ?? (isCaps(l.text) ? caps : null);
    return l.height && b ? l.height / b : null;
  };

  return (block) => {
    if (!hasGeometry(block) || !block.lines.length) return null;
    if ((block.text.match(/\p{L}/gu) ?? []).length < MIN_LETTERS) return null;
    if (isNationalName(block.text) || isMotto(block.text)) return null;
    const ratios = block.lines.map(ratioOf);
    if (ratios.some((r) => r === null)) return null;
    const r = median(ratios as number[]);
    return r >= LARGEST ? 'largest' : r >= LARGER ? 'larger' : r < BODY ? 'body' : null;
  };
}
