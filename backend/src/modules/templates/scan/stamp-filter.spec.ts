import { textHeight } from './azure-layout.mapper';
import { dropStampLines } from './layout-rules';
import { buildDraft } from './ocr-post-processor';
import { OcrBlock, OcrLine, OcrTextBlock } from './ocr.types';

// Normal text is 0.02 of the page height; stamp text about 0.013 (0.65 of it, as measured on the NVQS scan)
const BODY = 0.02;
const line = (text: string, x0: number, x1: number, y0: number, height = BODY, angle = 0): OcrLine => ({
  text,
  box: { x0, y0, x1, y1: y0 + height, angle },
  height,
});
const block = (lines: OcrLine[], extra: Partial<OcrTextBlock> = {}): OcrTextBlock => ({
  kind: 'paragraph',
  text: lines.map((l) => l.text).join(' '),
  align: 'left',
  box: {
    x0: Math.min(...lines.map((l) => l.box.x0)),
    y0: Math.min(...lines.map((l) => l.box.y0)),
    x1: Math.max(...lines.map((l) => l.box.x1)),
    y1: Math.max(...lines.map((l) => l.box.y1)),
    angle: 0,
  },
  lines,
  ...extra,
});
// Ordinary body text above the signature area, so the page median is the body height
const bodyText = [
  block([line('Nhà trường đề nghị Cơ quan Quân sự địa phương', 0.1, 0.9, 0.3)]),
  block([line('xét tạm hoãn nghĩa vụ quân sự theo quy định.', 0.1, 0.9, 0.34)]),
  block([line('Thời gian đào tạo: 04 năm.', 0.1, 0.5, 0.38)]),
];
const texts = (blocks: OcrBlock[]) => blocks.map((b) => (b.kind === 'table' ? 'table' : b.text));

describe('stamp filter (FR-L4)', () => {
  describe('textHeight', () => {
    it('measures across the text, so a tilted line keeps its real height', () => {
      expect(textHeight([1, 1, 5, 1, 5, 1.5, 1, 1.5], { width: 8, height: 10 })).toBe(0.05);
      // The same 0.5-high line tilted 45 degrees: its axis-aligned box would be far taller
      const s = 0.5 / Math.SQRT2;
      expect(textHeight([0, 0, 4, 4, 4 - s, 4 + s, -s, s], { width: 8, height: 10 })).toBe(0.05);
      expect(textHeight(undefined, { width: 8, height: 10 })).toBeUndefined();
    });
  });

  describe('dropStampLines', () => {
    it('drops text tilted far from the page (the edge of a round stamp)', () => {
      const sign = block([line('BỘ', 0.55, 0.57, 0.6, 0.014, -90), line('TS. Phan Quốc Việt', 0.6, 0.85, 0.62)]);
      const { blocks, dropped } = dropStampLines([...bodyText, sign]);
      expect(dropped).toEqual(['BỘ']);
      expect(blocks[3]).toMatchObject({ text: 'TS. Phan Quốc Việt', box: { x0: 0.6, x1: 0.85 } });
      expect((blocks[3] as OcrTextBlock).lines).toHaveLength(1);
    });

    it('drops a cluster of small stacked lines, and the block when nothing is left', () => {
      const seal = block([
        line('ĐẠI HỌC', 0.62, 0.68, 0.6, 0.013),
        line('GIAO THÔNG VẬN TẢI', 0.6, 0.7, 0.614, 0.013),
        line('HỒ CHÍ MINH', 0.61, 0.69, 0.628, 0.013),
      ]);
      const { blocks, dropped } = dropStampLines([...bodyText, seal]);
      expect(dropped).toEqual(['ĐẠI HỌC', 'GIAO THÔNG VẬN TẢI', 'HỒ CHÍ MINH']);
      expect(blocks).toHaveLength(3);
    });

    it('drops a small line that overlaps a normal one, and rebuilds the block text', () => {
      const title = block([line('XÂY', 0.62, 0.66, 0.595, 0.012, -1.2), line('TL. HIỆU TRƯỞNG', 0.65, 0.84, 0.6), line('TRƯỞNG PHÒNG ĐÀO TẠO', 0.61, 0.88, 0.625)]);
      const { blocks, dropped } = dropStampLines([...bodyText, title]);
      expect(dropped).toEqual(['XÂY']);
      expect(blocks[3]).toMatchObject({ text: 'TL. HIỆU TRƯỞNG TRƯỞNG PHÒNG ĐÀO TẠO' });
    });

    it('keeps a lone small line (page number, footnote) and slightly tilted scans', () => {
      const pageNumber = block([line('2', 0.49, 0.51, 0.95, 0.014)]);
      const tilted = block([line('Dòng hơi nghiêng của bản scan', 0.1, 0.8, 0.5, BODY, 1.2)]);
      const { blocks, dropped } = dropStampLines([...bodyText, pageNumber, tilted]);
      expect(dropped).toEqual([]);
      expect(texts(blocks)).toEqual(texts([...bodyText, pageNumber, tilted]));
    });

    it('never changes blocks without geometry, blocks whose lines do not spell their text, or tables', () => {
      const plain: OcrBlock = { kind: 'paragraph', text: 'Không có toạ độ', align: 'left' };
      const mismatch = { ...block([line('BỘ', 0.55, 0.57, 0.6, 0.014, -90)]), text: 'BỘ khác' };
      const table: OcrBlock = { kind: 'table', rows: 1, cols: 1, cells: [], box: { x0: 0.1, y0: 0.7, x1: 0.9, y1: 0.8, angle: 0 } };
      const input = [...bodyText, plain, mismatch, table];
      const { blocks, dropped } = dropStampLines(input);
      expect(dropped).toEqual([]);
      expect(blocks).toEqual(input);
    });

    it('does nothing when too few line heights are known to judge what is small', () => {
      const few = [block([line('Một', 0.1, 0.5, 0.1)]), block([line('nhỏ', 0.1, 0.2, 0.13, 0.01), line('nhỏ nữa', 0.1, 0.2, 0.141, 0.01)])];
      expect(dropStampLines(few).dropped).toEqual([]);
    });
  });

  describe('buildDraft', () => {
    it('leaves stamp text out of the HTML and lists it in droppedText', () => {
      const sign = block([line('BỘ', 0.55, 0.57, 0.6, 0.014, -90), line('TS. Phan Quốc Việt', 0.6, 0.85, 0.62)]);
      const d = buildDraft([{ index: 1, blocks: [...bodyText, sign], words: [] }]);
      expect(d.droppedText).toEqual(['BỘ']);
      expect(d.html).toContain('<p>TS. Phan Quốc Việt</p>');
      expect(d.html).not.toContain('BỘ');
    });

    it('returns an empty droppedText for engines without geometry', () => {
      expect(buildDraft([{ index: 1, blocks: [{ kind: 'paragraph', text: 'BỘ', align: 'left' }], words: [] }]).droppedText).toEqual([]);
    });
  });
});
