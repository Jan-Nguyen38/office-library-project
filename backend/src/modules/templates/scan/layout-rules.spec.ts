import { alignOf, contentRange, isWrapped, keptLines, Range, splitMerged } from './layout-rules';
import { buildDraft } from './ocr-post-processor';
import { OcrBlock, OcrLine, OcrTextBlock } from './ocr.types';

// Content box spans x 0.1..0.9 of the page; each line is 0.02 high, one under the other
const CONTENT: Range = { min: 0.1, max: 0.9 };
const line = (text: string, x0: number, x1: number, row = 0): OcrLine => ({
  text,
  box: { x0, y0: 0.1 + row * 0.03, x1, y1: 0.12 + row * 0.03, angle: 0 },
});
const block = (lines: OcrLine[], kind: OcrTextBlock['kind'] = 'paragraph', align: OcrTextBlock['align'] = 'left'): OcrTextBlock => ({
  kind,
  text: lines.map((l) => l.text).join(' '),
  align,
  box: {
    x0: Math.min(...lines.map((l) => l.box.x0)),
    y0: lines[0].box.y0,
    x1: Math.max(...lines.map((l) => l.box.x1)),
    y1: lines[lines.length - 1].box.y1,
    angle: 0,
  },
  lines,
});
// A full-width body line, so content spans 0.1..0.9 in buildDraft tests too
const body = (row: number) => block([line('Nội dung thân bài trải hết chiều rộng của trang giấy.', 0.1, 0.9, row)]);

describe('layout rules (FR-L1)', () => {
  describe('alignOf', () => {
    it('keeps the mapper behaviour: centred, right-aligned, left, and full width counts as left', () => {
      expect(alignOf({ min: 0.35, max: 0.65 }, CONTENT)).toBe('center');
      expect(alignOf({ min: 0.6, max: 0.89 }, CONTENT)).toBe('right');
      expect(alignOf({ min: 0.1, max: 0.4 }, CONTENT)).toBe('left');
      expect(alignOf({ min: 0.1, max: 0.89 }, CONTENT)).toBe('left');
      expect(alignOf(null, CONTENT)).toBe('left');
    });
  });

  describe('contentRange', () => {
    it('spans every block with a box, tables included', () => {
      const table: OcrBlock = { kind: 'table', rows: 1, cols: 1, cells: [], box: { x0: 0.1, y0: 0.5, x1: 0.95, y1: 0.6, angle: 0 } };
      expect(contentRange([block([line('TIÊU ĐỀ', 0.3, 0.7)]), table])).toEqual({ min: 0.1, max: 0.95 });
      expect(contentRange([{ kind: 'paragraph', text: 'a', align: 'left' }])).toBeNull();
    });
  });

  describe('isWrapped', () => {
    it('is true for a justified or ragged paragraph: same left edge, lines reach the right side', () => {
      expect(isWrapped([line('a', 0.1, 0.9, 0), line('b', 0.1, 0.9, 1), line('c', 0.1, 0.3, 2)], CONTENT)).toBe(true);
      expect(isWrapped([line('a', 0.1, 0.8, 0), line('b', 0.1, 0.4, 1)], CONTENT)).toBe(true);
    });

    it('is false for centred lines and for stacked short lines', () => {
      expect(isWrapped([line('CỘNG HÒA', 0.25, 0.75, 0), line('Độc lập', 0.35, 0.65, 1)], CONTENT)).toBe(false);
      expect(isWrapped([line('[TÊN CÔNG TY]', 0.1, 0.35, 0), line('[Tên phòng ban]', 0.1, 0.38, 1)], CONTENT)).toBe(false);
    });

    it('treats a single line as wrapped (nothing to break)', () => {
      expect(isWrapped([line('a', 0.3, 0.6)], CONTENT)).toBe(true);
    });
  });

  describe('keptLines', () => {
    it('returns the lines of a centred multi-line block and nothing for a wrapped paragraph', () => {
      expect(keptLines(block([line('BỘ XÂY DỰNG', 0.3, 0.5, 0), line('TRƯỜNG ĐẠI HỌC', 0.2, 0.6, 1)]), CONTENT)).toEqual(['BỘ XÂY DỰNG', 'TRƯỜNG ĐẠI HỌC']);
      expect(keptLines(block([line('Dòng dài', 0.1, 0.9, 0), line('hết.', 0.1, 0.2, 1)]), CONTENT)).toBeNull();
    });

    it('leaves the block alone without geometry, without a content box, or when the lines do not spell its text', () => {
      const b = block([line('A', 0.3, 0.5, 0), line('B', 0.2, 0.6, 1)]);
      expect(keptLines({ kind: 'paragraph', text: 'A B', align: 'left' }, CONTENT)).toBeNull();
      expect(keptLines(b, null)).toBeNull();
      expect(keptLines({ ...b, text: 'A B C' }, CONTENT)).toBeNull();
    });
  });

  describe('splitMerged', () => {
    it('splits where the alignment changes: a centred heading and a right-aligned date', () => {
      const date = line('Hà Nội, ngày ... tháng ... năm ...', 0.55, 0.9, 1);
      const parts = splitMerged(block([line('ĐƠN XIN NGHỈ PHÉP', 0.35, 0.65, 0), date], 'title', 'center'), CONTENT);
      expect(parts).toHaveLength(2);
      expect(parts[0]).toMatchObject({ kind: 'title', text: 'ĐƠN XIN NGHỈ PHÉP', align: 'center' });
      expect(parts[1]).toMatchObject({ kind: 'paragraph', text: date.text, align: 'right', box: { x0: 0.55, x1: 0.9 } });
    });

    it('splits a title from the sentence-case subtitle the engine merged into it', () => {
      const parts = splitMerged(block([line('BIÊN BẢN CUỘC HỌP', 0.3, 0.7, 0), line('V/v: [Chủ đề cuộc họp]', 0.33, 0.67, 1)], 'title', 'center'), CONTENT);
      expect(parts.map((p) => [p.kind, (p as OcrTextBlock).text])).toEqual([['title', 'BIÊN BẢN CUỘC HỌP'], ['paragraph', 'V/v: [Chủ đề cuộc họp]']]);
    });

    it('does not split capitals from sentence case in an ordinary paragraph (signature block)', () => {
      const sign = block([line('ĐẠI DIỆN CÔNG TY', 0.6, 0.85, 0), line('(Ký tên, đóng dấu)', 0.62, 0.83, 1)]);
      expect(splitMerged(sign, CONTENT)).toEqual([sign]);
    });

    it('keeps the national name and the motto together, even when their alignments differ', () => {
      const header = block([line('CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM', 0.5, 0.9, 0), line('Độc lập - Tự do - Hạnh phúc', 0.58, 0.82, 1)], 'title');
      expect(splitMerged(header, CONTENT)).toEqual([header]);
    });

    it('does not split lines centred in one column, even when one reads "right" and the other "left" on the page', () => {
      // Signature block near the right margin: same centre (0.745), different page alignments
      const sign = block([line('TL. HIỆU TRƯỞNG', 0.65, 0.84, 0), line('TRƯỞNG PHÒNG ĐÀO TẠO', 0.61, 0.88, 1)], 'heading');
      expect(splitMerged(sign, CONTENT)).toEqual([sign]);
    });

    it('does not split next to a full-width line, whose alignment is unknown', () => {
      const b = block([line('HIỆU TRƯỞNG TRƯỜNG ĐẠI HỌC GIAO THÔNG VẬN TẢI', 0.13, 0.86, 0), line('Căn cứ Luật', 0.3, 0.7, 1)]);
      expect(splitMerged(b, CONTENT)).toEqual([b]);
    });

    it('returns the block unchanged when it cannot be sure', () => {
      const b = block([line('A', 0.35, 0.65, 0), line('B', 0.6, 0.9, 1)], 'title');
      expect(splitMerged({ ...b, text: 'A B C' }, CONTENT)).toHaveLength(1);
      expect(splitMerged(b, null)).toHaveLength(1);
      expect(splitMerged({ kind: 'paragraph', text: 'A B', align: 'left' }, CONTENT)).toHaveLength(1);
    });
  });

  describe('buildDraft with geometry', () => {
    const draft = (blocks: OcrBlock[]) => buildDraft([{ index: 1, blocks: [...blocks, body(20)], words: [] }]).html.replace(/<p>Nội dung.*<\/p>$/, '');

    it('keeps the line breaks of a centred block', () => {
      // Sentence case, so the older "capitals near the top = heading" rule stays out of the way
      const b = block([line('Trân trọng,', 0.4, 0.6, 0), line('Giám đốc Công ty', 0.35, 0.65, 1)], 'paragraph', 'center');
      expect(draft([b])).toBe('<p style="text-align: center">Trân trọng,<br>Giám đốc Công ty</p>');
    });

    it('joins a wrapped paragraph into one run', () => {
      const b = block([line('Nhà trường đề nghị Cơ quan Quân sự địa phương xét', 0.1, 0.9, 0), line('hiện hành.', 0.1, 0.25, 1)]);
      expect(draft([b])).toBe('<p>Nhà trường đề nghị Cơ quan Quân sự địa phương xét hiện hành.</p>');
    });

    it('sets the national name in bold and the motto in bold underlined, on separate lines', () => {
      const b = block([line('CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM', 0.25, 0.75, 0), line('Độc lập - Tự do - Hạnh phúc', 0.33, 0.67, 1)]);
      expect(draft([b])).toBe('<p style="text-align: center"><strong>CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</strong><br><strong><u>Độc lập - Tự do - Hạnh phúc</u></strong></p>');
    });

    it('renders a merged title and subtitle as a heading and a paragraph', () => {
      const b = block([line('BÁO CÁO CÔNG VIỆC TUẦN', 0.3, 0.7, 0), line('Tuần ...... từ ......', 0.35, 0.65, 1)], 'title', 'center');
      expect(draft([b])).toBe('<h2 style="text-align: center">BÁO CÁO CÔNG VIỆC TUẦN</h2><p style="text-align: center">Tuần [Chỗ trống 1] từ [Chỗ trống 2]</p>');
    });

    it('still finds blanks on each kept line', () => {
      const b = block([line('Kính gửi: ..........', 0.35, 0.65, 0), line('Về việc: ..........', 0.36, 0.64, 1)], 'paragraph', 'center');
      expect(draft([b])).toBe('<p style="text-align: center">Kính gửi: [Kính gửi]<br>Về việc: [Về việc]</p>');
    });
  });
});
