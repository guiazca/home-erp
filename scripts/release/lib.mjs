// Lógica pura de versionamento e manifesto de releases. Sem dependências, sem I/O
// de rede: tudo o que decide o que é uma versão válida, em que canal cai e o que
// o manifesto diz está aqui, para ser testado (lib.test.mjs).
// Contrato: docs/operations/14-contrato-releases.md

export const PRODUCT = 'home-erp';
export const MANIFEST_SCHEMA_VERSION = 1;
export const CHANNELS = ['development', 'beta', 'stable'];

// Semantic Versioning 2.0.0 (regex oficial de semver.org).
const SEMVER =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+([0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*))?$/;

export function parseSemver(input) {
  if (typeof input !== 'string') throw new Error(`Versão inválida: ${String(input)}`);
  const m = SEMVER.exec(input);
  if (!m) throw new Error(`Versão inválida (não é semver 2.0.0): ${input}`);
  return {
    major: Number(m[1]),
    minor: Number(m[2]),
    patch: Number(m[3]),
    prerelease: m[4] ? m[4].split('.') : [],
    build: m[5] ?? null,
  };
}

/** Precedência semver 2.0.0 (§11). O metadado de build (+...) é ignorado. */
export function compareSemver(a, b) {
  const x = parseSemver(a);
  const y = parseSemver(b);
  for (const k of ['major', 'minor', 'patch']) {
    if (x[k] !== y[k]) return x[k] < y[k] ? -1 : 1;
  }
  if (x.prerelease.length === 0 && y.prerelease.length === 0) return 0;
  if (x.prerelease.length === 0) return 1; // versão estável > pré-lançamento
  if (y.prerelease.length === 0) return -1;
  const n = Math.max(x.prerelease.length, y.prerelease.length);
  for (let i = 0; i < n; i++) {
    const p = x.prerelease[i];
    const q = y.prerelease[i];
    if (p === undefined) return -1;
    if (q === undefined) return 1;
    if (p === q) continue;
    const pNum = /^\d+$/.test(p);
    const qNum = /^\d+$/.test(q);
    if (pNum && qNum) return Number(p) < Number(q) ? -1 : 1;
    if (pNum) return -1; // identificadores numéricos < alfanuméricos
    if (qNum) return 1;
    return p < q ? -1 : 1;
  }
  return 0;
}

/**
 * Canal de uma versão, decidido só pelo pré-lançamento:
 *   1.2.3            → stable
 *   1.2.3-beta.N     → beta
 *   1.2.3-alpha.N      → development
 * Qualquer outra forma (rc, alpha, +build) é recusada: um só caminho por canal.
 */
export function channelOf(version) {
  const v = parseSemver(version);
  if (v.build !== null) throw new Error(`Metadado de build (+) não é permitido em versões de release: ${version}`);
  if (v.prerelease.length === 0) return 'stable';
  const [id, n, ...rest] = v.prerelease;
  if (rest.length === 0 && /^(0|[1-9]\d*)$/.test(n ?? '')) {
    if (id === 'beta') return 'beta';
    if (id === 'alpha') return 'development';
  }
  throw new Error(`Pré-lançamento não suportado: ${version} (use X.Y.Z, X.Y.Z-beta.N ou X.Y.Z-alpha.N)`);
}

export const tagOf = (version) => `v${version}`;

/** Versão da build de desenvolvimento: X.Y.Z-alpha.<buildNumber>; parte de um X.Y.Z-alpha.N do package.json. */
export function developmentVersion(packageVersion, buildNumber) {
  if (channelOf(packageVersion) !== 'development') {
    throw new Error(`O package.json tem de estar em X.Y.Z-alpha.N para construir o canal development (está em ${packageVersion}).`);
  }
  if (!Number.isInteger(buildNumber) || buildNumber < 0) throw new Error('Número de build inválido.');
  const v = parseSemver(packageVersion);
  return `${v.major}.${v.minor}.${v.patch}-alpha.${buildNumber}`;
}

const DIGEST = /^sha256:[0-9a-f]{64}$/;
const COMMIT = /^[0-9a-f]{40}$/;
const SERVICES = [
  ['api', 'api'],
  ['web', 'web'],
  ['backupAgent', 'backup-agent'],
];

/** Release do GitHub de uma build: a própria versão (estável, beta) ou a rolante de development. */
export function manifestReleaseTag(channel, version) {
  return channel === 'development' ? 'channel-development' : tagOf(version);
}

/**
 * Constrói o manifesto (schemaVersion 1). Falha se faltar um digest ou se o
 * commit/versão não forem válidos: nunca se publica um manifesto incompleto.
 */
export function buildManifest({ version, commit, buildNumber, builtAt, repository, imageRepository, digests, runUrl = null, channel }) {
  const derived = channelOf(version);
  if (channel !== undefined && channel !== derived) {
    throw new Error(`O canal ${channel} não corresponde à versão ${version} (canal ${derived}).`);
  }
  if (!COMMIT.test(commit ?? '')) throw new Error('Commit inválido (esperado SHA-1 de 40 hex).');
  if (!Number.isInteger(buildNumber) || buildNumber < 1) throw new Error('Número de build inválido.');
  if (Number.isNaN(Date.parse(builtAt))) throw new Error('Data de build inválida.');
  if (!/^[\w.-]+\/[\w.-]+$/.test(repository ?? '')) throw new Error('Repositório inválido (esperado dono/nome).');
  if (!/^[\w.-]+\/[\w.-]+$/.test(imageRepository ?? '')) throw new Error('Repositório de imagens inválido.');

  const images = {};
  for (const [key, prefix] of SERVICES) {
    const digest = digests?.[key];
    if (!DIGEST.test(digest ?? '')) throw new Error(`Digest em falta ou inválido para ${key}.`);
    const tag = `${prefix}-${version}`;
    images[key] = {
      repository: imageRepository,
      tag,
      reference: `${imageRepository}:${tag}`,
      digest,
      pinnedReference: `${imageRepository}@${digest}`,
      platforms: ['linux/amd64'],
    };
  }

  const releaseTag = manifestReleaseTag(derived, version);
  const base = `https://github.com/${repository}`;
  return {
    schemaVersion: MANIFEST_SCHEMA_VERSION,
    product: PRODUCT,
    channel: derived,
    version,
    // Só estável e beta têm tag Git; o canal development é publicado sem tag.
    tag: derived === 'development' ? null : tagOf(version),
    prerelease: derived !== 'stable',
    releasedAt: new Date(builtAt).toISOString(),
    commit,
    build: { number: buildNumber, date: new Date(builtAt).toISOString(), runUrl },
    releaseUrl: `${base}/releases/tag/${releaseTag}`,
    changelogUrl: `${base}/blob/${derived === 'development' ? commit : tagOf(version)}/CHANGELOG.md`,
    images,
  };
}

/** Secção do CHANGELOG para uma versão ("## [1.2.3] — ..."). Devolve null se não existir. */
export function changelogSection(changelog, version) {
  const lines = changelog.split('\n');
  const head = new RegExp(`^## \\[${version.replace(/[.+*?^${}()|[\]\\]/g, '\\$&')}\\](\\s|$)`);
  const start = lines.findIndex((l) => head.test(l));
  if (start === -1) return null;
  let end = lines.findIndex((l, i) => i > start && /^## \[/.test(l));
  if (end === -1) end = lines.length;
  return lines
    .slice(start + 1, end)
    .join('\n')
    .trim();
}
