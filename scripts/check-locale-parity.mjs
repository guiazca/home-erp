// Checks that every locale catalogue mirrors pt-PT: same files, same keys,
// same {{placeholders}}. Plural suffixes (_one, _few, _many, _other, ...) are
// allowed to differ because each language has its own CLDR plural categories.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('../packages/i18n/locales/', import.meta.url).pathname;
const SOURCE = 'pt-PT';
const TARGETS = process.argv.slice(2).length ? process.argv.slice(2) : ['pt-BR', 'en', 'es', 'pl'];
const PLURAL = /_(zero|one|two|few|many|other)$/;
const PLACEHOLDER = /\{\{\s*([\w.]+)\s*\}\}/g;

function flatten(value, prefix = '', out = new Map()) {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const [k, v] of Object.entries(value)) flatten(v, prefix ? `${prefix}.${k}` : k, out);
  } else {
    out.set(prefix, value);
  }
  return out;
}

function placeholders(text) {
  return [...String(text).matchAll(PLACEHOLDER)]
    .map((m) => m[1])
    .sort()
    .join(',');
}

function loadTree(locale) {
  const dir = join(root, locale);
  const files = readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort();
  const tree = new Map();
  for (const f of files) {
    const path = join(dir, f);
    if (!statSync(path).isFile()) continue;
    try {
      tree.set(f, flatten(JSON.parse(readFileSync(path, 'utf8'))));
    } catch (error) {
      tree.set(f, error);
    }
  }
  return tree;
}

const source = loadTree(SOURCE);
const problems = [];

for (const [file, value] of source) {
  if (value instanceof Error) problems.push(`${SOURCE}/${file}: ${value.message}`);
}

for (const locale of TARGETS) {
  const target = loadTree(locale);

  for (const file of source.keys()) {
    if (!target.has(file)) {
      problems.push(`${locale}/${file}: missing file`);
      continue;
    }
    const tgt = target.get(file);
    if (tgt instanceof Error) {
      problems.push(`${locale}/${file}: invalid JSON: ${tgt.message}`);
      continue;
    }
    const src = source.get(file);

    const baseKeys = (map) => new Set([...map.keys()].filter((k) => !k.startsWith('languageName')).map((k) => k.replace(PLURAL, '')));
    const srcBase = baseKeys(src);
    const tgtBase = baseKeys(tgt);

    for (const k of srcBase) if (!tgtBase.has(k)) problems.push(`${locale}/${file}: missing key "${k}"`);
    for (const k of tgtBase) if (!srcBase.has(k)) problems.push(`${locale}/${file}: extra key "${k}"`);

    for (const [k, srcVal] of src) {
      if (k.startsWith('languageName')) continue;
      const base = k.replace(PLURAL, '');
      // Compare placeholders against the value of the same key in the target.
      const tgtVal = tgt.get(k) ?? [...tgt].find(([tk]) => tk.replace(PLURAL, '') === base)?.[1];
      if (tgtVal === undefined) continue;
      if (typeof srcVal === 'string' && typeof tgtVal === 'string' && placeholders(srcVal) !== placeholders(tgtVal)) {
        problems.push(
          `${locale}/${file}: placeholders differ for "${k}" (pt-PT: [${placeholders(srcVal)}], ${locale}: [${placeholders(tgtVal)}])`,
        );
      }
    }
  }

  for (const file of target.keys()) {
    if (!source.has(file)) problems.push(`${locale}/${file}: file not in ${SOURCE}`);
  }
}

if (problems.length) {
  console.error(`Locale parity: ${problems.length} problem(s)`);
  for (const p of problems) console.error(' - ' + p);
  process.exit(1);
}
console.log(`Locale parity OK: ${source.size} files × ${TARGETS.join(', ')} match ${SOURCE}.`);
