import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
const readme = readFileSync(new URL('./README.md', import.meta.url), 'utf8');

/** Tokens listed in the README table of "Tokens usados por cada componente". */
function listedTokens(): string[] {
  const section = readme.slice(readme.indexOf('## Tokens usados por cada componente'));
  const rows = section.split('\n').filter((line) => line.startsWith('| `'));
  return [...new Set(rows.flatMap((row) => [...row.matchAll(/`(--[a-z0-9-]+)`/g)].map((m) => m[1]!)))];
}

describe('tokens listados por componente (ui/README.md)', () => {
  const tokens = listedTokens();

  it('the table lists tokens', () => {
    expect(tokens.length).toBeGreaterThan(20);
  });

  it.each(tokens)('%s is defined in styles.css', (token) => {
    expect(css).toMatch(new RegExp(`${token}:\\s`));
  });
});
