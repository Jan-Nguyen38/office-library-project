// Records OCR fixtures for the scan corpus (spec .scratch/scan-layout-fidelity §4.2, §9). Dev only.
//   npx ts-node --transpile-only scripts/scan-corpus/record.ts [--refresh] [id ...]
// Input:  storage/scan-corpus/inputs/<id>.(pdf|jpg|png)   (seed renders from render.ts, real scans added by hand)
// Step 1: raw Azure results -> storage/scan-corpus/raw/<id>.json (git-ignored; reused unless --refresh)
// Step 2: anonymised copy  -> test/fixtures/scan/<id>/analyze.json (committed)
// Real scans (anything that is not a "-clean"/"-scan" seed render) must have an entry in
// storage/scan-corpus/anon-map.json: { "<id>": { "<original token>": "<fake token of the same length>" } }.
import { existsSync } from 'fs';
import { mkdir, readdir, readFile, writeFile } from 'fs/promises';
import { extname, join } from 'path';
import { PDFDocument } from 'pdf-lib';
import { AnalyzeChunk, AzureLayoutOcrEngine } from '../../src/modules/templates/scan/azure-layout.engine';
import { anonymise, AnonMap } from './anonymise';

const CORPUS = join(process.cwd(), 'storage', 'scan-corpus');
const FIXTURES = join(process.cwd(), 'test', 'fixtures', 'scan');
const MIME: Record<string, string> = { '.pdf': 'application/pdf', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png' };
const isSeedRender = (id: string) => /-(clean|scan)$/.test(id);

function engineFromEnv(): AzureLayoutOcrEngine {
  if (existsSync('.env')) process.loadEnvFile('.env');
  const endpoint = process.env.AZURE_DI_ENDPOINT;
  const key = process.env.AZURE_DI_KEY;
  if (!endpoint || !key) throw new Error('AZURE_DI_ENDPOINT / AZURE_DI_KEY are not set');
  const pagesPerRequest = Number(process.env.AZURE_DI_PAGES_PER_REQUEST) || 2;
  return new AzureLayoutOcrEngine({ endpoint, key, pagesPerRequest });
}

async function rawChunks(id: string, file: string, refresh: boolean, engine: () => AzureLayoutOcrEngine): Promise<AnalyzeChunk[]> {
  const rawPath = join(CORPUS, 'raw', `${id}.json`);
  if (!refresh && existsSync(rawPath)) return JSON.parse(await readFile(rawPath, 'utf8')) as AnalyzeChunk[];
  const buffer = await readFile(file);
  const mimeType = MIME[extname(file).toLowerCase()];
  const pageCount = mimeType === 'application/pdf' ? (await PDFDocument.load(buffer)).getPageCount() : 1;
  const chunks = await engine().analyzeAll({ buffer, mimeType, pageCount });
  await writeFile(rawPath, JSON.stringify(chunks));
  console.log(`${id}: recorded ${pageCount} page(s) from Azure`);
  return chunks;
}

async function main() {
  const args = process.argv.slice(2);
  const refresh = args.includes('--refresh');
  const only = new Set(args.filter((a) => !a.startsWith('--')));
  await mkdir(join(CORPUS, 'raw'), { recursive: true });
  const mapPath = join(CORPUS, 'anon-map.json');
  const maps = existsSync(mapPath) ? (JSON.parse(await readFile(mapPath, 'utf8')) as Record<string, AnonMap>) : {};

  let engine: AzureLayoutOcrEngine | undefined;
  const lazyEngine = () => (engine ??= engineFromEnv());

  const inputs = (await readdir(join(CORPUS, 'inputs'))).filter((f) => MIME[extname(f).toLowerCase()]).sort();
  for (const f of inputs) {
    const id = f.slice(0, -extname(f).length);
    if (only.size && !only.has(id)) continue;
    const chunks = await rawChunks(id, join(CORPUS, 'inputs', f), refresh, lazyEngine);
    const map = maps[id];
    if (!isSeedRender(id) && !map) {
      console.warn(`${id}: real scan without an entry in anon-map.json, fixture NOT written`);
      continue;
    }
    const clean = map ? anonymise(chunks, map) : chunks;
    await mkdir(join(FIXTURES, id), { recursive: true });
    await writeFile(join(FIXTURES, id, 'analyze.json'), `${JSON.stringify({ chunks: clean })}\n`);
    console.log(`${id}: fixture written${map ? ' (anonymised)' : ''}`);
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
