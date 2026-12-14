import { readFileSync } from 'fs';
import { join } from 'path';
import { AnalyzeChunk } from './azure-layout.engine';
import { AzureAnalyzeResult, azureLayoutToPages, toBox } from './azure-layout.mapper';
import { hasBox, hasGeometry, OcrBlock, OcrTextBlock } from './ocr.types';

// Axis-aligned polygon (4 corners clockwise from top-left) in the page's own unit
const rect = (x0: number, y0: number, x1: number, y1: number) => [x0, y0, x1, y0, x1, y1, x0, y1];

// One page with one paragraph made of two lines; scale = page units per "unit" (1 = inch, 100 = pixel at 100 DPI)
const doc = (scale: number, extra: Partial<AzureAnalyzeResult> = {}): AzureAnalyzeResult => ({
  pages: [
    {
      pageNumber: 1,
      unit: scale === 1 ? 'inch' : 'pixel',
      width: 8 * scale,
      height: 10 * scale,
      words: [],
      lines: [
        { content: 'Dòng một', polygon: rect(1 * scale, 1 * scale, 5 * scale, 1.5 * scale), spans: [{ offset: 0, length: 8 }] },
        { content: 'Dòng hai', polygon: rect(1 * scale, 1.5 * scale, 4 * scale, 2 * scale), spans: [{ offset: 9, length: 8 }] },
        // Belongs to the next paragraph although its box overlaps the first one (skewed scan)
        { content: 'Khác', polygon: rect(2 * scale, 1.8 * scale, 3 * scale, 2.2 * scale), spans: [{ offset: 18, length: 4 }] },
      ],
    },
  ],
  paragraphs: [
    { content: 'Dòng một\nDòng hai', spans: [{ offset: 0, length: 17 }], boundingRegions: [{ pageNumber: 1, polygon: rect(1 * scale, 1 * scale, 5 * scale, 2 * scale) }] },
    { content: 'Khác', spans: [{ offset: 18, length: 4 }], boundingRegions: [{ pageNumber: 1, polygon: rect(2 * scale, 1.8 * scale, 3 * scale, 2.2 * scale) }] },
  ],
  ...extra,
});

const textBlocks = (result: AzureAnalyzeResult) =>
  azureLayoutToPages(result)[0].blocks.filter((b): b is OcrTextBlock => b.kind !== 'table');

describe('Azure layout geometry', () => {
  describe('toBox', () => {
    it('normalises an inch polygon to 0..1 of the page', () => {
      expect(toBox(rect(1, 1, 5, 2), { width: 8, height: 10 })).toEqual({ x0: 0.125, y0: 0.1, x1: 0.625, y1: 0.2, angle: 0 });
    });

    it('normalises a pixel polygon to the same box as the same page in inches', () => {
      expect(toBox(rect(100, 100, 500, 200), { width: 800, height: 1000 })).toEqual(toBox(rect(1, 1, 5, 2), { width: 8, height: 10 }));
    });

    it('measures the tilt of the top edge in degrees (clockwise positive)', () => {
      expect(toBox([0, 0, 10, 10, 9, 11, -1, 1], { width: 100, height: 100 })?.angle).toBe(45);
      expect(toBox([0, 10, 10, 9.825, 10, 12, 0, 12], { width: 100, height: 100 })?.angle).toBe(-1);
      // Vertical text read bottom-to-top, like "BỘ" on the edge of a round stamp
      expect(toBox([710, 1009, 710, 988, 731, 988, 731, 1009], { width: 1224, height: 1584 })?.angle).toBe(-90);
    });

    it('returns nothing without a page size or a full polygon', () => {
      expect(toBox(rect(1, 1, 2, 2), undefined)).toBeUndefined();
      expect(toBox([1, 1, 2, 1], { width: 8, height: 10 })).toBeUndefined();
      expect(toBox(undefined, { width: 8, height: 10 })).toBeUndefined();
    });
  });

  describe('azureLayoutToPages', () => {
    it('gives each text block its box and its own lines, matched by text span not by position', () => {
      const [first, second] = textBlocks(doc(1));
      expect(first.box).toEqual({ x0: 0.125, y0: 0.1, x1: 0.625, y1: 0.2, angle: 0 });
      expect(first.lines?.map((l) => l.text)).toEqual(['Dòng một', 'Dòng hai']);
      expect(first.lines?.[1].box).toEqual({ x0: 0.125, y0: 0.15, x1: 0.5, y1: 0.2, angle: 0 });
      expect(second.lines?.map((l) => l.text)).toEqual(['Khác']);
    });

    it('produces identical geometry for a pixel page and an inch page', () => {
      const strip = (bs: OcrTextBlock[]) => bs.map(({ box, lines }) => ({ box, lines }));
      expect(strip(textBlocks(doc(150)))).toEqual(strip(textBlocks(doc(1))));
    });

    it('drops handwriting from lines: a lone signature stroke line disappears, a mixed line loses the stroke', () => {
      const result = doc(1);
      result.pages[0].lines = [
        { content: 'BỘ w TS.', polygon: rect(1, 1, 5, 1.5), spans: [{ offset: 0, length: 8 }] },
        { content: 'w', polygon: rect(5, 1.5, 6, 3), spans: [{ offset: 9, length: 1 }] },
      ];
      result.paragraphs = [
        { content: 'BỘ w TS.\nw', spans: [{ offset: 0, length: 10 }], boundingRegions: [{ pageNumber: 1, polygon: rect(1, 1, 6, 3) }] },
      ];
      result.styles = [{ isHandwritten: true, confidence: 0.9, spans: [{ offset: 3, length: 1 }, { offset: 9, length: 1 }] }];
      expect(textBlocks(result)[0].lines?.map((l) => l.text)).toEqual(['BỘ TS.']);
    });

    it('gives tables a box but no lines', () => {
      const result = doc(1, {
        tables: [{
          rowCount: 1, columnCount: 1, spans: [{ offset: 30, length: 2 }],
          boundingRegions: [{ pageNumber: 1, polygon: rect(1, 5, 7, 6) }],
          cells: [{ rowIndex: 0, columnIndex: 0, content: 'Ô' }],
        }],
      });
      const table = azureLayoutToPages(result)[0].blocks.find((b) => b.kind === 'table');
      expect(table).toMatchObject({ box: { x0: 0.125, y0: 0.5, x1: 0.875, y1: 0.6, angle: 0 } });
      expect(table).not.toHaveProperty('lines');
    });

    it('skips geometry when the page size is unknown (other engines, older results): today\'s output is kept', () => {
      const result = doc(1);
      delete result.pages[0].height;
      const blocks = azureLayoutToPages(result)[0].blocks;
      expect(blocks[0]).toEqual({ kind: 'paragraph', text: 'Dòng một Dòng hai', align: 'left' });
      expect(blocks.some(hasBox)).toBe(false);
    });
  });

  describe('type guards', () => {
    it('hasGeometry needs a text block with a box and at least one line; hasBox works on any block', () => {
      const box = { x0: 0, y0: 0, x1: 1, y1: 1, angle: 0 };
      const text: OcrBlock = { kind: 'paragraph', text: 'a', align: 'left', box, lines: [{ text: 'a', box }] };
      const noLines: OcrBlock = { kind: 'paragraph', text: 'a', align: 'left', box, lines: [] };
      const table: OcrBlock = { kind: 'table', rows: 1, cols: 1, cells: [], box };
      expect([text, noLines, table].map(hasGeometry)).toEqual([true, false, false]);
      expect([text, { kind: 'paragraph', text: 'a', align: 'left' } as OcrBlock, table].map(hasBox)).toEqual([true, false, true]);
    });
  });

  describe('on the recorded NVQS scan (test/fixtures/scan/nvqs)', () => {
    const fixture = JSON.parse(readFileSync(join(process.cwd(), 'test', 'fixtures', 'scan', 'nvqs', 'analyze.json'), 'utf8')) as { chunks: AnalyzeChunk[] };
    const blocks = azureLayoutToPages(fixture.chunks[0].result)[0].blocks;
    const lines = blocks.flatMap((b) => (hasGeometry(b) ? b.lines : []));

    it('gives every text block geometry', () => {
      expect(blocks.every(hasGeometry)).toBe(true);
    });

    it('keeps the two-column header apart: agency on the left half, national name on the right half', () => {
      const agency = lines.find((l) => l.text === 'BỘ XÂY DỰNG');
      const nation = lines.find((l) => l.text === 'CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM');
      expect(agency?.box.x1).toBeLessThan(0.5);
      expect(nation?.box.x0).toBeGreaterThan(0.5);
    });

    it('drops the signature stroke and reports the stamp edge text as vertical', () => {
      expect(lines.some((l) => l.text === 'w')).toBe(false);
      expect(lines.find((l) => l.text === 'BỘ')?.box.angle).toBe(-90);
    });
  });
});
