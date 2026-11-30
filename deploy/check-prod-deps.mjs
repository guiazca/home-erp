/**
 * Run by the API image build (deploy/Dockerfile.api) over the node_modules that
 * go into the runtime image: fails when a development dependency declared by the
 * workspace root or by the API is installed (QA-001 SEC-003).
 *
 * A package that is also a production dependency, or that a production package
 * needs as a peer, is allowed only if listed here with its reason.
 */
import { readdirSync, readFileSync } from 'node:fs';

const ALLOWED = new Map([
  // Optional peer of `prisma` and `@prisma/client` (both needed at runtime). The
  // lockfile resolves it, so a frozen production install brings it along.
  ['typescript', 'optional peer of prisma and @prisma/client'],
]);

const manifest = (path) => JSON.parse(readFileSync(path, 'utf8'));
const root = manifest('package.json');
const api = manifest('apps/api/package.json');

let store;
try {
  store = readdirSync('node_modules/.pnpm');
} catch {
  store = [];
}
if (store.length === 0) {
  console.error('[prod-deps] node_modules/.pnpm is missing or empty: nothing was checked');
  process.exit(1);
}

const development = new Set(Object.keys({ ...root.devDependencies, ...api.devDependencies }));
const found = [...development]
  .filter((name) => !(name in (api.dependencies ?? {})) && !ALLOWED.has(name))
  .filter((name) => store.some((entry) => entry.startsWith(`${name.replace('/', '+')}@`)))
  .sort();

if (found.length > 0) {
  console.error(`[prod-deps] development dependencies in the production install: ${found.join(', ')}`);
  process.exit(1);
}
console.log(`[prod-deps] ok: ${store.length} packages, none of the ${development.size} development dependencies`);
