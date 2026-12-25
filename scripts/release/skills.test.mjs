// Guards for the project skills (skills/): one source, discoverable by Claude Code
// (.claude/skills) and Codex (.agents/skills) through relative symlinks, working
// links, and every QA-001 identifier classified in a defect reference.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, lstatSync, readFileSync, readdirSync, readlinkSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { ROOT } from './packages.mjs';

const SKILLS = join(ROOT, 'skills');
const CLASSES = join(SKILLS, 'home-erp-development/references/classes');
const CATALOGUE = join(ROOT, 'docs/reports/qa/catalogo-de-defeitos.md');
const names = readdirSync(SKILLS, { withFileTypes: true })
  .filter((e) => e.isDirectory())
  .map((e) => e.name)
  .sort();

const markdownUnder = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? markdownUnder(join(dir, e.name)) : e.name.endsWith('.md') ? [join(dir, e.name)] : [],
  );

test('the three project skills exist, with matching names, a trigger description and a short body', () => {
  assert.deepEqual(names, [
    'home-erp-coverage-gaps',
    'home-erp-development',
    'home-erp-review',
    'home-erp-security-audit',
    'home-erp-testing',
  ]);
  for (const name of names) {
    const text = readFileSync(join(SKILLS, name, 'SKILL.md'), 'utf8');
    const front = /^---\n([\s\S]*?)\n---\n/.exec(text);
    assert.ok(front, `${name}: frontmatter`);
    assert.match(front[1], new RegExp(`^name: ${name}$`, 'm'));
    const description = /^description: (.+)$/m.exec(front[1])?.[1] ?? '';
    assert.match(description, /^Usar quando /, `${name}: the description says when to use it`);
    assert.ok(description.length <= 1024, `${name}: description too long`);
    // SKILL.md routes to the references; detail belongs there.
    assert.ok(text.split('\n').length <= 80, `${name}: SKILL.md must stay short`);
  }
});

for (const tool of ['.claude/skills', '.agents/skills']) {
  test(`${tool} holds only relative links to skills/`, () => {
    // Dot files (.DS_Store) are the operating system's, not skills.
    assert.deepEqual(
      readdirSync(join(ROOT, tool))
        .filter((n) => !n.startsWith('.'))
        .sort(),
      names,
    );
    for (const name of names) {
      const link = join(ROOT, tool, name);
      assert.ok(lstatSync(link).isSymbolicLink(), `${tool}/${name} must be a symlink, never a copy`);
      assert.equal(readlinkSync(link), `../../skills/${name}`);
      assert.ok(existsSync(join(link, 'SKILL.md')), `${tool}/${name} does not resolve`);
    }
  });
}

test('every relative link inside the skills points to a file that exists', () => {
  const broken = [];
  for (const file of markdownUnder(SKILLS)) {
    for (const [, target] of readFileSync(file, 'utf8').matchAll(/\]\(([^)\s]+)\)/g)) {
      if (/^(https?:|mailto:|#)/.test(target)) continue;
      if (!existsSync(join(dirname(file), target.split('#')[0]))) broken.push(`${relative(ROOT, file)} -> ${target}`);
    }
  }
  assert.deepEqual(broken, []);
});

// Classified, not proven prevented: this only guarantees that no catalogued defect
// is left outside the references when the catalogue grows.
test('every identifier in the defect catalogue is cited in a defect class reference', () => {
  const identifiers = [
    ...readFileSync(CATALOGUE, 'utf8').matchAll(
      /^\| ((?:SEC|BKP|IMP|XIMP|TRC|FIN|DOM|CON|UI|PRF|TST)-\d{3}) \| (?:P[0-3] \||[^|]+\| [^|]+\|)/gm,
    ),
  ].map((m) => m[1]);
  const catalogued = [...new Set(identifiers)];
  assert.ok(catalogued.length >= 143, `expected the full catalogue, found ${catalogued.length}`);
  const cited = new Set();
  for (const file of markdownUnder(CLASSES)) {
    // The boundary keeps "XSEC-002" from counting as "SEC-002".
    for (const [id] of readFileSync(file, 'utf8').matchAll(/\b(?:SEC|BKP|IMP|XIMP|TRC|FIN|DOM|CON|UI|PRF|TST)-\d{3}\b/g)) cited.add(id);
  }
  assert.deepEqual(catalogued.filter((id) => !cited.has(id)).sort(), []);
});

const KNOWN_WITHOUT_ORIGIN = new Set([
  'backups-restauro.md / Vazio com êxito e nomes repetidos',
  'backups-restauro.md / Depois do restauro, o serviço volta a funcionar',
  'integridade-financeira.md / Um pagamento que repete um movimento já importado',
  'seguranca-permissoes.md / Retirar o acesso e sair acontecem mesmo',
]);
const NOTES = new Set(['Para um módulo novo', 'Para módulos não financeiros', 'Aprendizagens da própria auditoria e remediação']);

test('every defect class is routed to, and each of its sections serves developer, QA and reviewer', () => {
  const routing = readFileSync(join(SKILLS, 'home-erp-development/SKILL.md'), 'utf8');
  const problems = [];
  for (const file of markdownUnder(CLASSES)) {
    const name = relative(CLASSES, file);
    if (!routing.includes(`](references/classes/${name})`)) problems.push(`${name}: not in the routing table`);
    const all = readFileSync(file, 'utf8').split(/^## /m).slice(1);
    // Every section is a defect pattern, except these notes.
    const sections = all.filter((s) => !NOTES.has(s.split('\n')[0]));
    for (const section of sections) {
      const heading = section.split('\n')[0];
      // Known gaps, found when the check became per section (senior review, group 2, L11-20). Their
      // QA-001 origin is not recorded in the skill yet; the list must shrink, never grow.
      if (!/^QA-001:/m.test(section) && !KNOWN_WITHOUT_ORIGIN.has(`${name} / ${heading}`)) {
        problems.push(`${name} / ${heading}: no QA-001 origin`);
      }
      for (const role of ['Prevenir', 'Detetar', 'Rever']) {
        if (!section.includes(`**${role}:**`)) problems.push(`${name} / ${section.split('\n')[0]}: no ${role}`);
      }
    }
  }
  assert.deepEqual(problems, []);
});

// Which rules apply, and what is only proposed, is checked before any task.
test('every skill sends the agent to the checks that precede any task', () => {
  for (const name of names) {
    assert.match(readFileSync(join(SKILLS, name, 'SKILL.md'), 'utf8'), /\]\([^)]*references\/antes-de-comecar\.md\)/, name);
  }
});

// A new command is not safe by default: it has to be classified in the target map,
// either as having no external target or with what selects its target.
test('every root package.json script is classified in the safe environment procedure', () => {
  const procedure = readFileSync(join(SKILLS, 'home-erp-testing/references/ambientes.md'), 'utf8');
  const scripts = Object.keys(JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).scripts);
  // Classified means listed as having no external target, or named in the first
  // column of the target map; a mention in prose does not count. This cannot prove
  // that the classification is right, and workspace scripts are not covered.
  const safeList = /\*\*Sem alvo externo\*\*([\s\S]*?)\*\*Tudo o que não esteja/.exec(procedure)?.[1];
  assert.ok(safeList, 'the list of commands without an external target');
  const firstColumn = procedure
    .split('\n')
    .filter((line) => line.startsWith('| '))
    .map((line) => line.split('|')[1])
    .join('\n');
  const classified = `${safeList}\n${firstColumn}`;
  // `pnpm smoke` must not be satisfied by the mention of `pnpm smoke:isolation`.
  const named = (name) => new RegExp(`pnpm ${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w:-])`).test(classified);
  assert.deepEqual(
    scripts.filter((name) => !named(name)),
    [],
  );
});

// The skills guide; they must not turn into a checklist applied to every change.
test('every skill points to the proportionality principle', () => {
  for (const name of names) {
    assert.match(readFileSync(join(SKILLS, name, 'SKILL.md'), 'utf8'), /\]\([^)]*proporcao\.md\)/, name);
  }
});
