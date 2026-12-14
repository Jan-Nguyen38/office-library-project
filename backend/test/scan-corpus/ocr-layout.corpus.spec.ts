import { existsSync, readFileSync } from 'fs';
import { Baseline, BASELINE, loadSamples, parseBlocks, regressions, scoreDraft, scoreSample } from './corpus';

// Layout fidelity of scan drafts, measured on recorded OCR results (spec .scratch/scan-layout-fidelity §4).
// Offline: replays test/fixtures/scan/<id>/analyze.json through the real mapper and post-processor.
describe('scan corpus (layout fidelity)', () => {
  const samples = loadSamples();

  it('has the 15 standard samples, each with expectations and a reference text', () => {
    expect(samples.length).toBeGreaterThanOrEqual(15);
    for (const s of samples) expect(s.expected.blocks.length).toBeGreaterThan(0);
  });

  it('scores no sample lower than the committed baseline', () => {
    expect(existsSync(BASELINE)).toBe(true);
    const baseline = JSON.parse(readFileSync(BASELINE, 'utf8')) as Baseline;
    const current: Baseline = {};
    for (const s of samples) current[s.id] = scoreSample(s);
    expect(regressions(current, baseline)).toEqual([]);
  });
});

describe('scan corpus scoring', () => {
  it('reads alignment, line breaks and layout-table cells from draft HTML', () => {
    const html =
      '<p style="text-align:center">A<br />B</p>' +
      '<table class="layout"><tbody><tr><td><p>Left cell</p></td><td><p style="text-align:right">Right cell</p></td></tr></tbody></table>' +
      '<ul><li><p>Item &amp; more</p></li></ul>';
    expect(parseBlocks(html)).toEqual([
      { tag: 'p', text: 'A B', align: 'center', lines: 2, table: undefined },
      { tag: 'p', text: 'Left cell', align: 'left', lines: 1, table: { index: 0, layout: true, row: 0, col: 0 } },
      { tag: 'p', text: 'Right cell', align: 'right', lines: 1, table: { index: 0, layout: true, row: 0, col: 1 } },
      { tag: 'p', text: 'Item & more', align: 'left', lines: 1, table: undefined },
    ]);
  });

  it('scores presence, alignment, lines, size, columns and absent noise', () => {
    const html =
      '<h2 style="text-align:center">GIẤY CHỨNG NHẬN<br />SINH VIÊN</h2>' +
      '<table class="layout"><tbody><tr><td><p>Sinh viên: [Họ tên]</p></td><td><p>Mã số: [Mã]</p></td></tr></tbody></table>' +
      '<p>ĐẠI HỌC GIAO THÔNG</p>';
    const score = scoreDraft(
      html,
      {
        blocks: [
          { anchor: 'GIẤY CHỨNG NHẬN', align: 'center', lines: 2, size: 'larger' },
          { anchor: 'Sinh viên:', row: 'r', column: 1 },
          { anchor: 'Mã số:', row: 'r', column: 2 },
          { anchor: 'Không có', align: 'left' },
        ],
        absent: [{ block: 'ĐẠI HỌC GIAO THÔNG' }, { contains: 'XÂY TL.' }],
      },
      'GIẤY CHỨNG NHẬN SINH VIÊN\nSinh viên:\nMã số:\nĐẠI HỌC GIAO THÔNG',
    );
    expect(score.tally).toEqual({
      presence: { hit: 3, total: 4 },
      align: { hit: 1, total: 2 },
      lines: { hit: 1, total: 1 },
      size: { hit: 1, total: 1 },
      column: { hit: 2, total: 2 },
      absent: { hit: 1, total: 2 },
    });
    expect(score.cer).toBe(0);
  });

  it('reports a lower hit count, a changed total and a higher CER as regressions', () => {
    const tally = (hit: number, total = 2) => ({ presence: { hit, total }, align: { hit: 0, total: 0 }, lines: { hit: 0, total: 0 }, size: { hit: 0, total: 0 }, column: { hit: 0, total: 0 }, absent: { hit: 0, total: 0 } });
    const base = { a: { tally: tally(2), cer: 0.1 } };
    expect(regressions({ a: { tally: tally(2), cer: 0.1 } }, base)).toEqual([]);
    expect(regressions({ a: { tally: tally(1), cer: 0.1 } }, base)).toEqual(['a.presence: 2 -> 1/2']);
    expect(regressions({ a: { tally: tally(2, 3), cer: 0.1 } }, base)[0]).toMatch(/total 2 -> 3/);
    expect(regressions({ a: { tally: tally(2), cer: 0.2 } }, base)).toEqual(['a.cer: 0.1 -> 0.2']);
    expect(regressions({}, base)).toEqual(['a: in baseline.json but its fixture is gone']);
  });
});
