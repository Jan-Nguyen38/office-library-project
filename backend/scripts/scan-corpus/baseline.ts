// Prints the scan corpus scores and rewrites test/fixtures/scan/baseline.json (spec §4.4).
//   npm run scan:baseline            rewrite the baseline (commit it with the change that moved the scores)
//   npm run scan:baseline -- --check print the table and the regressions only
import { existsSync, readFileSync, writeFileSync } from 'fs';
import { Baseline, BASELINE, loadSamples, PROPS, regressions, scoreSample } from '../../test/scan-corpus/corpus';

const check = process.argv.includes('--check');
const current: Baseline = {};
for (const s of loadSamples()) current[s.id] = scoreSample(s);

const cell = (hit: number, total: number) => (total ? `${hit}/${total}` : '-');
const rows = Object.entries(current).map(([id, s]) => ({
  sample: id,
  ...Object.fromEntries(PROPS.map((p) => [p, cell(s.tally[p].hit, s.tally[p].total)])),
  cer: s.cer,
}));
console.table(rows);

const previous = existsSync(BASELINE) ? (JSON.parse(readFileSync(BASELINE, 'utf8')) as Baseline) : {};
const diff = regressions(current, previous);
if (diff.length) console.log(`Changes that would fail the suite:\n  ${diff.join('\n  ')}`);

if (!check) {
  writeFileSync(BASELINE, `${JSON.stringify(current, null, 2)}\n`);
  console.log('baseline.json written');
}
