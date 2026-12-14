import { sanitizeContent } from './sanitize-html';

// The allowlist guards document HTML that is rendered with dangerouslySetInnerHTML,
// including on public share links. These tests pin what passes and what is stripped.
describe('sanitizeContent', () => {
  it('keeps the formatting the editor and mammoth produce', () => {
    const html =
      '<h2>Title</h2><p style="text-align:center"><strong>b</strong> <em>i</em> <u>u</u> <s>s</s></p>' +
      '<ol start="3"><li>x</li></ol><blockquote>q</blockquote>';
    expect(sanitizeContent(html)).toBe(html);
  });

  it('normalises whitespace inside allowed styles', () => {
    expect(sanitizeContent('<p style="text-align: center">a</p>')).toBe('<p style="text-align:center">a</p>');
  });

  it('keeps tables with pixel widths and cell spans', () => {
    const html =
      '<table style="width:600px"><colgroup><col style="width:200px" /></colgroup>' +
      '<tbody><tr><td colspan="2" rowspan="1" colwidth="200">a</td></tr></tbody></table>';
    expect(sanitizeContent(html)).toBe(html);
  });

  it('keeps only the "layout" class, and only on tables (borderless tables from scans)', () => {
    expect(sanitizeContent('<table class="layout"><tbody><tr><td>a</td></tr></tbody></table>')).toBe(
      '<table class="layout"><tbody><tr><td>a</td></tr></tbody></table>',
    );
    expect(sanitizeContent('<table class="layout evil"><tbody><tr><td class="layout">a</td></tr></tbody></table>')).toBe(
      '<table class="layout"><tbody><tr><td>a</td></tr></tbody></table>',
    );
    expect(sanitizeContent('<p class="layout">a</p>')).toBe('<p>a</p>');
  });

  it('removes scripts, event handlers and iframes', () => {
    expect(sanitizeContent('<p>a</p><script>alert(1)</script>')).toBe('<p>a</p>');
    expect(sanitizeContent('<p onclick="alert(1)">a</p>')).toBe('<p>a</p>');
    expect(sanitizeContent('<img src="x" onerror="alert(1)" />')).toBe('');
    expect(sanitizeContent('<iframe src="https://evil.example"></iframe>')).toBe('');
  });

  it('drops javascript: and data: links but keeps http(s) and mailto', () => {
    expect(sanitizeContent('<a href="javascript:alert(1)">x</a>')).toBe('<a>x</a>');
    expect(sanitizeContent('<a href="data:text/html,hi">x</a>')).toBe('<a>x</a>');
    expect(sanitizeContent('<a href="https://ok.example">x</a>')).toBe('<a href="https://ok.example">x</a>');
    expect(sanitizeContent('<a href="mailto:a@b.c">x</a>')).toBe('<a href="mailto:a@b.c">x</a>');
  });

  it('drops styles outside the allowlist', () => {
    expect(sanitizeContent('<p style="color:red;text-align:right">a</p>')).toBe('<p style="text-align:right">a</p>');
    expect(sanitizeContent('<p style="text-align:evil">a</p>')).toBe('<p>a</p>');
    expect(sanitizeContent('<table style="width:100%"></table>')).toBe('<table></table>');
    expect(sanitizeContent('<p style="background:url(javascript:alert(1))">a</p>')).toBe('<p>a</p>');
  });

  // Current behaviour, recorded on purpose (see TECH_DEBT.md): target is kept as sent and rel is not
  // forced. Modern browsers imply rel="noopener" for target="_blank".
  it('keeps target and rel on links as sent, without adding rel', () => {
    expect(sanitizeContent('<a href="https://ok.example" target="_blank">x</a>')).toBe(
      '<a href="https://ok.example" target="_blank">x</a>',
    );
    expect(sanitizeContent('<a href="https://ok.example" target="_blank" rel="noopener">x</a>')).toBe(
      '<a href="https://ok.example" target="_blank" rel="noopener">x</a>',
    );
  });
});
