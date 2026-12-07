// Generates expected.json and gt.txt for the rendered samples from their own HTML (spec §4.3): the seed templates
// in public/templates and the synthetic sources in scripts/scan-corpus/sources.
//   npx ts-node --transpile-only scripts/scan-corpus/expected.ts
// Real scans keep their hand-written files; this script only touches "<id>-clean" / "<id>-scan".
import { existsSync } from 'fs';
import { readdir, readFile, writeFile } from 'fs/promises';
import { join } from 'path';
import { docxToHtml } from '../../src/modules/templates/docx-to-html';
import { anchorOf, Expected, ExpectedBlock, FIXTURES, parseBlocks, SizeClass } from '../../test/scan-corpus/corpus';

const TEMPLATES = join(process.cwd(), 'public', 'templates');
const SOURCES = join(process.cwd(), 'scripts', 'scan-corpus', 'sources');
const BODY_PT = 13;

// Render CSS: body 13pt, h1 16pt (ratio 1.23 -> "larger"), h2 14pt and h3 13pt stay within "body"
const sizeFromSource = (tag: string): SizeClass => (tag === 'h1' ? 'larger' : 'body');
// Synthetic sources set sizes on plain paragraphs (style="font-size: 20pt"); 20pt and up (1.54x body) is
// "largest", 16pt and up (1.23x) "larger"
const sizeFromPt = (pt: number): SizeClass => (pt / BODY_PT >= 1.5 ? 'largest' : pt / BODY_PT >= 1.2 ? 'larger' : 'body');
// Font size of each top-level text block, in document order (the sources have no tables or lists)
const fontSizes = (html: string) =>
  [...html.replace(/<!--[\s\S]*?-->/g, '').matchAll(/<(?:p|h[1-6])\b([^>]*)>/g)].map(
    (m) => Number(/font-size:\s*([\d.]+)pt/.exec(m[1])?.[1]) || null,
  );

export function expectedFromHtml(html: string): { expected: Expected; reference: string } {
  const blocks = parseBlocks(html);
  const sizes = fontSizes(html);
  const expected: ExpectedBlock[] = [];
  for (const [i, b] of blocks.entries()) {
    const anchor = anchorOf(b.text);
    if (!anchor) continue; // only a blank, e.g. "[HỌ VÀ TÊN]": nothing stable to match
    const pt = sizes.length === blocks.length ? sizes[i] : null;
    const size = pt ? sizeFromPt(pt) : sizeFromSource(b.tag);
    expected.push(b.table ? { anchor } : { anchor, align: b.align, lines: b.lines, size });
  }
  return { expected: { blocks: expected }, reference: `${blocks.map((b) => b.text).join('\n')}\n` };
}

async function write(id: string, html: string) {
  const { expected, reference } = expectedFromHtml(html);
  for (const variant of ['clean', 'scan']) {
    const dir = join(FIXTURES, `${id}-${variant}`);
    if (!existsSync(dir)) continue;
    await writeFile(join(dir, 'expected.json'), `${JSON.stringify(expected, null, 2)}\n`);
    await writeFile(join(dir, 'gt.txt'), reference);
    console.log(`${id}-${variant}: ${expected.blocks.length} expected blocks`);
  }
}

async function main() {
  for (const file of (await readdir(TEMPLATES)).filter((f) => /^[a-z0-9-]+\.docx$/.test(f))) {
    await write(file.slice(0, -'.docx'.length), await docxToHtml(await readFile(join(TEMPLATES, file))));
  }
  for (const file of (await readdir(SOURCES)).filter((f) => f.endsWith('.html'))) {
    await write(file.slice(0, -'.html'.length), await readFile(join(SOURCES, file), 'utf8'));
  }
}

main().catch((err: unknown) => {
  console.error(err);
  process.exitCode = 1;
});
