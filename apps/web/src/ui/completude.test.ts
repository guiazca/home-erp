// @vitest-environment node
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// The design system is complete when every component exported by the barrel has a story
// with autodocs (a documentation page). A new component without one fails here.

const here = dirname(fileURLToPath(import.meta.url));

function exportedComponents(): string[] {
  const barrel = readFileSync(join(here, 'index.tsx'), 'utf8');
  const names: string[] = [];
  for (const match of barrel.matchAll(/export\s*\{([^}]+)\}\s*from/g)) {
    for (const raw of (match[1] ?? '').split(',')) {
      const name = raw.trim();
      if (!name || name.startsWith('type ')) continue; // types are not components
      names.push(name);
    }
  }
  // Functions and helpers (lowercase, e.g. problemMessage) are not components.
  return names.filter((name) => /^[A-Z]/.test(name));
}

function storyFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    return statSync(path).isDirectory() ? storyFiles(path) : path.endsWith('.stories.tsx') ? [path] : [];
  });
}

/** Components that have at least one story file with autodocs. */
function documented(): Set<string> {
  const found = new Set<string>();
  for (const file of storyFiles(join(here, 'stories'))) {
    const source = readFileSync(file, 'utf8');
    if (!source.includes("tags: ['autodocs']")) continue;
    for (const match of source.matchAll(/component:\s*(\w+)/g)) found.add(match[1] ?? '');
  }
  return found;
}

describe('completude do design system', () => {
  const components = exportedComponents();

  it('o barril exporta componentes', () => {
    expect(components.length).toBeGreaterThan(10);
  });

  it.each(components)('%s tem história com documentação (autodocs)', (name) => {
    expect(documented(), `falta história com autodocs para ${name}`).toContain(name);
  });
});
