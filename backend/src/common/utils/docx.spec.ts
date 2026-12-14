import HTMLtoDOCX from 'html-to-docx';
import JSZip from 'jszip';
import { readFile } from 'fs/promises';
import { join } from 'path';
import { docxLayoutTables, htmlToDocx, layoutFlags } from './docx';

const LAYOUT = '<table class="layout"><tbody><tr><td><p>BỘ XÂY DỰNG</p></td><td><p>CỘNG HÒA</p></td></tr></tbody></table>';
const GRID = '<table><tbody><tr><td><p>STT</p></td><td><p>Nội dung</p></td></tr></tbody></table>';
const OPTIONS = { font: 'Times New Roman', fontSize: 26 };

const documentXml = async (docx: Buffer) => (await JSZip.loadAsync(docx)).file('word/document.xml')!.async('string');
const tablesOf = (xml: string) => xml.split('<w:tbl>').slice(1).map((t) => t.slice(0, t.indexOf('</w:tbl>')));
const sides = (xml: string, tag: string) => [...(xml.match(new RegExp(`<w:${tag}>([\\s\\S]*?)</w:${tag}>`))?.[1] ?? '').matchAll(/w:val="([^"]+)"/g)].map((m) => m[1]);

describe('docx helpers', () => {
  it('lists which HTML tables are layout tables, in document order', () => {
    expect(layoutFlags(`${GRID}<p>x</p>${LAYOUT}<table class="other">`)).toEqual([false, true, false]);
  });

  it('writes layout tables with nil table and cell borders, and leaves other tables bordered', async () => {
    const xml = await documentXml(await htmlToDocx(`${LAYOUT}<p>giữa</p>${GRID}`, OPTIONS));
    const [layout, grid] = tablesOf(xml);
    expect(new Set(sides(layout, 'tblBorders'))).toEqual(new Set(['nil']));
    expect(layout).not.toMatch(/<w:tcBorders>(?:(?!<\/w:tcBorders>)[\s\S])*w:val="single"/);
    expect(sides(grid, 'tblBorders')).toContain('single');
  });

  it('returns the plain export when there is no layout table', async () => {
    const xml = await documentXml(await htmlToDocx(GRID, OPTIONS));
    expect(sides(tablesOf(xml)[0], 'tblBorders')).toContain('single');
  });

  it('reads back which Word tables are borderless layout tables', async () => {
    expect(await docxLayoutTables(await htmlToDocx(`${GRID}${LAYOUT}`, OPTIONS))).toEqual([false, true]);
  });

  it('does not take older exports or Word templates for layout tables', async () => {
    const olderExport: Buffer = await HTMLtoDOCX(LAYOUT, null, OPTIONS); // before nil borders existed
    expect(await docxLayoutTables(olderExport)).toEqual([false]);
    const seed = await readFile(join(process.cwd(), 'public', 'templates', 'bien-ban-cuoc-hop.docx'));
    expect(await docxLayoutTables(seed)).toEqual([false, false]);
  });
});
