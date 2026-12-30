// Builds the unpacked extension into dist/. No remote code: everything it runs is in the folder.
import { cp, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = fileURLToPath(new URL('..', import.meta.url));
await rm(`${root}dist`, { recursive: true, force: true });
await build({
  entryPoints: ['background', 'content', 'popup'].map((name) => `${root}src/${name}.ts`),
  outdir: `${root}dist`,
  bundle: true,
  format: 'iife',
  target: 'chrome120',
  charset: 'utf8',
});
await cp(`${root}static`, `${root}dist`, { recursive: true });
console.log('dist/ pronta a carregar no browser');
