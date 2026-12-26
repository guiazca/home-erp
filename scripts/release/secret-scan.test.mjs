// The secret scan is a gate, so it is tested with what it must catch and with
// what it must leave alone. Every value is synthetic and assembled at run time:
// this file must stay clean under the scan it tests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { ROOT } from './packages.mjs';

const SCRIPT = join(ROOT, 'scripts/secret-scan.sh');
const FAKE = 'Zq7'.repeat(8);
const quoted = `"${FAKE}"`;

/** Runs the scan on a throwaway repository that tracks exactly `files`. */
function scan(files, prepare, restore, script = SCRIPT) {
  const dir = mkdtempSync(join(tmpdir(), 'secret-scan-'));
  try {
    const git = (...args) => execFileSync('git', args, { cwd: dir });
    git('init', '-q');
    for (const [file, body] of Object.entries(files)) {
      mkdirSync(join(dir, dirname(file)), { recursive: true });
      writeFileSync(join(dir, file), body);
    }
    git('add', '-f', '-A');
    prepare?.(dir);
    // No stdin and a time limit: a scan that waits for input must fail the test, not hang it.
    const result = spawnSync('bash', [script], { cwd: dir, encoding: 'utf8', input: '', timeout: 60_000 });
    return { status: result.status, output: result.stdout + result.stderr };
  } finally {
    restore?.();
    rmSync(dir, { recursive: true, force: true });
  }
}

/** The finding is expected, and the report must never repeat the value. */
function assertFound(files, value = FAKE) {
  const { status, output } = scan(files);
  assert.equal(status, 1, output);
  assert.match(output, /\[SUSPEITO\]/);
  assert.ok(!output.includes(value), 'the report must not print the value');
}

const pem = (kind) => `-----BEGIN ${kind}PRIVATE KEY-----\n`;
const githubFineGrained = `github_pat_${'A1b2'.repeat(21)}`;
const dockerHub = `dckr_pat_${'A1b2'.repeat(7)}`;

// Assembled, so that no connection string with credentials is ever in this file.
const url = (password) => ['postgresql:', '', `app:${password}@db:5432/app`].join('/');

const mustFind = [
  ['quoted assignment in code', 'a.ts', `const password = ${quoted};\n`],
  ['private key block', 'a.txt', pem('RSA ')],
  ['OpenSSH private key block', 'a.txt', pem('OPENSSH ')],
  // TST-012
  ['connection string with credentials', 'a.md', `DATABASE_URL=${url(FAKE)}\n`],
  ['connection string with a short password', 'a.ts', `const target = '${url('Zq7Zq')}';\n`, 'Zq7Zq'],
  // Known fixtures are excused only when the whole value matches.
  ['a value that only starts like a known fixture', 'a.ts', `const password = 'synthetic-password-123-${FAKE}';\n`],
  ['quoted JSON key', 'config.json', `{ "password": ${quoted} }\n`],
  ['camelCase key', 'a.ts', `const options = { clientSecret: ${quoted} };\n`],
  ['upper-case key in code', 'a.ts', `const API_KEY = ${quoted};\n`],
  ['unquoted environment assignment', 'deploy/prod.env.sample', `SESSION_SECRET=${FAKE}\n`],
  ['exported assignment in a shell script', 'deploy/run.sh', `export RESTIC_PASSWORD=${FAKE}\n`],
  ['list entry in a compose file', 'deploy/compose.yaml', `      - POSTGRES_PASSWORD=${FAKE}\n`],
  ['unquoted YAML value', 'deploy/compose.yaml', `      POSTGRES_PASSWORD: ${FAKE}\n`],
  ['unquoted YAML value, lower-case key', 'config.yml', `  password: ${FAKE}  # database\n`],
  ['GitHub fine-grained token', 'a.md', `${githubFineGrained}\n`, githubFineGrained],
  ['Docker Hub token', 'a.md', `${dockerHub}\n`, dockerHub],
  ['quoted *_TOKEN variable', 'a.sh', `SYSTEM_INFO_TOKEN=${quoted}\n`],
  ['quoted *_TOKEN constant', 'a.ts', `const BACKUP_AGENT_TOKEN = '${FAKE}';\n`],
  ['a comment saying "sample"', 'a.ts', `const secret = ${quoted}; // sample\n`],
  ['a key name that holds a placeholder word', 'a.ts', `const dummySecret = ${quoted};\n`],
  ['a placeholder beside a real value on one line', 'a.ts', `const a = { password: "changeme-changeme", secret: ${quoted} };\n`],
  // Valores construídos aqui para não haver segredo literal no repositório; a subcadeia não desculpa.
  [
    'a random value that contains the word fake',
    'a.ts',
    `const secret = '${'Zq7' + 'fake'}${'Zq7Zq7Zq7'}';\n`,
    'Zq7' + 'fake' + 'Zq7Zq7Zq7',
  ],
  ['a random value that contains xxx', 'a.ts', `const secret = '${'Zq7' + 'xxx'}${'Zq7Zq7Zq7'}';\n`, 'Zq7' + 'xxx' + 'Zq7Zq7Zq7'],
];

for (const [label, file, body, value] of mustFind) {
  test(`finds: ${label}`, () => assertFound({ [file]: body, 'other.txt': 'nothing\n' }, value));
}

for (const file of ['deploy/prod.env', 'apps/api/.env', 'apps/api/.env.local', 'keys/id_rsa', 'keys/id_ed25519']) {
  test(`finds: a tracked file named ${file}`, () => {
    const { status, output } = scan({ [file]: 'X=1\n' });
    assert.equal(status, 1, output);
    assert.ok(output.includes(file), output);
  });
}

test('a report never prints the value, even when only one file is scanned', () => {
  assertFound({ 'a.ts': `const password = ${quoted};\n` });
  assertFound({ 'a.md': `${dockerHub}\n` }, dockerHub);
});

test('finds a secret in a file whose name is not ASCII', () => {
  assertFound({ 'docs/configuração.ts': `const password = ${quoted};\n` });
});

// A scan that could not read something has verified nothing.
test('fails when a tracked file cannot be read', { skip: process.getuid?.() === 0 && 'root reads everything' }, () => {
  const { status, output } = scan({ 'a.txt': 'x\n', 'b.txt': 'x\n' }, (dir) => chmodSync(join(dir, 'b.txt'), 0o000));
  assert.equal(status, 1, output);
  assert.doesNotMatch(output, /Secret scan limpo/);
});

test('fails when the files cannot be listed', () => {
  const { status, output } = scan({ 'a.ts': `const password = ${quoted};\n` }, (dir) => writeFileSync(join(dir, '.git/index'), 'garbage'));
  assert.equal(status, 1, output);
  assert.doesNotMatch(output, /Secret scan limpo|Nada para verificar/);
});

// A folder without search permission looks like a deleted file to `test -f`.
test(
  'fails when a tracked file is inside a folder that cannot be entered',
  { skip: process.getuid?.() === 0 && 'root reads everything' },
  () => {
    let locked;
    const prepare = (dir) => {
      locked = join(dir, 'sub');
      chmodSync(locked, 0o000);
    };
    const { status, output } = scan(
      { 'sub/deep/a.ts': `const password = ${quoted};\n`, 'b.txt': 'x\n' },
      (dir) => prepare(dir),
      () => chmodSync(locked, 0o755),
    );
    assert.equal(status, 1, output);
    assert.doesNotMatch(output, /Secret scan limpo|Nada para verificar/);
  },
);

test('a tracked file deleted from the work tree, or a link to a folder, is not an error', () => {
  const { status, output } = scan({ 'gone/a.txt': 'x\n', 'dir/b.txt': 'x\n' }, (dir) => {
    rmSync(join(dir, 'gone'), { recursive: true });
    symlinkSync('dir', join(dir, 'link'));
    execFileSync('git', ['add', 'link'], { cwd: dir });
  });
  assert.equal(status, 0, output);
});

test('scans a tracked file named "-" instead of reading standard input', () => {
  assertFound({ '-': `const password = ${quoted};\n` });
});

// bash 3.2 (macOS) exits 0 on an unbound variable while an EXIT trap is set: a
// later mistake in the script must not read as a clean scan.
test('an error in the script itself never reads as clean', () => {
  const source = readFileSync(SCRIPT, 'utf8');
  const marker = '# --- Resultado';
  assert.ok(source.includes(marker));
  const dir = mkdtempSync(join(tmpdir(), 'secret-scan-broken-'));
  try {
    const broken = join(dir, 'broken.sh');
    writeFileSync(broken, source.replace(marker, `: "$INJECTED_UNBOUND"\n${marker}`));
    const { status, output } = scan({ 'a.ts': `const password = ${quoted};\n` }, undefined, undefined, broken);
    assert.match(output, /INJECTED_UNBOUND/);
    assert.notEqual(status, 0, output);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('leaves references, placeholders and ordinary code alone', () => {
  const { status, output } = scan({
    '.env.example': 'SESSION_SECRET=changeme-changeme-changeme\n',
    'deploy/.env.example': 'POSTGRES_PASSWORD=\nSESSION_SECRET=<generate-a-long-value>\n',
    'deploy/app.env.tmpl': 'SESSION_SECRET={{ .Value }}\n',
    'deploy/compose.yaml': [
      'secrets:',
      '  environment:',
      '    POSTGRES_PASSWORD: ${POSTGRES_PASSWORD:?required}',
      '    SESSION_SECRET: "${SESSION_SECRET}"',
      '    password: ${{ secrets.DOCKERHUB_TOKEN }}',
      '    POSTGRES_PASSWORD_FILE: /run/secrets/postgres_password',
      '    - RESTIC_PASSWORD=$RESTIC_PASSWORD',
      '',
    ].join('\n'),
    'deploy/run.sh': 'SESSION_SECRET=$(openssl rand -hex 32)\nTOKEN="$1"\nPASSWORD=`cat /run/secrets/x`\n',
    'a.ts': [
      'const password = process.env.DATABASE_PASSWORD;',
      "const secret = 'dummy-session-secret-for-tests';",
      'login({ password: dto.currentPassword });',
      'const passwordSchema = { password: PasswordFieldSchema };',
      '',
    ].join('\n'),
    'a.json': '{ "password": "your-password-here" }\n',
    'a.md': [url('${DB_PASSWORD}'), url('<password>'), url('***'), url('CHANGE_ME_dev_only'), ''].join('\n'),
  });
  assert.equal(status, 0, output);
});

// L11-08: the commit carries the index. A secret staged and then removed from the work tree
// must still be reported.
test('a secret staged and then removed from the work tree is still caught', () => {
  const { status, output } = scan({ 'config.ts': `const password = ${quoted};\n` }, (dir) =>
    writeFileSync(join(dir, 'config.ts'), 'const password = process.env.DB_PASSWORD;\n'),
  );
  assert.equal(status, 1, output);
  assert.match(output, /o índice/);
  assert.ok(!output.includes(FAKE), 'the report must not print the value');
});
