// Guarda de texto fixo (ADR-0036, ponto 2): texto em português escrito no código,
// fora do catálogo packages/i18n. Lê a árvore sintática com o TypeScript, que já é
// dependência de desenvolvimento do repositório: comentários, identificadores e
// ficheiros de teste ficam de fora sem heurísticas de texto.
//
// Uso (à mão, nesta fase; o CI só o liga quando o scan der zero, issue #450 fase 2):
//   node scripts/i18n/check-hardcoded-text.mjs api|web            sai com 1 se houver achados
//   node scripts/i18n/check-hardcoded-text.mjs api|web --por-ecra  conta os achados por ficheiro
//
// As exceções estão em scripts/i18n/exceptions.json: cada uma fixa um ficheiro, uma
// linha e um texto, com o motivo. Uma exceção que já não casa com código real é erro.

import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const here = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = join(here, '..', '..');

/** Raízes lidas por área. O catálogo em packages/i18n fica fora de propósito. */
export const AREAS = {
  api: 'apps/api/src',
  web: 'apps/web/src',
};

/** Ficheiros que não chegam ao utilizador: testes, histórias e suportes de teste. */
export function isExcludedFile(name) {
  return (
    /\.(spec|test|itest)\.tsx?$/.test(name) ||
    /\.stories\.tsx?$/.test(name) ||
    /\.d\.ts$/.test(name) ||
    name === 'test-setup.ts' ||
    name === 'test-utils.tsx'
  );
}

// Acentos do português e palavras funcionais que quase nunca aparecem em código.
const ACCENT = /[áàâãéêíóôõúçÁÀÂÃÉÊÍÓÔÕÚÇ]/;
const PT_WORDS =
  /\b(não|para|uma|erro|sem|pelo|pela|também|obrigatório|inválido|guardar|cancelar|carregar|nenhum|nenhuma|está|estão|pode|podem|foram|são)\b/i;
// Contrações e preposições sem acento (#450, fase 1). Só contam junto com uma palavra
// que o inglês não usa: «to do» e «do it» em inglês não podem dar falso positivo.
// «num» e «numa» saíram: «num» é a classe CSS de alinhamento numérico no código.
const PT_CONTRACTIONS = /\b(do|da|dos|das|ao|aos|entre|sobre|desde)\b/;
const PT_HINT = /\b(acima|abaixo|esperado|valor|conta|cada|todos|todas|mais|menos|dados|nome|pagamento|encargos)\b/i;

/** Um texto parece português de utilizador. */
export function looksPortuguese(text) {
  return ACCENT.test(text) || PT_WORDS.test(text) || (PT_CONTRACTIONS.test(text) && PT_HINT.test(text));
}

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      if (name === 'node_modules' || name === 'dist') continue;
      yield* walk(full);
    } else if (/\.(tsx?)$/.test(name) && !isExcludedFile(name)) {
      yield full;
    }
  }
}

/** Literais de um ficheiro: strings, modelos sem interpolação, partes de modelos e texto JSX. */
export function literalsOf(file, text) {
  const kind = file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind);
  const found = [];

  const add = (node, value) => {
    const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
    found.push({ line: line + 1, text: value });
  };

  // Nomes de módulo e chamadas de carregamento não são texto de utilizador.
  const isModuleSpecifier = (node) => {
    const parent = node.parent;
    if (!parent) return false;
    if (ts.isImportDeclaration(parent) || ts.isExportDeclaration(parent)) return true;
    if (ts.isImportTypeNode(parent) || ts.isExternalModuleReference(parent)) return true;
    if (ts.isCallExpression(parent) && parent.expression.getText(source) === 'require') return true;
    if (ts.isCallExpression(parent) && parent.expression.kind === ts.SyntaxKind.ImportKeyword) return true;
    return false;
  };

  const visit = (node) => {
    if (ts.isStringLiteral(node) && !isModuleSpecifier(node)) add(node, node.text);
    else if (ts.isNoSubstitutionTemplateLiteral(node)) add(node, node.text);
    else if (ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) add(node, node.text);
    else if (ts.isJsxText(node)) {
      const value = node.text.trim();
      if (value) add(node, value);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

/** Exceções: {file, line, text, reason}. Sem motivo ou sem ficheiro, o carregamento falha. */
export function loadExceptions(path = join(here, 'exceptions.json')) {
  if (!existsSync(path)) return [];
  const entries = JSON.parse(readFileSync(path, 'utf8'));
  for (const entry of entries) {
    if (!entry.file || !Number.isInteger(entry.line) || typeof entry.text !== 'string' || !entry.reason) {
      throw new Error(`exceção incompleta (precisa de file, line, text e reason): ${JSON.stringify(entry)}`);
    }
  }
  return entries;
}

/** Todos os literais em português de uma área, sem exceções aplicadas. */
export function rawFindings({ area, root = REPO_ROOT }) {
  const base = join(root, AREAS[area]);
  const findings = [];
  for (const full of walk(base)) {
    const file = relative(root, full).split(sep).join('/');
    const text = readFileSync(full, 'utf8');
    for (const { line, text: value } of literalsOf(full, text)) {
      if (looksPortuguese(value)) findings.push({ file, line, text: value });
    }
  }
  return findings;
}

/**
 * Achados que restam depois das exceções, e as exceções que já não casam com nenhum
 * literal (código mudou de linha, ou o texto foi migrado): ambos são erros de manutenção.
 */
export function scan({ area, root = REPO_ROOT, exceptions = loadExceptions() }) {
  const raw = rawFindings({ area, root });
  const key = (f) => `${f.file}:${f.line}:${f.text}`;
  // O ficheiro de exceções é único para as duas áreas: cada área só vê as suas.
  const own = exceptions.filter((e) => e.file.startsWith(`${AREAS[area]}/`));
  const excepted = new Set(own.map(key));
  const matched = new Set(raw.map(key));
  const findings = raw.filter((f) => !excepted.has(key(f)));
  const stale = own.filter((e) => !matched.has(key(e)));
  return { findings, stale, raw };
}

/** Conta os achados por ficheiro: a leitura por ecrã para acompanhar as issues de migração. */
export function countByFile(findings) {
  const counts = new Map();
  for (const f of findings) counts.set(f.file, (counts.get(f.file) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

function main(argv) {
  const area = argv[2];
  if (!AREAS[area]) {
    console.error('uso: node scripts/i18n/check-hardcoded-text.mjs api|web [--por-ecra]');
    return 2;
  }
  const { findings, stale } = scan({ area });
  for (const e of stale) {
    console.error(`exceção sem código correspondente (ficheiro, linha e texto mudaram): ${e.file}:${e.line} ${JSON.stringify(e.text)}`);
  }
  if (argv.includes('--por-ecra')) {
    for (const [file, n] of countByFile(findings)) console.log(`${String(n).padStart(4)}  ${file}`);
    console.log(`${String(findings.length).padStart(4)}  total em ${area}`);
  } else {
    for (const f of findings) {
      console.error(`${f.file}:${f.line}: texto fixo em português fora do catálogo: ${JSON.stringify(f.text)}`);
    }
    if (findings.length) console.error(`\n${findings.length} achado(s) em ${area}. O texto vai para packages/i18n (ADR-0036).`);
    else console.log(`check-hardcoded-text ${area}: sem achados`);
  }
  return findings.length || stale.length ? 1 : 0;
}

// Compara caminhos reais: quando o script é chamado por um link simbólico, o URL do
// módulo tem o caminho real e a comparação direta falhava em silêncio (saída 0, sem scan).
const invokedDirectly = process.argv[1] !== undefined && fileURLToPath(import.meta.url) === realpathSync(process.argv[1]);
if (invokedDirectly) {
  process.exitCode = main(process.argv);
}
