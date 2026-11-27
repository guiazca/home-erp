#!/usr/bin/env node
// Runs the audited scripts/ci-scope.sh against synthetic change lists, each in a
// throwaway git repository under this audit folder. Read-only for the project.
//   node ci-scope-cases.mjs <path to ci-scope.sh> <scratch dir>
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const [script, scratch] = process.argv.slice(2);

function run(label, files, { base, rename, shallow } = {}) {
  const dir = mkdtempSync(join(scratch, 'scope-'));
  const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...a], { cwd: dir, encoding: 'utf8' });
  const put = (f, body) => {
    mkdirSync(join(dir, dirname(f)), { recursive: true });
    writeFileSync(join(dir, f), body);
  };
  try {
    git('init', '-q');
    if (rename) put(rename[0], 'same content\n');
    git('add', '-A');
    git('commit', '-q', '--allow-empty', '-m', 'base');
    const head = git('rev-parse', 'HEAD').trim();
    if (rename) {
      mkdirSync(join(dir, dirname(rename[1])), { recursive: true });
      git('mv', rename[0], rename[1]);
    }
    for (const f of files) put(f, `x ${f}\n`);
    git('add', '-A');
    git('commit', '-q', '--allow-empty', '-m', 'change');
    const r = spawnSync('bash', [script, base ? base(git, head) : head], { cwd: dir, encoding: 'utf8' });
    const out = r.stdout.trim().split('\n').join(' ');
    console.log([label, files.join(' ') || (rename ? rename.join(' -> ') : '-'), `exit=${r.status}`, out, r.stderr.trim().split('\n')[0] || ''].join('\t'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

run('docs only', ['docs/a.md']);
run('web only', ['apps/web/src/App.tsx']);
run('api only', ['apps/api/src/x.ts']);
run('backup agent code', ['apps/backup-agent/src/jobs.ts']);
run('restore script (shell)', ['deploy/scripts/restore-live.sh']);
run('backup lib (shell)', ['deploy/scripts/lib.sh']);
run('access reconcile SQL', ['deploy/scripts/reconcile-access.sql']);
run('API Dockerfile', ['deploy/Dockerfile.api']);
run('API entrypoint (runs migrations)', ['deploy/api-entrypoint.sh']);
run('production compose', ['deploy/compose.prod.yaml']);
run('nginx config', ['deploy/nginx.conf']);
run('dev compose', ['compose.yaml']);
run('secret scan script', ['scripts/secret-scan.sh']);
run('release manifest script', ['scripts/release/manifest.mjs']);
run('release workflow', ['.github/workflows/release.yml']);
run('new workflow file', ['.github/workflows/extra.yml']);
run('smoke suite', ['scripts/smoke-test.sh']);
run('eslint config', ['eslint.config.mjs']);
run('npmrc (changes install)', ['.npmrc']);
run('dockerignore (changes image)', ['.dockerignore']);
run('markdown inside docs', ['docs/operations/14-contrato-releases.md']);
run('non-markdown under docs/', ['docs/tool.ts']);
run('CHANGELOG only (release check reads it)', ['CHANGELOG.md']);
run('markdown file inside API sources', ['apps/api/src/template.md']);
run('markdown migration note + nothing', ['apps/api/prisma/notes.md']);
run('rename API file into docs/', [], { rename: ['apps/api/src/guard.ts', 'docs/guard.ts'] });
// Base that is an ancestor-less sibling: a force push that rewrote main.
run('base = unknown sha', ['docs/a.md'], { base: () => 'a'.repeat(40) });
run('base = HEAD itself (empty diff)', ['apps/api/src/x.ts'], { base: (git) => git('rev-parse', 'HEAD').trim() });
run('base on unrelated history (no merge base)', ['apps/api/src/x.ts'], {
  base: (git) => {
    const tree = git('rev-parse', 'HEAD^{tree}').trim();
    return git('commit-tree', tree, '-m', 'orphan').trim();
  },
});
