// Merges the raw E2E coverage (coverage-e2e/raw) and prints the statement and function coverage of the
// page module of each screen. Run after the screen suite: `node e2e/coverage-report.mjs`.
import { existsSync, readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../coverage-e2e/', import.meta.url));
const RAW = `${ROOT}raw/`;

// Each screen (route) and the page module that implements it.
const SCREENS = [
  ['Dashboard', 'DashboardPage.tsx'],
  ['Precisa de atenção', 'InboxPage.tsx'],
  ['Transações', 'TransactionsPage.tsx'],
  ['Contas', 'AccountsPage.tsx'],
  ['Relatório', 'ReportPage.tsx'],
  ['Relatório anual', 'AnnualReportPage.tsx'],
  ['Conciliação', 'TransferPairingPage.tsx'],
  ['Regras', 'RulesPage.tsx'],
  ['Câmbio', 'RatesPage.tsx'],
  ['Orçamento', 'BudgetPage.tsx'],
  ['Cartões', 'CardsPage.tsx'],
  ['Benefícios', 'BenefitCardsPage.tsx'],
  ['Investimentos', 'InvestmentsPage.tsx'],
  ['Recorrências', 'RecurringPage.tsx'],
  ['Família', 'FamilyPage.tsx'],
  ['Calendário', 'CalendarPage.tsx'],
  ['Perfil', 'ProfilePage.tsx'],
  ['Serviços', 'UtilitiesPage.tsx'],
  ['Contratos', 'ContractsPage.tsx'],
  ['Documentos', 'DocumentInboxPage.tsx'],
  ['Importar', 'ImportPage.tsx'],
  ['Utilizadores', 'UsersSettingsPage.tsx'],
  ['Backup', 'BackupPage.tsx'],
];

if (!existsSync(RAW)) {
  console.error(`Sem ficheiros brutos de cobertura em ${RAW}. Corra primeiro a suíte de ecrãs.`);
  process.exit(1);
}
const files = readdirSync(RAW).filter((f) => f.endsWith('.json'));
/** path -> { statementMap, fnMap, s, f } with counts summed over every test. */
const merged = new Map();
for (const file of files) {
  const data = JSON.parse(readFileSync(`${RAW}${file}`, 'utf8'));
  for (const [path, cov] of Object.entries(data)) {
    const target = merged.get(path);
    if (!target) {
      merged.set(path, structuredClone(cov));
      continue;
    }
    for (const key of Object.keys(cov.s)) target.s[key] = (target.s[key] ?? 0) + cov.s[key];
    for (const key of Object.keys(cov.f)) target.f[key] = (target.f[key] ?? 0) + cov.f[key];
  }
}

// Nothing to measure is not 100%: a file with no instructions gives no percentage (senior review L6-19).
const pct = (hit, total) => (total === 0 ? null : (hit / total) * 100);
const rows = [];
for (const [screen, page] of SCREENS) {
  const entry = [...merged.entries()].find(([path]) => path.endsWith(`/pages/${page}`));
  if (!entry) {
    rows.push({ screen, page, statements: null, functions: null, missing: true });
    continue;
  }
  const cov = entry[1];
  const statements = Object.keys(cov.statementMap);
  const functions = Object.keys(cov.fnMap);
  rows.push({
    screen,
    page,
    statements: pct(statements.filter((k) => cov.s[k] > 0).length, statements.length),
    functions: pct(functions.filter((k) => cov.f[k] > 0).length, functions.length),
  });
}

mkdirSync(ROOT, { recursive: true });
writeFileSync(`${ROOT}summary.json`, JSON.stringify(rows, null, 2));
const fmt = (v) => (v === null ? '  sem dados' : `${v.toFixed(1).padStart(6)}%`);
const missing = rows.filter((r) => r.missing);
console.log(`Cobertura por tela (ficheiros brutos: ${files.length})`);
console.log('Tela'.padEnd(22), 'Ficheiro'.padEnd(26), 'Instruções'.padStart(10), 'Funções'.padStart(9));
for (const r of rows) {
  console.log(r.screen.padEnd(22), r.page.padEnd(26), fmt(r.statements).padStart(10), fmt(r.functions).padStart(9));
}
if (missing.length > 0) {
  console.error(`Telas sem dados de cobertura: ${missing.map((r) => r.screen).join(', ')}`);
  process.exitCode = 1;
}
