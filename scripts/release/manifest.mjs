#!/usr/bin/env node
// Gera o manifesto a partir de variáveis de ambiente (usado pelo workflow de release).
//   node scripts/release/manifest.mjs manifest.json
import { writeFileSync } from 'node:fs';
import { buildManifest } from './lib.mjs';

const env = process.env;
try {
  const manifest = buildManifest({
    version: env.RELEASE_VERSION,
    commit: env.RELEASE_COMMIT,
    buildNumber: Number(env.RELEASE_BUILD_NUMBER),
    builtAt: env.RELEASE_BUILT_AT,
    repository: env.RELEASE_REPOSITORY,
    imageRepository: env.RELEASE_IMAGE_REPOSITORY,
    runUrl: env.RELEASE_RUN_URL || null,
    digests: { api: env.DIGEST_API, web: env.DIGEST_WEB, backupAgent: env.DIGEST_BACKUP_AGENT },
  });
  const json = `${JSON.stringify(manifest, null, 2)}\n`;
  if (process.argv[2]) writeFileSync(process.argv[2], json);
  else process.stdout.write(json);
} catch (e) {
  console.error(`✖ ${e.message}`);
  process.exit(1);
}
