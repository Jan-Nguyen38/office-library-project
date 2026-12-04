import { lineMajorityAlign, Range } from './layout-rules';
import { Item, LayoutTable, withLayoutTables } from './layout-table';
import { buildDraft } from './ocr-post-processor';
import { OcrBlock, OcrLine, OcrTextBlock } from './ocr.types';

const CONTENT: Range = { min: 0.1, max: 0.9 }; // width 0.8: 2% = 0.016, 60% = 0.48
const line = (text: string, x0: number, x1: number, y0: number): OcrLine => ({ text, box: { x0, y0, x1, y1: y0 + 0.02, angle: 0 }, height: 0.02 });
const block = (text: string, x0: number, x1: number, y0: number, lines?: OcrLine[]): OcrTextBlock => {
  const ls = lines ?? [line(text, x0, x1, y0)];
  return {
    kind: 'paragraph',
    text: ls.map((l) => l.text).join(' '),
    align: 'left',
    box: { x0, y0, x1, y1: Math.max(...ls.map((l) => l.box.y1)), angle: 0 },
    lines: ls,
  };
};
const items = (blocks: OcrBlock[]): Item<OcrBlock>[] => blocks.map((item, i) => ({ item, i }));
const tables = (out: Array<Item<OcrBlock> | Item<LayoutTable>>) => out.filter((x): x is Item<LayoutTable> => x.item.kind === 'layout').map((x) => x.item);
const cellTexts = (t: LayoutTable) => t.rows.map((r) => r.map((b) => b?.text ?? null));

describe('layout tables (FR-L2)', () => {
  describe('withLayoutTables', () => {
    it('turns two blocks side by side into a two-column table, placed where its first block was', () => {
      const intro = block('Đoạn mở đầu trải hết chiều rộng của trang.', 0.1, 0.9, 0.05);
      const left = block('BỘ XÂY DỰNG', 0.1, 0.48, 0.1);
      const right = block('CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM', 0.5, 0.9, 0.1);
      const out = withLayoutTables(items([intro, left, right]), CONTENT);
      expect(out.map((x) => x.i)).toEqual([0, 1]);
      const [t] = tables(out);
      expect(cellTexts(t)).toEqual([['BỘ XÂY DỰNG', 'CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM']]);
      expect(t.columns).toEqual([{ min: 0.1, max: 0.5 }, { min: 0.5, max: 0.9 }]);
      expect(t.widths).toEqual([303, 303]);
    });

    it('needs a visible gap (2% of the width) and blocks no wider than 60%', () => {
      const touching = [block('Trái', 0.1, 0.495, 0.1), block('Phải', 0.5, 0.9, 0.1)];
      const wide = [block('Một đoạn văn rất rộng chiếm gần hết dòng', 0.1, 0.7, 0.1), block('Lề', 0.75, 0.9, 0.1)];
      expect(tables(withLayoutTables(items(touching), CONTENT))).toHaveLength(0);
      expect(tables(withLayoutTables(items(wide), CONTENT))).toHaveLength(0);
    });

    it('merges consecutive rows with the same columns into one grid, and starts a new table when columns move', () => {
      const grid = [
        block('Sinh viên: A', 0.12, 0.4, 0.3), block('Mã số: 1', 0.5, 0.7, 0.3),
        block('Ngày sinh: B', 0.11, 0.35, 0.34), block('Giới tính: Nam', 0.51, 0.65, 0.34),
        block('Ô trái khác', 0.1, 0.25, 0.4), block('Ô phải khác', 0.7, 0.9, 0.4),
      ];
      const t = tables(withLayoutTables(items(grid), CONTENT));
      expect(t.map(cellTexts)).toEqual([
        [['Sinh viên: A', 'Mã số: 1'], ['Ngày sinh: B', 'Giới tính: Nam']],
        [['Ô trái khác', 'Ô phải khác']],
      ]);
    });

    it('lets a lone block between two grid rows join the grid in its column, but not one after the grid', () => {
      const grid = [
        block('Sinh viên: A', 0.12, 0.4, 0.3), block('Mã số: 1', 0.5, 0.7, 0.3),
        block('Nơi thường trú: C', 0.12, 0.4, 0.34),
        block('Trình độ: D', 0.12, 0.4, 0.38), block('Hình thức: E', 0.5, 0.7, 0.38),
        block('Ngành học: F', 0.12, 0.4, 0.42),
      ];
      const out = withLayoutTables(items(grid), CONTENT);
      expect(cellTexts(tables(out)[0])).toEqual([['Sinh viên: A', 'Mã số: 1'], ['Nơi thường trú: C', null], ['Trình độ: D', 'Hình thức: E']]);
      expect(out[out.length - 1].item).toMatchObject({ text: 'Ngành học: F' });
    });

    it('leaves everything alone without a content box, and never moves blocks without a box', () => {
      const noBox: OcrBlock = { kind: 'paragraph', text: 'Không toạ độ', align: 'left' };
      const pair = [block('Trái', 0.1, 0.4, 0.1), block('Phải', 0.6, 0.9, 0.1)];
      expect(withLayoutTables(items(pair), null)).toEqual(items(pair));
      const out = withLayoutTables(items([noBox, ...pair]), CONTENT);
      expect(out[0]).toEqual({ item: noBox, i: 0 });
    });
  });

  describe('lineMajorityAlign', () => {
    it('follows most of the lines whose alignment can be told; full-width lines abstain', () => {
      const header = block('', 0.1, 0.9, 0.1, [
        line('HIỆU TRƯỞNG TRƯỜNG ĐẠI HỌC GIAO THÔNG VẬN TẢI', 0.14, 0.86, 0.1), // 90%: abstains
        line('Căn cứ Luật Nghĩa vụ quân sự', 0.3, 0.7, 0.13),
      ]);
      expect(lineMajorityAlign(header, CONTENT)).toBe('center');
    });

    it('returns null for a wrapped paragraph, so the block keeps its own alignment', () => {
      const wrapped = block('', 0.1, 0.9, 0.1, [line('Dòng dài trải hết chiều rộng', 0.1, 0.9, 0.1), line('hết.', 0.1, 0.2, 0.13)]);
      expect(lineMajorityAlign(wrapped, CONTENT)).toBeNull();
    });
  });

  describe('buildDraft', () => {
    it('renders a borderless table with column widths, alignment measured inside each column, and empty cells', () => {
      const agency = block('', 0.1, 0.48, 0.1, [line('BỘ XÂY DỰNG', 0.2, 0.38, 0.1), line('TRƯỜNG ĐẠI HỌC GIAO THÔNG', 0.1, 0.48, 0.13), line('THÀNH PHỐ HỒ CHÍ MINH', 0.15, 0.43, 0.16)]);
      const nation = block('', 0.5, 0.9, 0.1, [line('CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM', 0.5, 0.9, 0.1), line('Độc lập - Tự do - Hạnh phúc', 0.58, 0.82, 0.13)]);
      const body = block('Nội dung thân bài trải hết chiều rộng của trang giấy.', 0.1, 0.9, 0.5);
      const html = buildDraft([{ index: 1, blocks: [agency, nation, body], words: [] }]).html;
      expect(html).toBe(
        '<table class="layout"><tbody><tr>' +
          // Short capitals stay a bold h3 (agency names are bold under Decree 30), never the page title (h2)
          '<td colwidth="303"><h3 style="text-align: center">BỘ XÂY DỰNG<br>TRƯỜNG ĐẠI HỌC GIAO THÔNG<br>THÀNH PHỐ HỒ CHÍ MINH</h3></td>' +
          '<td colwidth="303"><p style="text-align: center"><strong>CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</strong><br><strong><u>Độc lập - Tự do - Hạnh phúc</u></strong></p></td>' +
          '</tr></tbody></table><p>Nội dung thân bài trải hết chiều rộng của trang giấy.</p>',
      );
    });

    it('puts an empty paragraph in an empty cell (the editor needs one)', () => {
      const grid = [
        block('Sinh viên: A', 0.12, 0.4, 0.3), block('Mã số: 1', 0.5, 0.7, 0.3),
        block('Nơi thường trú: C', 0.12, 0.4, 0.34),
        block('Trình độ: D', 0.12, 0.4, 0.38), block('Hình thức: E', 0.5, 0.7, 0.38),
        block('Nội dung thân bài trải hết chiều rộng của trang giấy.', 0.1, 0.9, 0.5),
      ];
      expect(buildDraft([{ index: 1, blocks: grid, words: [] }]).html).toContain('<tr><td colwidth="303"><p>Nơi thường trú: C</p></td><td colwidth="303"><p></p></td></tr>');
    });
  });
});
