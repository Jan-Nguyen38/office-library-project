import { readFile } from 'fs/promises';
import { join } from 'path';
import { htmlToDocx } from '../../common/utils/docx';
import { docxToHtml } from './docx-to-html';

const seed = (name: string) => readFile(join(process.cwd(), 'public', 'templates', name));

describe('docxToHtml', () => {
  it('keeps Word paragraph alignment and underline, without leaking the markers', async () => {
    const html = await docxToHtml(await seed('don-xin-nghi-phep.docx'));
    expect(html).toContain('<p style="text-align: center"><strong>CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</strong><br /><strong><u>Độc lập - Tự do - Hạnh phúc</u></strong></p>');
    expect(html).toContain('<p style="text-align: right"><em>[Địa điểm], ngày');
    expect(html).toContain('<h1 style="text-align: center">ĐƠN XIN NGHỈ PHÉP</h1>');
    expect(html).not.toMatch(/[]/);
  });

  it('leaves left-aligned paragraphs without a style', async () => {
    const html = await docxToHtml(await seed('don-xin-nghi-phep.docx'));
    expect(html).toContain('<p>Lý do: [Lý do nghỉ phép]</p>');
  });
});

describe('docxToHtml round trip with htmlToDocx (scan layout tables)', () => {
  it('keeps a borderless layout table a layout table, and a bordered table plain', async () => {
    const html =
      '<table class="layout"><tbody><tr><td><p style="text-align: center">BỘ XÂY DỰNG</p></td><td><p style="text-align: center">CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</p></td></tr></tbody></table>' +
      '<p>Nội dung</p><table><tbody><tr><td><p>STT</p></td></tr></tbody></table>';
    const back = await docxToHtml(await htmlToDocx(html, { font: 'Times New Roman', fontSize: 26 }));
    expect(back).toMatch(/^<table class="layout"><tr><td><p style="text-align: center">BỘ XÂY DỰNG<\/p><\/td>/);
    expect(back).toContain('CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM');
    expect(back).toContain('<p>Nội dung</p><table><tr><td><p>STT</p></td></tr></table>');
  });
});
