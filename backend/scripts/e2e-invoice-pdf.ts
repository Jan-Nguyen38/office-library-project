// Builds e2e/fixtures/02.-Mau-hoa-don-van-tai.pdf from the invoice sample image, for the Playwright scan tests.
//   npx ts-node --transpile-only scripts/e2e-invoice-pdf.ts [image.png]
// The image (a public MISA sample with its logo and tax code) is not committed, nor is the PDF: each machine
// builds it. Default source: E2E_INVOICE_PNG, else ~/Downloads/02.-Mau-hoa-don-van-tai.png. One A4-wide page.
import { readFile, writeFile } from 'fs/promises';
import { homedir } from 'os';
import { join } from 'path';
import { PDFDocument } from 'pdf-lib';

const A4_WIDTH_PT = 595.28;
const OUT = join(__dirname, '..', '..', 'e2e', 'fixtures', '02.-Mau-hoa-don-van-tai.pdf');

async function main() {
  const source = process.argv[2] ?? process.env.E2E_INVOICE_PNG ?? join(homedir(), 'Downloads', '02.-Mau-hoa-don-van-tai.png');
  const pdf = await PDFDocument.create();
  const img = await pdf.embedPng(await readFile(source));
  const height = (A4_WIDTH_PT * img.height) / img.width;
  pdf.addPage([A4_WIDTH_PT, height]).drawImage(img, { x: 0, y: 0, width: A4_WIDTH_PT, height });
  pdf.setTitle('02.-Mau-hoa-don-van-tai');
  await writeFile(OUT, await pdf.save());
  console.log(`written ${OUT} (${img.width}x${img.height} px)`);
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
