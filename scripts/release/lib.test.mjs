import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSemver, compareSemver, channelOf, developmentVersion, buildManifest, changelogSection, manifestReleaseTag } from './lib.mjs';

test('parseSemver aceita semver 2.0.0 e recusa o resto', () => {
  assert.deepEqual(parseSemver('1.2.3'), { major: 1, minor: 2, patch: 3, prerelease: [], build: null });
  assert.deepEqual(parseSemver('1.2.3-beta.4').prerelease, ['beta', '4']);
  for (const bad of ['1.2', '01.2.3', 'v1.2.3', '1.2.3-', '1.2.3-01', '', 'latest', '1.2.3.4']) {
    assert.throws(() => parseSemver(bad), /Versão inválida/, bad);
  }
  assert.throws(() => parseSemver(undefined), /Versão inválida/);
});

test('compareSemver segue a precedência do semver.org §11', () => {
  const order = [
    '0.2.0',
    '0.3.0-alpha.0',
    '0.3.0-alpha.2',
    '0.3.0-alpha.10',
    '0.3.0-beta.1',
    '0.3.0-beta.2',
    '0.3.0',
    '0.3.1',
    '0.10.0',
    '1.0.0',
  ];
  for (let i = 0; i < order.length - 1; i++) {
    assert.equal(compareSemver(order[i], order[i + 1]), -1, `${order[i]} < ${order[i + 1]}`);
    assert.equal(compareSemver(order[i + 1], order[i]), 1);
  }
  assert.equal(compareSemver('1.0.0', '1.0.0'), 0);
  assert.equal(compareSemver('1.0.0+a', '1.0.0+b'), 0); // build ignorado
  assert.equal(compareSemver('1.0.0-1', '1.0.0-a'), -1); // numérico < alfanumérico
  assert.equal(compareSemver('1.0.0-a', '1.0.0-a.1'), -1);
});

test('channelOf deriva o canal da versão e recusa formas fora do contrato', () => {
  assert.equal(channelOf('0.3.0'), 'stable');
  assert.equal(channelOf('0.3.0-beta.1'), 'beta');
  assert.equal(channelOf('0.3.0-alpha.42'), 'development');
  for (const bad of ['0.3.0-rc.1', '0.3.0-beta', '0.3.0-beta.1.2', '0.3.0-gamma.1', '0.3.0-dev.1', '0.3.0+abc']) {
    assert.throws(() => channelOf(bad), /Pré-lançamento não suportado|Metadado de build/, bad);
  }
  // Leading zeros are not valid semver at all, so they fail before the channel check.
  assert.throws(() => channelOf('0.3.0-beta.01'), /Versão inválida/);
});

test('developmentVersion exige package.json em -alpha.N e fica abaixo da estável futura', () => {
  assert.equal(developmentVersion('0.3.0-alpha.0', 57), '0.3.0-alpha.57');
  assert.equal(compareSemver(developmentVersion('0.3.0-alpha.0', 57), '0.3.0'), -1);
  assert.throws(() => developmentVersion('0.3.0', 1), /-alpha\.N/);
  assert.throws(() => developmentVersion('0.3.0-beta.1', 1), /-alpha\.N/);
  assert.throws(() => developmentVersion('0.3.0-alpha.0', -1), /Número de build inválido/);
});

const sha = 'a'.repeat(40);
const d = (c) => `sha256:${c.repeat(64)}`;
const input = (over = {}) => ({
  version: '0.3.0',
  commit: sha,
  buildNumber: 12,
  builtAt: '2026-12-01T10:00:00Z',
  repository: 'guiazca/home-erp',
  imageRepository: 'guiazca/home-erp',
  digests: { api: d('1'), web: d('2'), backupAgent: d('3') },
  runUrl: 'https://github.com/guiazca/home-erp/actions/runs/1',
  ...over,
});

test('buildManifest produz o contrato v1 para a estável', () => {
  const m = buildManifest(input());
  assert.equal(m.schemaVersion, 1);
  assert.equal(m.product, 'home-erp');
  assert.equal(m.channel, 'stable');
  assert.equal(m.prerelease, false);
  assert.equal(m.tag, 'v0.3.0');
  assert.equal(m.releasedAt, '2026-12-01T10:00:00.000Z');
  assert.equal(m.images.api.reference, 'guiazca/home-erp:api-0.3.0');
  assert.equal(m.images.backupAgent.tag, 'backup-agent-0.3.0');
  assert.equal(m.images.web.pinnedReference, `guiazca/home-erp@${d('2')}`);
  assert.equal(m.releaseUrl, 'https://github.com/guiazca/home-erp/releases/tag/v0.3.0');
  assert.equal(m.changelogUrl, 'https://github.com/guiazca/home-erp/blob/v0.3.0/CHANGELOG.md');
});

const developmentReleaseUrl = () => buildManifest(input({ version: '0.4.0-alpha.9' })).releaseUrl;

test('buildManifest: beta tem release própria; development usa a rolante', () => {
  const b = buildManifest(input({ version: '0.4.0-beta.2' }));
  assert.equal(b.channel, 'beta');
  assert.equal(b.prerelease, true);
  assert.equal(b.releaseUrl, 'https://github.com/guiazca/home-erp/releases/tag/v0.4.0-beta.2');
  assert.equal(developmentReleaseUrl(), 'https://github.com/guiazca/home-erp/releases/tag/channel-development');
  const dev = buildManifest(input({ version: '0.4.0-alpha.9' }));
  assert.equal(dev.channel, 'development');
  assert.equal(dev.tag, null);
  assert.equal(b.tag, 'v0.4.0-beta.2');
  assert.equal(dev.changelogUrl, `https://github.com/guiazca/home-erp/blob/${sha}/CHANGELOG.md`);
  assert.equal(manifestReleaseTag('stable', '1.0.0'), 'v1.0.0');
});

test('buildManifest recusa entradas incompletas ou incoerentes', () => {
  assert.throws(() => buildManifest(input({ digests: { api: d('1'), web: d('2') } })), /backupAgent/);
  assert.throws(() => buildManifest(input({ digests: { api: 'sha256:abc', web: d('2'), backupAgent: d('3') } })), /api/);
  assert.throws(() => buildManifest(input({ commit: 'abc' })), /Commit/);
  assert.throws(() => buildManifest(input({ buildNumber: 0 })), /build/);
  assert.throws(() => buildManifest(input({ builtAt: 'ontem' })), /Data/);
  assert.throws(() => buildManifest(input({ channel: 'beta' })), /não corresponde/);
  assert.throws(() => buildManifest(input({ version: '0.3.0-rc.1' })), /Pré-lançamento não suportado/);
});

test('changelogSection extrai só a secção pedida', () => {
  const log =
    '# Changelog\n\n## [Não lançado]\n\nx\n\n## [0.3.0] — 2026-12-01\n\n### Adicionado\n\n- a\n\n## [0.2.0] — 2026-11-22\n\n- b\n';
  assert.equal(changelogSection(log, '0.3.0'), '### Adicionado\n\n- a');
  assert.equal(changelogSection(log, '0.2.0'), '- b');
  assert.equal(changelogSection(log, '0.2'), null);
  assert.equal(changelogSection(log, '9.9.9'), null);
});

test('developmentVersion recusa buildNumber 0, como buildManifest (L11-27)', () => {
  assert.throws(() => developmentVersion('0.3.0-alpha.0', 0), /Número de build inválido/);
});
