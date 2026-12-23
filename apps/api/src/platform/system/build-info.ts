import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_LOCALE, textOrCodeIn } from '../../shared/error-catalog';

/**
 * Identidade da build instalada. Os valores são gravados na imagem pelo
 * pipeline de release (`HOME_ERP_BUILD_*`); fora de uma imagem (desenvolvimento)
 * a versão vem do package.json e o resto é `null` — nunca inventado.
 * O digest da imagem só é conhecido depois de a imagem existir, por isso é
 * fornecido em execução por quem a instalou (`HOME_ERP_IMAGE_DIGEST`).
 * Contrato: docs/operations/14-contrato-releases.md
 */
export type Channel = 'stable' | 'beta' | 'development';

export interface BuildInfo {
  schemaVersion: 1;
  product: 'home-erp';
  version: string;
  channel: Channel;
  commit: string | null;
  build: { number: number | null; date: string | null };
  image: { digest: string | null };
}

const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:alpha|beta)\.(?:0|[1-9]\d*)))?$/;
const COMMIT = /^[0-9a-f]{40}$/;
const DIGEST = /^sha256:[0-9a-f]{64}$/;

export function channelOf(version: string): Channel {
  const m = SEMVER.exec(version);
  if (!m) throw new Error(textOrCodeIn(DEFAULT_LOCALE, 'BUILD_VERSION_OUT_OF_CONTRACT', { version }));
  if (!m[4]) return 'stable';
  return m[4].startsWith('beta.') ? 'beta' : 'development';
}

export function readPackageVersion(): string {
  // dist/system → apps/api/package.json (na imagem e em desenvolvimento).
  const raw = readFileSync(join(__dirname, '..', '..', '..', 'package.json'), 'utf8');
  return (JSON.parse(raw) as { version: string }).version;
}

export function loadBuildInfo(env: NodeJS.ProcessEnv = process.env, packageVersion: () => string = readPackageVersion): BuildInfo {
  const version = env.HOME_ERP_BUILD_VERSION?.trim() || packageVersion();
  const commit = env.HOME_ERP_BUILD_COMMIT?.trim().toLowerCase() ?? '';
  const number = Number(env.HOME_ERP_BUILD_NUMBER);
  const dateRaw = env.HOME_ERP_BUILD_DATE?.trim() ?? '';
  const digest = env.HOME_ERP_IMAGE_DIGEST?.trim().toLowerCase() ?? '';
  return {
    schemaVersion: 1,
    product: 'home-erp',
    version,
    channel: channelOf(version),
    commit: COMMIT.test(commit) ? commit : null,
    build: {
      number: Number.isInteger(number) && number >= 1 ? number : null,
      date: dateRaw && !Number.isNaN(Date.parse(dateRaw)) ? new Date(dateRaw).toISOString() : null,
    },
    image: { digest: DIGEST.test(digest) ? digest : null },
  };
}
