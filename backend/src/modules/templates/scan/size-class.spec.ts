import { buildDraft } from './ocr-post-processor';
import { OcrBlock, OcrLine, OcrTextBlock } from './ocr.types';
import { pageSizeClasses } from './size-class';

// Body text 0.018 high; each block one or more lines stacked from y0
const line = (text: string, height: number, y0: number, x0 = 0.1, x1 = 0.9): OcrLine => ({
  text,
  box: { x0, y0, x1, y1: y0 + height, angle: 0 },
  height,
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
const BODY = 0.018;
const body = (y0: number) => block([line('Người lao động làm việc tám giờ mỗi ngày từ thứ Hai đến thứ Sáu hằng tuần.', BODY, y0)]);
const bodies = [body(0.5), body(0.55), body(0.6), body(0.65)];
const centred = (text: string, height: number, y0: number, kind: OcrTextBlock['kind'] = 'paragraph') =>
  block([line(text, height, y0, 0.35, 0.65)], kind, 'center');

describe('relative size class (FR-L5)', () => {
  describe('pageSizeClasses', () => {
    it('classifies against the sentence-case median: largest from 1.4x, larger from 1.25x, body below 1.1x', () => {
      const sizeOf = pageSizeClasses(bodies);
      expect(sizeOf(centred('QUY CHẾ', BODY * 1.47, 0.1))).toBe('largest');
      expect(sizeOf(centred('CHƯƠNG II. THỜI GIỜ LÀM VIỆC', BODY * 1.26, 0.2))).toBe('larger');
      expect(sizeOf(centred('LƯU Ý CHUNG', BODY * 0.93, 0.3))).toBe('body');
      expect(sizeOf(bodies[0])).toBe('body');
    });

    it('cannot tell between 1.1x and 1.25x (a 16pt title on a degraded scan, a bold article line)', () => {
      const sizeOf = pageSizeClasses(bodies);
      expect(sizeOf(centred('ĐƠN XIN NGHỈ PHÉP', BODY * 1.13, 0.1))).toBeNull();
      expect(sizeOf(block([line('Điều 2. Lương và chế độ', BODY * 1.16, 0.2, 0.1, 0.4)]))).toBeNull();
    });

    it('is not pulled up by the headings: many tall capitals do not change the sentence-case base', () => {
      const headings = [0.1, 0.2, 0.3, 0.4].map((y) => centred('CHƯƠNG MỚI CỦA QUY CHẾ', BODY * 1.3, y));
      const sizeOf = pageSizeClasses([...headings, ...bodies]);
      for (const h of headings) expect(sizeOf(h)).toBe('larger');
    });

    it('compares capitals with capitals when the page has too few sentence-case lines', () => {
      const caps = [0.1, 0.2, 0.3].map((y) => block([line('DANH SÁCH THÀNH VIÊN', BODY, y)]));
      const sizeOf = pageSizeClasses([...caps, body(0.5)]);
      expect(sizeOf(centred('BIÊN BẢN', BODY * 1.5, 0.05))).toBe('largest');
      expect(sizeOf(body(0.5))).toBeNull(); // sentence case with no base of its own
    });

    it('returns null when it cannot tell: few lines, no height, few letters, the national name', () => {
      expect(pageSizeClasses([body(0.5), body(0.6)])(centred('QUY CHẾ', BODY * 1.5, 0.1))).toBeNull();
      const sizeOf = pageSizeClasses(bodies);
      const unmeasured: OcrBlock = { ...centred('QUY CHẾ', BODY * 1.5, 0.1), lines: [{ text: 'QUY CHẾ', box: { x0: 0.35, y0: 0.1, x1: 0.65, y1: 0.13, angle: 0 } }] };
      expect(sizeOf(unmeasured)).toBeNull();
      expect(sizeOf(centred('w', BODY * 3.5, 0.7))).toBeNull();
      expect(sizeOf(centred('CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM', BODY * 1.5, 0.05))).toBeNull();
      expect(sizeOf({ kind: 'paragraph', text: 'QUY CHẾ', align: 'center' })).toBeNull();
    });
  });

  describe('buildDraft', () => {
    const html = (blocks: OcrBlock[]) => buildDraft([{ index: 1, blocks, words: [] }]).html;

    it('sets a block measured largest as h1 and a heading measured larger as h2, wherever it sits on the page', () => {
      const out = html([centred('QUY CHẾ', BODY * 1.47, 0.1, 'title'), ...bodies, centred('CHƯƠNG II. THỜI GIỜ', BODY * 1.3, 0.7, 'heading'), body(0.75)]);
      expect(out).toContain('<h1 style="text-align: center">QUY CHẾ</h1>');
      expect(out).toContain('<h2 style="text-align: center">CHƯƠNG II. THỜI GIỜ</h2>');
    });

    it('promotes a short line in capitals measured larger even when the engine called it a paragraph', () => {
      expect(html([...bodies, centred('KẾ HOẠCH TỔ CHỨC', BODY * 1.35, 0.7), body(0.75)])).toContain('<h2 style="text-align: center">KẾ HOẠCH TỔ CHỨC</h2>');
    });

    it('does not take a section label in capitals measured at body size for the title', () => {
      const out = html([block([line('LƯU Ý CHUNG', BODY * 0.93, 0.1, 0.1, 0.3)]), ...bodies]);
      expect(out).toContain('<h3>LƯU Ý CHUNG</h3>');
    });

    it('keeps the engine title as h2 when the size cannot tell, and never promotes right-aligned text', () => {
      expect(html([centred('ĐƠN XIN NGHỈ PHÉP', BODY * 1.13, 0.1, 'title'), ...bodies])).toContain('<h2 style="text-align: center">ĐƠN XIN NGHỈ PHÉP</h2>');
      const right = block([line('GIÁM ĐỐC CÔNG TY', BODY * 1.5, 0.8, 0.6, 0.9)], 'paragraph', 'right');
      expect(html([...bodies, right])).not.toMatch(/<h1|<h2/);
    });
  });
});
