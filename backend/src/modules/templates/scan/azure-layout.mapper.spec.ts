import { AzureAnalyzeResult, azureLayoutToPages } from './azure-layout.mapper';

// Box from x0 to x1 on a 0..8.5 inch page (polygon: 4 corners, x/y pairs)
const box = (x0: number, x1: number, y = 1) => [x0, y, x1, y, x1, y + 0.2, x0, y + 0.2];

const result: AzureAnalyzeResult = {
  pages: [
    {
      pageNumber: 1,
      width: 8.5,
      words: [
        { content: 'ĐƠN', confidence: 0.99, span: { offset: 0, length: 3 } },
        { content: 'tên:', confidence: 0.42, span: { offset: 30, length: 4 } },
      ],
    },
    { pageNumber: 2, width: 8.5, words: [] },
  ],
  paragraphs: [
    { content: 'ĐƠN XIN VIỆC', role: 'title', spans: [{ offset: 0, length: 12 }], boundingRegions: [{ pageNumber: 1, polygon: box(3, 5.5) }] },
    { content: 'Họ và tên:\n.......', spans: [{ offset: 13, length: 20 }], boundingRegions: [{ pageNumber: 1, polygon: box(1, 7.5, 2) }] },
    { content: 'Người làm đơn', spans: [{ offset: 40, length: 13 }], boundingRegions: [{ pageNumber: 1, polygon: box(5.5, 7.5, 3) }] },
    // Table cell text is also listed as a paragraph: it must not appear twice
    { content: 'STT', spans: [{ offset: 60, length: 3 }], boundingRegions: [{ pageNumber: 2, polygon: box(1, 2) }] },
    { content: '2', role: 'pageNumber', spans: [{ offset: 90, length: 1 }], boundingRegions: [{ pageNumber: 2, polygon: box(4, 4.2, 10) }] },
    { content: 'Đồng ý :selected: Không :unselected:', spans: [{ offset: 95, length: 30 }], boundingRegions: [{ pageNumber: 2, polygon: box(1, 4, 5) }] },
  ],
  tables: [
    {
      rowCount: 2,
      columnCount: 2,
      spans: [{ offset: 58, length: 30 }],
      boundingRegions: [{ pageNumber: 2 }],
      cells: [
        { rowIndex: 0, columnIndex: 0, kind: 'columnHeader', content: 'STT' },
        { rowIndex: 0, columnIndex: 1, kind: 'columnHeader', content: 'Nội dung' },
        { rowIndex: 1, columnIndex: 0, columnSpan: 2, content: '1' },
      ],
    },
  ],
};

describe('azureLayoutToPages', () => {
  const pages = azureLayoutToPages(result);

  it('maps roles, alignment and joins wrapped lines', () => {
    expect(pages[0].blocks).toEqual([
      { kind: 'title', text: 'ĐƠN XIN VIỆC', align: 'center' },
      { kind: 'paragraph', text: 'Họ và tên: .......', align: 'left' },
      { kind: 'paragraph', text: 'Người làm đơn', align: 'right' },
    ]);
  });

  it('keeps tables in reading order without duplicating their text, and drops page numbers', () => {
    expect(pages[1].blocks.map((b) => b.kind)).toEqual(['table', 'paragraph']);
    expect(pages[1].blocks[0]).toMatchObject({
      rows: 2,
      cols: 2,
      cells: [
        { row: 0, col: 0, header: true, text: 'STT', rowSpan: 1, colSpan: 1 },
        { row: 0, col: 1, header: true, text: 'Nội dung' },
        { row: 1, col: 0, header: false, colSpan: 2, text: '1' },
      ],
    });
  });

  it('rejoins words wrapped at a hyphen', () => {
    const wrapped = azureLayoutToPages({
      pages: [{ pageNumber: 1 }],
      paragraphs: [{ content: 'nền tảng e-\ncommerce và\nreal- \ntime', spans: [{ offset: 0, length: 30 }], boundingRegions: [{ pageNumber: 1 }] }],
    });
    expect(wrapped[0].blocks[0]).toMatchObject({ text: 'nền tảng e-commerce và real-time' });
  });

  describe('handwriting (signatures)', () => {
    // Shape of a real signed form: the signature stroke "w" sits inside the signer's name paragraph
    const signed = (confidence: number, extra: Partial<AzureAnalyzeResult> = {}): AzureAnalyzeResult => ({
      pages: [{ pageNumber: 1, words: [
        { content: 'BỘ', confidence: 0.9, span: { offset: 842, length: 2 } },
        { content: 'w', confidence: 0.065, span: { offset: 845, length: 1 } },
        { content: 'TS.', confidence: 0.99, span: { offset: 847, length: 3 } },
      ] }],
      paragraphs: [{ content: 'BỘ w TS. Đặng Nhân Cách', spans: [{ offset: 842, length: 23 }], boundingRegions: [{ pageNumber: 1 }] }],
      styles: [{ isHandwritten: true, confidence, spans: [{ offset: 845, length: 1 }] }],
      ...extra,
    });

    it('removes handwritten strokes from the text and from the reviewed words', () => {
      const [page] = azureLayoutToPages(signed(0.8));
      expect(page.blocks[0]).toMatchObject({ text: 'BỘ TS. Đặng Nhân Cách' });
      expect(page.words.map((w) => w.text)).toEqual(['BỘ', 'TS.']);
    });

    it('keeps the text when the handwriting flag is unsure', () => {
      expect(azureLayoutToPages(signed(0.6))[0].blocks[0]).toMatchObject({ text: 'BỘ w TS. Đặng Nhân Cách' });
    });

    it('keeps the text when offsets cannot be mapped safely', () => {
      const twoSpans = signed(0.9, {
        paragraphs: [{ content: 'BỘ w TS. Đặng Nhân Cách', spans: [{ offset: 842, length: 10 }, { offset: 900, length: 13 }], boundingRegions: [{ pageNumber: 1 }] }],
      });
      expect(azureLayoutToPages(twoSpans)[0].blocks[0]).toMatchObject({ text: 'BỘ w TS. Đặng Nhân Cách' });
    });

    it('drops a paragraph that was only a signature, and cleans table cells', () => {
      const [page] = azureLayoutToPages({
        pages: [{ pageNumber: 1 }],
        paragraphs: [{ content: 'w', spans: [{ offset: 0, length: 1 }], boundingRegions: [{ pageNumber: 1 }] }],
        tables: [{
          rowCount: 1, columnCount: 1, spans: [{ offset: 2, length: 10 }], boundingRegions: [{ pageNumber: 1 }],
          cells: [{ rowIndex: 0, columnIndex: 0, content: 'Ký tên xyz', spans: [{ offset: 2, length: 10 }] }],
        }],
        styles: [{ isHandwritten: true, confidence: 0.9, spans: [{ offset: 0, length: 1 }, { offset: 9, length: 3 }] }],
      });
      expect(page.blocks).toHaveLength(1);
      expect(page.blocks[0]).toMatchObject({ kind: 'table', cells: [{ text: 'Ký tên' }] });
    });
  });

  it('renders checkboxes as symbols', () => {
    expect(pages[1].blocks[1]).toMatchObject({ text: 'Đồng ý ☑ Không ☐' });
  });

  it('keeps word confidences per page', () => {
    expect(pages[0].words).toEqual([{ text: 'ĐƠN', confidence: 0.99 }, { text: 'tên:', confidence: 0.42 }]);
  });

  it('shifts page numbers when a request covered a later range', () => {
    expect(azureLayoutToPages(result, 2).map((p) => p.index)).toEqual([3, 4]);
  });
});
