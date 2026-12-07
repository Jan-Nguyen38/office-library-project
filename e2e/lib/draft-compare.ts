// Compares a scan draft (the HTML the API returns) with an expected.json written from the source document.
// Pure functions, so the scoring is unit-testable without a browser; the HTML is read in the page (DOMParser).

export interface ExpectedHeading { tag: 'h1' | 'h2'; text: string }
export interface ExpectedTable { header: string[]; rows?: number }
export interface DraftExpected {
  file: string;
  // Key text fields: each is looked up in the draft, scored by similarity, and their mean must reach minTextScore
  texts: string[];
  minTextScore?: number;
  // Every h1/h2 of the draft, in order: the title hierarchy
  headings: ExpectedHeading[];
  // Every data table of the draft (layout tables, class="layout", are page structure, not data), in order
  tables: ExpectedTable[];
  // A known product defect this file still shows: the test is marked as expected to fail (test.fail) with this
  // reason, and Playwright reports it as soon as it passes, so the mark is removed once the defect is fixed
  knownIssue?: string;
}

export interface DraftStructure {
  blocks: string[];
  headings: Array<{ tag: string; text: string }>;
  tables: Array<{ header: string[]; rows: number }>;
}

export const DEFAULT_MIN_TEXT_SCORE = 0.95;
// Headings and header cells are short: a stricter per-item floor than the mean would make one OCR slip fatal
export const MIN_ITEM_SCORE = 0.9;

// Runs inside the browser (page.evaluate): must stay self-contained
export function readDraft(html: string): DraftStructure {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const textOf = (el: Element) => {
    const copy = el.cloneNode(true) as Element;
    copy.querySelectorAll('br').forEach((br) => br.replaceWith(' '));
    return (copy.textContent ?? '').replace(/\s+/g, ' ').trim();
  };
  const blocks = [...doc.body.querySelectorAll('p, h1, h2, h3, h4, h5, h6')].map(textOf).filter(Boolean);
  const headings = [...doc.body.querySelectorAll('h1, h2')].map((h) => ({ tag: h.tagName.toLowerCase(), text: textOf(h) }));
  const tables = [...doc.body.querySelectorAll('table')]
    .filter((t) => !t.classList.contains('layout'))
    .map((t) => {
      const rows = [...t.querySelectorAll(':scope > tbody > tr, :scope > thead > tr, :scope > tr')];
      return { header: rows[0] ? [...rows[0].children].map(textOf) : [], rows: rows.length };
    });
  return { blocks, headings, tables };
}

const normalise = (s: string) => s.normalize('NFC').replace(/\s+/g, ' ').trim();

// Similarity of `needle` to its best-matching substring of `hay` (semi-global edit distance): 1 is an exact
// occurrence. A field like "Mã số thuế: 0101…" is found inside a block that holds several lines.
export function partialSimilarity(needle: string, hay: string): number {
  const a = [...normalise(needle)];
  const b = [...normalise(hay)];
  if (!a.length) return 1;
  let prev = new Array<number>(b.length + 1).fill(0); // free start anywhere in hay
  for (let i = 1; i <= a.length; i++) {
    const cur = new Array<number>(b.length + 1);
    cur[0] = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return Math.max(0, 1 - Math.min(...prev) / a.length); // free end anywhere in hay
}

// Whole-string similarity, for headings and header cells that must match as a whole
export function similarity(x: string, y: string): number {
  const a = normalise(x);
  const b = normalise(y);
  const longest = Math.max([...a].length, [...b].length);
  if (!longest) return 1;
  return 1 - editDistance(a, b) / longest;
}

function editDistance(x: string, y: string): number {
  const a = [...x];
  const b = [...y];
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}

export interface TextScore { text: string; score: number; best: string }

export function scoreTexts(expected: string[], blocks: string[]): { mean: number; items: TextScore[] } {
  const items = expected.map((text) => {
    let best = { score: 0, block: '' };
    for (const block of blocks) {
      const score = partialSimilarity(text, block);
      if (score > best.score) best = { score, block };
    }
    return { text, score: best.score, best: best.block };
  });
  const mean = items.length ? items.reduce((s, i) => s + i.score, 0) / items.length : 1;
  return { mean, items };
}
