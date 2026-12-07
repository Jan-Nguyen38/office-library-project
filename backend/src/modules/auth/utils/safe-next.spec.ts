import { safeNext } from './safe-next';

describe('safeNext', () => {
  it('keeps same-site paths, with query and hash', () => {
    expect(safeNext('/documents')).toBe('/documents');
    expect(safeNext('/templates/1?tab=a#x')).toBe('/templates/1?tab=a#x');
  });

  it.each([
    ['absolute URL', 'https://evil.com'],
    ['protocol-relative', '//evil.com'],
    ['backslash trick', '/\\evil.com'],
    ['relative path', 'documents'],
    ['CR/LF', '/a\r\nSet-Cookie: x=1'],
    ['NUL', '/a\u0000'],
    ['DEL', '/a\u007f'],
    ['too long', '/' + 'a'.repeat(2048)],
    ['empty', ''],
  ])('falls back to / for %s', (_label, value) => {
    expect(safeNext(value)).toBe('/');
  });

  it('falls back to / for non-strings', () => {
    for (const v of [undefined, null, 1, ['/a'], { a: 1 }]) expect(safeNext(v)).toBe('/');
  });
});
