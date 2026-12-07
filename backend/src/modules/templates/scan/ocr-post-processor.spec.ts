import { buildDraft } from './ocr-post-processor';
import { OcrBlock, OcrPage } from './ocr.types';

const p = (text: string, align: 'left' | 'center' | 'right' = 'left'): OcrBlock => ({ kind: 'paragraph', text, align });
const page = (blocks: OcrBlock[], words: OcrPage['words'] = []): OcrPage[] => [{ index: 1, blocks, words }];

describe('buildDraft', () => {
  describe('blanks (FR-07)', () => {
    it('turns a dot leader after "Label:" into [Label]', () => {
      const d = buildDraft(page([p('Họ và tên: ..........................')]));
      expect(d.html).toBe('<p>Họ và tên: [Họ và tên]</p>');
      expect(d.suggestedBlanks).toEqual(['Họ và tên']);
    });

    it('handles several blanks on one line, underscores and ellipses', () => {
      const d = buildDraft(page([p('Ngày sinh: ________ Nơi sinh: ……… Ghi chú . . . . .')]));
      expect(d.html).toBe('<p>Ngày sinh: [Ngày sinh] Nơi sinh: [Nơi sinh] Ghi chú [Chỗ trống 1]</p>');
    });

    it('strips numbering and parenthesised hints from the label', () => {
      const d = buildDraft(page([p('2. Số CCCD (12 số): ..........')]));
      expect(d.suggestedBlanks).toEqual(['Số CCCD']);
    });

    it('numbers unlabeled blanks and makes repeated suggestions unique', () => {
      const d = buildDraft(page([p('Địa chỉ: ....... '), p('Địa chỉ: .......'), p('ngày ..... tháng .....')]));
      expect(d.suggestedBlanks).toEqual(['Địa chỉ', 'Địa chỉ 2', 'Chỗ trống 1', 'Chỗ trống 2']);
    });

    it('does not treat short ellipses or decimals as blanks', () => {
      const d = buildDraft(page([p('Các loại phí... giá 1.500.000 đồng, v.v.')]));
      expect(d.suggestedBlanks).toEqual([]);
      expect(d.html).toBe('<p>Các loại phí... giá 1.500.000 đồng, v.v.</p>');
    });

    it('keeps author blanks [Label] as they are, repeated or not', () => {
      const d = buildDraft(page([p('Bên A: [Tên công ty]'), p('Đại diện [Tên công ty]')]));
      expect(d.html).toContain('[Tên công ty]');
      expect(d.suggestedBlanks).toEqual(['Tên công ty']);
    });

    // Variants seen in the OCR benchmark: [ read as | or /, ] read as J, 1 or |
    it.each([
      ['Họ tên: |...J', 'Họ tên: [Họ tên]'],
      ['Họ tên: [-..1', 'Họ tên: [Họ tên]'],
      ['Họ tên: /...]', 'Họ tên: [Họ tên]'],
      ['Gửi [Tên khách hàng J nhé', 'Gửi [Tên khách hàng] nhé'],
      ['Gửi |Tên khách hàng] nhé', 'Gửi [Tên khách hàng] nhé'],
    ])('recovers noisy blank %s', (input, expected) => {
      expect(buildDraft(page([p(input)])).html).toBe(`<p>${expected}</p>`);
    });
  });

  describe('headings and national header (FR-06)', () => {
    it('centres and bolds the national name and motto', () => {
      const d = buildDraft(page([p('CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM'), p('Độc lập - Tự do - Hạnh phúc')]));
      expect(d.html).toBe(
        '<p style="text-align: center"><strong>CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</strong></p>' +
          '<p style="text-align: center"><strong><u>Độc lập - Tự do - Hạnh phúc</u></strong></p>',
      );
    });

    it('makes a short ALL-CAPS line near the top a heading, keeping its alignment', () => {
      const d = buildDraft(page([p('ĐƠN XIN NGHỈ PHÉP', 'center'), p('Kính gửi: Ban Giám đốc')]));
      expect(d.html).toMatch(/^<h2 style="text-align: center">ĐƠN XIN NGHỈ PHÉP<\/h2><p>Kính gửi/);
    });

    it('uses the engine roles and alignment', () => {
      const d = buildDraft(page([
        { kind: 'title', text: 'Nguyễn Văn A', align: 'left' },
        { kind: 'heading', text: 'Điều 1', align: 'left' },
        p('Người làm đơn', 'right'),
      ]));
      expect(d.html).toBe('<h2>Nguyễn Văn A</h2><h3>Điều 1</h3><p style="text-align: right">Người làm đơn</p>');
    });

    // Real CV PDF: Azure found the title, and "PROFESSIONAL SUMMARY" was a plain paragraph
    it('treats ALL-CAPS lines as section headings once the engine found the title', () => {
      const d = buildDraft(page([{ kind: 'title', text: 'NGUYEN VAN A', align: 'left' }, p('Back-end Developer'), p('PROFESSIONAL SUMMARY')]));
      expect(d.html).toBe('<h2>NGUYEN VAN A</h2><p>Back-end Developer</p><h3>PROFESSIONAL SUMMARY</h3>');
    });
  });

  describe('lists and OCR punctuation noise', () => {
    it('groups consecutive bullet paragraphs into one list, including "·" misread as "."', () => {
      const d = buildDraft(page([p('Kinh nghiệm'), p('· Tích hợp thanh toán'), p('. Theo dõi hệ thống'), p('• Viết tài liệu'), p('Học vấn')]));
      expect(d.html).toBe(
        '<p>Kinh nghiệm</p><ul><li><p>Tích hợp thanh toán</p></li><li><p>Theo dõi hệ thống</p></li>' +
          '<li><p>Viết tài liệu</p></li></ul><p>Học vấn</p>',
      );
    });

    it('restores middle dots read as lone dots, but not dot leaders', () => {
      expect(buildDraft(page([p('HTML . CSS . Bootstrap')])).html).toBe('<p>HTML · CSS · Bootstrap</p>');
      expect(buildDraft(page([p('Ghi chú . . . . .')])).suggestedBlanks).toEqual(['Chỗ trống 1']);
    });

    it('rejoins hyphen-wrapped words but keeps spaced dashes', () => {
      expect(buildDraft(page([p('nền tảng e- commerce, Hà Nội - Việt Nam')])).html).toBe('<p>nền tảng e-commerce, Hà Nội - Việt Nam</p>');
    });

    it('cleans table cells too', () => {
      const d = buildDraft(page([{ kind: 'table', rows: 1, cols: 1, cells: [{ row: 0, col: 0, rowSpan: 1, colSpan: 1, header: false, text: 'HTML . CSS' }] }]));
      expect(d.html).toContain('<p>HTML · CSS</p>');
    });
  });

  it('builds tables with spans, header cells and blanks inside cells', () => {
    const d = buildDraft(page([{
      kind: 'table', rows: 2, cols: 2,
      cells: [
        { row: 0, col: 0, rowSpan: 1, colSpan: 2, header: true, text: 'Hạng mục' },
        { row: 1, col: 1, rowSpan: 1, colSpan: 1, header: false, text: 'Đơn giá: ......' },
        { row: 1, col: 0, rowSpan: 1, colSpan: 1, header: false, text: 'A & B' },
      ],
    }]));
    expect(d.html).toBe(
      '<table><tbody><tr><th colspan="2"><p>Hạng mục</p></th></tr>' +
        '<tr><td><p>A &amp; B</p></td><td><p>Đơn giá: [Đơn giá]</p></td></tr></tbody></table>',
    );
  });

  it('escapes text so OCR output cannot inject markup', () => {
    expect(buildDraft(page([p('<img src=x onerror=alert(1)>')])).html).toBe('<p>&lt;img src=x onerror=alert(1)&gt;</p>');
  });

  it('lists low-confidence words, ignoring punctuation (FR-08)', () => {
    const d = buildDraft(page([p('Họ tên')], [
      { text: 'Họ', confidence: 0.99 },
      { text: 'tến,', confidence: 0.4 },
      { text: 'tến', confidence: 0.5 },
      { text: '.....', confidence: 0.1 },
    ]));
    expect(d.lowConfidenceWords).toEqual(['tến']);
    expect(d.lowConfidenceCount).toBe(2);
  });

  it('reports no text when only blanks were read (FR-14)', () => {
    expect(buildDraft(page([p('..........')])).textLength).toBe(0);
    expect(buildDraft([]).textLength).toBe(0);
  });
});
