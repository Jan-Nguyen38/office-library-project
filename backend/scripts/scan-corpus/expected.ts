// Generates expected.json and gt.txt for the seed-template samples from the template's own HTML (spec §4.3).
//   npx ts-node --transpile-only scripts/scan-corpus/expected.ts
// Real scans keep their hand-written files; this script only touches "<template>-clean" / "<template>-scan".
import { existsSync } from 'fs';
import { readdir, readFile, writeFile } from 'fs/promises';
import { join } from 'path';
import { docxToHtml } from '../../src/modules/templates/docx-to-html';
import { anchorOf, Expected, ExpectedBlock, FIXTURES, parseBlocks } from '../../test/scan-corpus/corpus';

const TEMPLATES = join(process.cwd(), 'public', 'templates');

// Render CSS: body 13pt, h1 16pt (ratio 1.23 -> "larger"), h2 14pt and h3 13pt stay within "body"
const sizeFromSource = (tag: string) => (tag === 'h1' ? 'larger' : 'body');

export function expectedFromHtml(html: string): { expected: Expected; reference: string } {
  const blocks = parseBlocks(html);
  const expected: ExpectedBlock[] = [];
  for (const b of blocks) {
    const anchor = anchorOf(b.text);
    if (!anchor) continue; // only a blank, e.g. "[HỌ VÀ TÊN]": nothing stable to match
    expected.push(b.table ? { anchor } : { anchor, align: b.align, lines: b.lines, size: sizeFromSource(b.tag) });
  }
  return { expected: { blocks: expected }, reference: `${blocks.map((b) => b.text).join('\n')}\n` };
}

async function main() {
  for (const file of (await readdir(TEMPLATES)).filter((f) => /^[a-z0-9-]+\.docx$/.test(f))) {
    const id = file.slice(0, -'.docx'.length);
    const { expected, reference } = expectedFromHtml(await docxToHtml(await readFile(join(TEMPLATES, file))));
    for (const variant of ['clean', 'scan']) {
      const dir = join(FIXTURES, `${id}-${variant}`);
      if (!existsSync(dir)) continue;
      await writeFile(join(dir, 'expected.json'), `${JSON.stringify(expected, null, 2)}\n`);
      await writeFile(join(dir, 'gt.txt'), reference);
      console.log(`${id}-${variant}: ${expected.blocks.length} expected blocks`);
    }
  }
}

main().catch((err: unknown) => {
  console.error(err);
  process.exitCode = 1;
});
