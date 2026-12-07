// HTML <-> .docx helpers shared by templates and documents (spec .scratch/scan-layout-fidelity §7, FR-L2).
// A borderless layout table (<table class="layout">) is written to Word with "nil" borders, the standard
// borderless table, and a Word table whose borders are all "nil" reads back as a layout table.
import HTMLtoDOCX from 'html-to-docx';
import JSZip from 'jszip';

const DOCUMENT_XML = 'word/document.xml';
const NIL_SIDES = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'];
const nilBorders = (tag: string) => `<w:${tag}>${NIL_SIDES.map((s) => `<w:${s} w:val="nil"/>`).join('')}</w:${tag}>`;

// Start tags of the tables, in document order (the same order mammoth and the HTML use)
const tableStarts = (xml: string) => [...xml.matchAll(/<w:tbl>/g)].map((m) => m.index);

// [start, end) of each table's XML, or null when tables are nested (then nothing is changed)
function tableSpans(xml: string): Array<[number, number]> | null {
  const spans: Array<[number, number]> = [];
  for (const start of tableStarts(xml)) {
    const end = xml.indexOf('</w:tbl>', start);
    const nested = xml.indexOf('<w:tbl>', start + 1);
    if (end < 0 || (nested >= 0 && nested < end)) return null;
    spans.push([start, end + '</w:tbl>'.length]);
  }
  return spans;
}

// Table-level and cell-level borders of one table set to nil
function withoutBorders(table: string): string {
  const borderless = table
    .replace(/<w:tblBorders>[\s\S]*?<\/w:tblBorders>/, nilBorders('tblBorders'))
    .replace(/<w:tcBorders>[\s\S]*?<\/w:tcBorders>/g, nilBorders('tcBorders'));
  // html-to-docx always writes tblBorders; if it ever does not, add them to the table properties
  return borderless.includes('<w:tblBorders>') ? borderless : borderless.replace('<w:tblPr>', `<w:tblPr>${nilBorders('tblBorders')}`);
}

// Flags, in document order, telling which <table> elements of the HTML are layout tables
export const layoutFlags = (html: string) =>
  [...html.matchAll(/<table\b([^>]*)>/g)].map((m) => /class="[^"]*\blayout\b/.test(m[1]));

export async function htmlToDocx(html: string, options: Record<string, unknown>): Promise<Buffer> {
  const docx = await HTMLtoDOCX(html, null, options);
  const flags = layoutFlags(html);
  if (!flags.includes(true)) return docx;
  const zip = await JSZip.loadAsync(docx);
  const xml = await zip.file(DOCUMENT_XML)?.async('string');
  const spans = xml ? tableSpans(xml) : null;
  // Only when the Word tables line up one-to-one with the HTML tables; otherwise keep the plain export
  if (!xml || !spans || spans.length !== flags.length) return docx;
  let out = '';
  let last = 0;
  spans.forEach(([start, end], k) => {
    out += xml.slice(last, start) + (flags[k] ? withoutBorders(xml.slice(start, end)) : xml.slice(start, end));
    last = end;
  });
  zip.file(DOCUMENT_XML, out + xml.slice(last));
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

// True for each Word table (document order) whose table borders are all nil or none: a borderless layout table.
// Tables without explicit borders (older exports, Word defaults) are not layout tables.
export async function docxLayoutTables(docx: Buffer): Promise<boolean[]> {
  const xml = await (await JSZip.loadAsync(docx)).file(DOCUMENT_XML)?.async('string');
  if (!xml) return [];
  return tableStarts(xml).map((start) => {
    const props = xml.slice(start, xml.indexOf('</w:tblPr>', start));
    const borders = props.match(/<w:tblBorders>([\s\S]*?)<\/w:tblBorders>/)?.[1];
    if (!borders) return false;
    const values = [...borders.matchAll(/w:val="([^"]+)"/g)].map((m) => m[1]);
    return values.length > 0 && values.every((v) => v === 'nil' || v === 'none');
  });
}
