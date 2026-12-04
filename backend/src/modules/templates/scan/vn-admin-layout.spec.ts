import { Range } from './layout-rules';
import { Item, LayoutTable, Piece, Placed } from './layout-table';
import { buildDraft } from './ocr-post-processor';
import { OcrBlock, OcrLine } from './ocr.types';
import { isSignatureTitle } from './vn-admin';
import { withCentredHeader, withSignatureTable } from './vn-admin-layout';

const CONTENT: Range = { min: 0.1, max: 0.9 }; // 40% of the width = x 0.42
const line = (text: string, x0: number, x1: number, y0: number): OcrLine => ({ text, box: { x0, y0, x1, y1: y0 + 0.02, angle: 0 }, height: 0.02 });
const block = (lines: Array<[string, number, number, number]>): Placed => {
  const ls = lines.map(([t, x0, x1, y0]) => line(t, x0, x1, y0));
  return {
    kind: 'paragraph',
    text: ls.map((l) => l.text).join(' '),
    align: 'left',
    box: { x0: Math.min(...ls.map((l) => l.box.x0)), y0: ls[0].box.y0, x1: Math.max(...ls.map((l) => l.box.x1)), y1: ls[ls.length - 1].box.y1, angle: 0 },
    lines: ls,
  };
};

const nation = block([['CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM', 0.5, 0.9, 0.05], ['Độc lập - Tự do - Hạnh phúc', 0.58, 0.82, 0.08]]);
const body = block([['Nhà trường đề nghị Cơ quan Quân sự địa phương xét tạm hoãn nghĩa vụ quân sự theo quy định.', 0.1, 0.9, 0.5]]);
const title = block([['TL. HIỆU TRƯỞNG', 0.65, 0.84, 0.6], ['TRƯỞNG PHÒNG ĐÀO TẠO', 0.61, 0.88, 0.63]]);
const signer = block([['TS. Phan Quốc Việt', 0.65, 0.84, 0.72]]);
const recipients = block([['Nơi nhận:', 0.1, 0.2, 0.6], ['- Như trên;', 0.1, 0.22, 0.63], ['- Lưu: VT.', 0.1, 0.2, 0.66]]);

const items = (blocks: OcrBlock[]): Item<Piece>[] => blocks.map((item, i) => ({ item, i }));
const layoutOf = (out: Item<Piece>[]) => out.map((x) => x.item).find((p): p is LayoutTable => p.kind === 'layout');
const cellTexts = (t: LayoutTable) => t.rows.map((r) => r.map((c) => c.blocks.map((b) => b.text)));

describe('Decree 30 patterns (FR-L3)', () => {
  describe('isSignatureTitle', () => {
    it('accepts signing prefixes and titles in capitals, not the national name, motto or sentence case', () => {
      for (const t of ['TL. HIỆU TRƯỞNG', 'KT. GIÁM ĐỐC', 'Q. CHÁNH VĂN PHÒNG', 'TM. ỦY BAN NHÂN DÂN', 'TUQ. BỘ TRƯỞNG', 'GIÁM ĐỐC', 'NGƯỜI LÀM ĐƠN']) {
        expect(isSignatureTitle(t)).toBe(true);
      }
      for (const t of ['CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM', 'ĐỘC LẬP - TỰ DO - HẠNH PHÚC', 'Trân trọng,', 'TS. Phan Quốc Việt']) {
        expect(isSignatureTitle(t)).toBe(false);
      }
    });
  });

  describe('withSignatureTable', () => {
    it('puts the signature block at the end of the page in the right column, centred, with an empty left cell', () => {
      const out = withSignatureTable(items([nation, body, title, signer]), CONTENT);
      expect(out.map((x) => x.i)).toEqual([0, 1, 2]);
      const t = layoutOf(out)!;
      expect(cellTexts(t)).toEqual([[[], ['TL. HIỆU TRƯỞNG TRƯỞNG PHÒNG ĐÀO TẠO', 'TS. Phan Quốc Việt']]]);
      expect(t.rows[0][1].align).toBe('center');
      expect(t.rows[0][0].align).toBeUndefined();
      expect(t.columns).toEqual([{ min: 0.1, max: 0.5 }, { min: 0.5, max: 0.9 }]);
    });

    it('puts a "Nơi nhận" block level with the signature in the left column', () => {
      const t = layoutOf(withSignatureTable(items([nation, body, recipients, title, signer]), CONTENT))!;
      expect(cellTexts(t)).toEqual([[['Nơi nhận: - Như trên; - Lưu: VT.'], ['TL. HIỆU TRƯỞNG TRƯỞNG PHÒNG ĐÀO TẠO', 'TS. Phan Quốc Việt']]]);
    });

    it('keeps title lines read as separate blocks in the same signature ("KT. GIÁM ĐỐC" over "PHÓ GIÁM ĐỐC")', () => {
      const kt = block([['KT. GIÁM ĐỐC', 0.65, 0.82, 0.6]]);
      const deputy = block([['PHÓ GIÁM ĐỐC', 0.65, 0.82, 0.63]]);
      const t = layoutOf(withSignatureTable(items([nation, body, kt, deputy, signer]), CONTENT))!;
      expect(cellTexts(t)[0][1]).toEqual(['KT. GIÁM ĐỐC', 'PHÓ GIÁM ĐỐC', 'TS. Phan Quốc Việt']);
    });

    it('does nothing without the national name on the page', () => {
      const input = items([body, title, signer]);
      expect(withSignatureTable(input, CONTENT)).toEqual(input);
    });

    it('does nothing when the block is not at the end of the page, has no body above, or a table follows', () => {
      const after = block([['Đoạn văn bên dưới khối ký tên trải hết chiều rộng trang.', 0.1, 0.9, 0.8]]);
      const table: OcrBlock = { kind: 'table', rows: 1, cols: 1, cells: [], box: { x0: 0.1, y0: 0.8, x1: 0.9, y1: 0.85, angle: 0 } };
      for (const blocks of [[nation, body, title, signer, after], [nation, title, signer], [nation, body, title, signer, table]]) {
        const input = items(blocks);
        expect(withSignatureTable(input, CONTENT)).toEqual(input);
      }
    });

    it('needs a signature title: a closing line in sentence case is left alone', () => {
      const closing = block([['Trân trọng,', 0.65, 0.8, 0.6]]);
      const input = items([nation, body, closing]);
      expect(withSignatureTable(input, CONTENT)).toEqual(input);
    });
  });

  describe('withCentredHeader', () => {
    it('centres every cell of the row holding the national name, and only that row', () => {
      const agency = block([['BỘ XÂY DỰNG', 0.2, 0.38, 0.05]]);
      const t: LayoutTable = {
        kind: 'layout',
        rows: [[{ blocks: [agency] }, { blocks: [nation] }], [{ blocks: [] }, { blocks: [body] }]],
        columns: [CONTENT, CONTENT],
        widths: [303, 303],
      };
      expect(withCentredHeader(t).rows.map((r) => r.map((c) => c.align))).toEqual([['center', 'center'], [undefined, undefined]]);
    });
  });

  describe('buildDraft', () => {
    it('renders the header row centred and the signature column centred', () => {
      const agency = block([['BỘ XÂY DỰNG', 0.1, 0.3, 0.05], ['Trường Đại học Giao thông', 0.1, 0.45, 0.08]]);
      const html = buildDraft([{ index: 1, blocks: [agency, nation, body, title, signer], words: [] }]).html;
      expect(html).toContain('<td colwidth="303"><p style="text-align: center">BỘ XÂY DỰNG<br>Trường Đại học Giao thông</p></td>');
      expect(html).toContain(
        '<table class="layout"><tbody><tr><td colwidth="303"><p></p></td><td colwidth="303">' +
          '<h3 style="text-align: center">TL. HIỆU TRƯỞNG<br>TRƯỞNG PHÒNG ĐÀO TẠO</h3><p style="text-align: center">TS. Phan Quốc Việt</p>' +
          '</td></tr></tbody></table>',
      );
    });
  });
});
