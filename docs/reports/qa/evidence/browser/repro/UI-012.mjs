// UI-012 (WCAG 1.4.11): the boundary of text fields/selects has less than 3:1 contrast in both themes.
import { run, setup, browser, open, press, finish } from './_common.mjs';
import { readFileSync } from 'node:fs';
const CHECK = readFileSync(new URL('../lib/a11y.js', import.meta.url), 'utf8');
run(async () => {
  await setup();
  const b = await browser(); const out = {};
  for (const theme of ['light', 'dark']) {
    await b.theme(theme); await open(b, '/contas'); await press(b, 'Nova conta');
    out[theme] = (await b.evaluate(CHECK)).boundaryFailures.filter((f) => f.el !== 'button');
  }
  await finish(b, out.light.length + out.dark.length > 0, { fieldBoundaryFailures: out });
});
