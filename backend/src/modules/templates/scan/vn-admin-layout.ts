// FR-L3 (spec .scratch/scan-layout-fidelity §5): Decree 30 page patterns, only on pages with the national name.
//  - The signature block at the end of the page goes into the right column of a borderless table, centred,
//    with a "Nơi nhận" (recipients) block level with it in the left column.
//  - The header row (the row holding the national name) is centred.
// Thresholds are shares of the content width. To re-check against real official letters and decisions
// with "Nơi nhận" as soon as the corpus has some (see TECH_DEBT).
import { Range } from './layout-rules';
import { Item, LayoutCell, LayoutTable, Piece, placeTables, placed, Placed, widthsOf } from './layout-table';
import { isNationalName, isSignatureTitle } from './vn-admin';

const RIGHT_PART = 0.4; // a signature block starts at least this far into the content width
const BODY_LEFT = 0.3; // body text above it starts closer to the left edge than this

const firstLine = (b: Placed) => b.lines?.[0]?.text ?? b.text;
const overlapsY = (b: Placed, top: number, bottom: number) => b.box.y0 < bottom && b.box.y1 > top;

export const pageHasNationalName = (items: Item<Piece>[]) =>
  items.some(({ item }) => item.kind !== 'table' && item.kind !== 'layout' && isNationalName(item.text));

interface Signature { right: Placed[]; left: Placed[]; split: number }

// The signature block and the recipients beside it, or null when the page does not end with one
function findSignature(blocks: Placed[], content: Range): Signature | null {
  const width = content.max - content.min;
  const inRight = (b: Placed) => b.box.x0 >= content.min + RIGHT_PART * width;
  const isTitle = (b: Placed) => inRight(b) && isSignatureTitle(firstLine(b)) && !isNationalName(b.text);
  let at = blocks.findLastIndex(isTitle);
  if (at < 0) return null;
  // Title lines read as separate blocks ("KT. GIÁM ĐỐC" over "PHÓ GIÁM ĐỐC") belong to the same signature
  while (at > 0 && isTitle(blocks[at - 1])) at--;
  const top = blocks[at].box.y0;
  const right = blocks.filter((b) => inRight(b) && b.box.y0 >= top);
  const bottom = Math.max(...right.map((b) => b.box.y1));
  const split = Math.min((content.min + content.max) / 2, ...right.map((b) => b.box.x0));
  const left = blocks.filter((b) => !inRight(b) && b.box.x1 <= split && overlapsY(b, top, bottom));
  // At the end of the page: nothing else below its top; and body text above it
  const below = blocks.filter((b) => !right.includes(b) && !left.includes(b) && b.box.y1 > top);
  const body = blocks.some((b) => b.box.y1 <= top && b.box.x0 < content.min + BODY_LEFT * width);
  return below.length || !body ? null : { right, left, split };
}

function signatureTable(sig: Signature, content: Range): LayoutTable {
  const columns = [{ min: content.min, max: sig.split }, { min: sig.split, max: content.max }];
  const byTop = (a: Placed, b: Placed) => a.box.y0 - b.box.y0;
  const cells: LayoutCell[] = [{ blocks: [...sig.left].sort(byTop) }, { blocks: [...sig.right].sort(byTop), align: 'center' }];
  return { kind: 'layout', rows: [cells], columns, widths: widthsOf(columns, content) };
}

// FR-L3, before FR-L2: the signature block (and recipients) become one layout table
export function withSignatureTable(items: Item<Piece>[], content: Range | null): Item<Piece>[] {
  if (!content || !pageHasNationalName(items)) return items;
  // Real (bordered) tables are never part of it; a table below the signature means it is not at the end
  const tablesBelow = (sig: Signature) =>
    items.some(({ item }) => item.kind === 'table' && item.box && item.box.y1 > sig.right[0].box.y0);
  const sig = findSignature(items.map((x) => x.item).filter(placed), content);
  if (!sig || tablesBelow(sig)) return items;
  return placeTables(items, [signatureTable(sig, content)]);
}

// FR-L3: every cell of a row holding the national name is centred (agency name and national name columns)
export const withCentredHeader = (table: LayoutTable): LayoutTable => ({
  ...table,
  rows: table.rows.map((row) =>
    row.some((c) => c.blocks.some((b) => isNationalName(b.text))) ? row.map((c) => ({ ...c, align: 'center' as const })) : row,
  ),
});
