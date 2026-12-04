import { readFile } from 'fs/promises';
import { join } from 'path';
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
