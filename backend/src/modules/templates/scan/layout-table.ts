// FR-L2 (spec .scratch/scan-layout-fidelity §5): side-by-side blocks become a borderless layout table.
// Engine-neutral, thresholds relative to the content width; a block without a box is never moved.
import { Range } from './layout-rules';
import { Box, OcrBlock, OcrTextBlock } from './ocr.types';

// Measured on the corpus: the NVQS header columns are 2.8% of the content width apart (the spec's first 5%
// missed them); Azure only returns two paragraphs on one line when there is a visible gap between them.
const MIN_GAP = 0.02;
const MAX_CELL_WIDTH = 0.6; // a wider block is running text, not a column
const SAME_COLUMN = 0.05; // rows whose columns start within this share of the width form one table
const ROW_OVERLAP = 0.5; // of the shorter block's height
// Text width of the editor's A4 page (.paper: 210mm minus 30mm + 20mm margins) at 96 px/in
const PAGE_TEXT_PX = 605;

type Placed = OcrTextBlock & { box: Box };

export interface LayoutTable {
  kind: 'layout';
  // rows[r][c]: the block in that cell, or null for an empty cell
  rows: Array<Array<Placed | null>>;
  // Horizontal range of each column, used to measure alignment inside it
  columns: Range[];
  // Column widths in px for the editor (Tiptap colwidth)
  widths: number[];
}

export interface Item<T> { item: T; i: number }

const placed = (b: OcrBlock): b is Placed => b.kind !== 'table' && b.box !== undefined;

const sameRow = (a: Placed, b: Placed) => {
  const shared = Math.min(a.box.y1, b.box.y1) - Math.max(a.box.y0, b.box.y0);
  return shared >= ROW_OVERLAP * Math.min(a.box.y1 - a.box.y0, b.box.y1 - b.box.y0);
};

// Blocks grouped into visual rows, top to bottom, each row left to right
function rowsOf(blocks: Placed[]): Placed[][] {
  const rows: Placed[][] = [];
  for (const b of [...blocks].sort((p, q) => p.box.y0 - q.box.y0)) {
    const row = rows.find((r) => r.some((o) => sameRow(o, b)));
    if (row) row.push(b);
    else rows.push([b]);
  }
  for (const r of rows) r.sort((p, q) => p.box.x0 - q.box.x0);
  return rows;
}

function isLayoutRow(row: Placed[], width: number): boolean {
  if (row.length < 2) return false;
  const gaps = row.slice(1).every((b, k) => b.box.x0 - row[k].box.x1 >= MIN_GAP * width);
  return gaps && row.every((b) => b.box.x1 - b.box.x0 <= MAX_CELL_WIDTH * width);
}

const startsOf = (row: Placed[]) => row.map((b) => b.box.x0);
const sameColumns = (a: number[], b: number[], width: number) =>
  a.length === b.length && a.every((x, k) => Math.abs(x - b[k]) <= SAME_COLUMN * width);

// Column of a lone block that fits inside one column of the table, or -1
function columnOf(b: Placed, starts: number[], content: Range): number {
  const k = starts.findIndex((s, j) => b.box.x0 >= s - SAME_COLUMN * (content.max - content.min) && b.box.x1 <= (starts[j + 1] ?? content.max));
  return k;
}

interface Group { rows: Placed[][]; starts: number[] }

// Consecutive layout rows with the same columns form one table; a lone block between two of its rows joins it
function groupRows(rows: Placed[][], content: Range): Group[] {
  const width = content.max - content.min;
  const groups: Group[] = [];
  let current: Group | null = null;
  let pending: Placed[][] = [];
  for (const row of rows) {
    if (isLayoutRow(row, width)) {
      if (current && sameColumns(current.starts, startsOf(row), width)) current.rows.push(...pending, row);
      else groups.push((current = { rows: [row], starts: startsOf(row) }));
      pending = [];
    } else if (current && row.length === 1 && columnOf(row[0], current.starts, content) >= 0) {
      pending.push(row);
    } else {
      current = null;
      pending = [];
    }
  }
  return groups;
}

function tableOf(group: Group, content: Range): LayoutTable {
  const n = group.starts.length;
  const columns = group.starts.map((s, k) => ({ min: k === 0 ? content.min : s, max: group.starts[k + 1] ?? content.max }));
  const rows = group.rows.map((row) => {
    const cells: Array<Placed | null> = Array.from({ length: n }, () => null);
    if (row.length === n) row.forEach((b, k) => (cells[k] = b));
    else cells[columnOf(row[0], group.starts, content)] = row[0];
    return cells;
  });
  const width = content.max - content.min;
  return { kind: 'layout', rows, columns, widths: columns.map((c) => Math.round((PAGE_TEXT_PX * (c.max - c.min)) / width)) };
}

// Replaces the blocks of each layout table by the table, placed where its first block was in reading order
export function withLayoutTables<T extends Item<OcrBlock>>(items: T[], content: Range | null): Array<T | Item<LayoutTable>> {
  if (!content) return items;
  const tables = groupRows(rowsOf(items.map((x) => x.item).filter(placed)), content).map((g) => tableOf(g, content));
  if (!tables.length) return items;
  const owner = new Map<OcrBlock, LayoutTable>();
  for (const t of tables) for (const row of t.rows) for (const b of row) if (b) owner.set(b, t);
  const emitted = new Set<LayoutTable>();
  return items.flatMap((x): Array<T | Item<LayoutTable>> => {
    const table = owner.get(x.item);
    if (!table) return [x];
    if (emitted.has(table)) return [];
    emitted.add(table);
    return [{ item: table, i: x.i }];
  });
}
