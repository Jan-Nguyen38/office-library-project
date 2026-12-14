import { removeAccents } from './text';

describe('removeAccents', () => {
  it('strips Vietnamese diacritics, maps đ/Đ to d and lowercases', () => {
    expect(removeAccents('Đơn xin nghỉ phép')).toBe('don xin nghi phep');
    expect(removeAccents('CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM')).toBe('cong hoa xa hoi chu nghia viet nam');
    expect(removeAccents('Hợp đồng lao động')).toBe('hop dong lao dong');
  });

  it('handles text already in decomposed form (NFD)', () => {
    expect(removeAccents('Tiếng Việt'.normalize('NFD'))).toBe('tieng viet');
  });

  it('leaves plain ASCII alone apart from lowercasing', () => {
    expect(removeAccents('Report 2026-Q1')).toBe('report 2026-q1');
    expect(removeAccents('')).toBe('');
  });
});
