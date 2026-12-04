// Replaces personal data in recorded OCR results before they are committed (spec §9).
// Replacements must have the same length in UTF-16 code units, so Azure's span offsets stay valid.

export type AnonMap = Record<string, string>;

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function compile(map: AnonMap): Array<[RegExp, string]> {
  return Object.entries(map).map(([from, to]) => {
    const a = from.normalize('NFC');
    const b = to.normalize('NFC');
    if (a.length !== b.length) {
      throw new Error(`anon-map: replacement for a ${a.length}-unit token has ${b.length} units (must be equal)`);
    }
    // Whole tokens only, so "Nhân" does not touch "nhận" or "Nhânviên"
    return [new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(a)}(?![\\p{L}\\p{N}])`, 'gu'), b];
  });
}

function walk(value: unknown, rules: Array<[RegExp, string]>): unknown {
  if (typeof value === 'string') {
    let s = value;
    for (const [re, to] of rules) s = s.replace(re, to);
    return s;
  }
  if (Array.isArray(value)) return value.map((v) => walk(v, rules));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, walk(v, rules)]));
  }
  return value;
}

export function anonymise<T>(data: T, map: AnonMap): T {
  const rules = compile(map);
  const out = walk(data, rules) as T;
  // Fail closed: no original token may survive anywhere in the output
  const text = JSON.stringify(out);
  for (const [re] of rules) {
    re.lastIndex = 0;
    if (re.test(text)) throw new Error('anon-map: a personal token is still present after anonymisation');
  }
  return out;
}
