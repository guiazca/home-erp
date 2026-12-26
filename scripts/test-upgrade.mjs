#!/usr/bin/env node
// Ensaio de atualização, restauro e rollback numa stack Docker ISOLADA e
// descartável (projeto `home-erp-testupg*`, dados inventados). Nunca contra uma
// instalação real: este teste restaura e substitui bases.
//
//   COMPOSE_PROJECT_NAME=home-erp-testupg ENV_FILE=... BACKUP_AGENT_ENV_FILE=...
//   HOME_ERP_IMAGE=<repositório local> BACKUP_HOST_DIR=<pasta vazia> WEB_PORT=18095
//   OLD_VERSION=0.3.0 NEW_VERSION=0.4.0-alpha.0  node scripts/test-upgrade.mjs
//
// As imagens das duas versões têm de existir localmente. O script arranca e
// troca a stack; no fim deixa-a na versão nova. Os volumes não são apagados.
import { execFileSync, spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { createClient, createChecker, uniqueEmail, PASSWORD } from './lib/client.mjs';

const { COMPOSE_PROJECT_NAME: PROJECT, OLD_VERSION: OLD, NEW_VERSION: NEW, WEB_PORT = '18095' } = process.env;
if (!/^home-erp-testupg[a-z0-9]*$/.test(PROJECT ?? '') || !OLD || !NEW || !process.env.BACKUP_HOST_DIR || !process.env.ENV_FILE) {
  console.error('Recusado: exige COMPOSE_PROJECT_NAME=home-erp-testupg*, OLD_VERSION, NEW_VERSION, ENV_FILE e BACKUP_HOST_DIR.');
  process.exit(2);
}
if (execFileSync('docker', ['volume', 'ls', '-q', '--filter', `name=^${PROJECT}-pgdata$`], { encoding: 'utf8' }).trim()) {
  console.error(`Recusado: o volume ${PROJECT}-pgdata já existe. Use um nome de projeto novo.`);
  process.exit(2);
}
const BASE = `http://127.0.0.1:${WEB_PORT}`;
const { section, check, done } = createChecker(`atualização ${OLD} → ${NEW}, restauro e rollback`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Projeto Compose em uso: o da instalação, e depois o do rollback (volume novo).
let ACTIVE = PROJECT;
const dc = (version, ...args) =>
  execFileSync('docker', ['compose', '-p', ACTIVE, '-f', 'deploy/compose.prod.yaml', ...args], {
    encoding: 'utf8',
    env: { ...process.env, HOME_ERP_VERSION: version },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
// After containers are recreated the HTTP pool still holds dead keep-alive
// sockets; poll until the new stack answers on a live one.
const up = async (version) => {
  dc(version, 'up', '-d', '--wait', '--wait-timeout', '300');
  for (let i = 0; i < 60; i++) {
    const r = await fetch(`${BASE}/api/v1/maintenance`).catch(() => null);
    if (r?.ok) return;
    await sleep(1000);
  }
  throw new Error(`a stack ${version} não respondeu`);
};
const sql = (q) =>
  dc(NEW, 'exec', '-T', 'postgres', 'sh', '-c', `psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Atc "${q.replace(/"/g, '\\"')}"`).trim();
const scalar = (q) => sql(q);
const migrations = () => scalar('select count(*) from _prisma_migrations where finished_at is not null and rolled_back_at is null');

/** Everything that existed before the upgrade, in a form that must never change. */
const fingerprintOf = (sql) => ({
  postings: sql(
    `select count(*), coalesce(sum(amount),0), md5(coalesce(string_agg(id::text||'|'||"transactionId"::text||'|'||coalesce("accountId"::text,'')||'|'||coalesce("categoryId"::text,'')||'|'||amount::text||'|'||currency, ',' order by id),'')) from finance.postings`,
  ),
  transactions: sql(
    `select count(*), md5(coalesce(string_agg(id::text||kind::text||status::text||date::text||description, ',' order by id),'')) from finance.transactions`,
  ),
  balances: sql(
    `select md5(coalesce(string_agg(a.id::text||':'||(a."openingBalance" + coalesce((select sum(p.amount) from finance.postings p join finance.transactions t on t.id=p."transactionId" where p."accountId"=a.id and p.currency=a.currency and t.status<>'CANCELLED'),0))::text, ',' order by a.id),'')) from finance.financial_accounts a`,
  ),
  accounts: sql(
    `select md5(coalesce(string_agg(id::text||name||type::text||currency||coalesce("ownerMembershipId"::text,'-'), ',' order by id),'')) from finance.financial_accounts`,
  ),
  bills: sql(`select count(*), coalesce(sum("totalAmount"),0) from finance.bills`),
  contracts: sql(
    `select md5(coalesce(string_agg(id::text||name||coalesce("contractedAmount"::text,'-')||currency, ',' order by id),'')) from finance.contracts`,
  ),
  files: sql(`select count(*), md5(coalesce(string_agg(sha256, ',' order by id),'')) from core.file_objects`),
  // Only the columns the old version has: the carry columns are new.
  statements: sql(
    `select count(*), md5(coalesce(string_agg(id::text||"totalAmount"::text||"paidAmount"::text||status::text, ',' order by id),'')) from finance.card_statements where "closingDate" >= '2026-10-01'`,
  ),
  unbalanced: sql(`select count(*) from (select "transactionId", currency from finance.postings group by 1,2 having sum(amount) <> 0) x`),
});
// Antes da separação de schemas (versão antiga) as tabelas estão em `public`.
// Na versão antiga as tabelas estão em `public`.
const sqlOld = (q) => sql(q.replace(/\b(core|finance)\./g, 'public.'));
const fingerprint = (legacy = false) => fingerprintOf((q) => sql(legacy ? q.replace(/\b(core|finance)\./g, 'public.') : q));
// Tabelas do schema core (plataforma); as restantes são do finance.
const CORE_TABLES = ['people', 'household_invites', 'user_preferences', 'password_reset_tokens'];
const NEW_TABLES = [
  'people',
  'household_invites',
  'user_preferences',
  'bill_payments',
  'calendar_events',
  'calendar_event_overrides',
  'transaction_refund_links',
  'password_reset_tokens',
  'bill_adjustments',
  'contract_price_versions',
  'imported_record_links',
];
// A restore revokes what was pending in these (ADR-0020): everything else must match.
const ENDED_BY_RESTORE = ['household_invites', 'password_reset_tokens'];
const newData = () =>
  Object.fromEntries(
    NEW_TABLES.map((t) => {
      const row = ENDED_BY_RESTORE.includes(t) ? `(to_jsonb(x) - 'revokedAt')::text` : 'x::text';
      return [
        t,
        sql(
          `select count(*), md5(coalesce(string_agg(${row}, ',' order by ${row}),'')) from ${CORE_TABLES.includes(t) ? 'core' : 'finance'}.${t} x`,
        ),
      ];
    }),
  );

const waitJob = async (client, id, ms = 300_000) => {
  const end = Date.now() + ms;
  for (;;) {
    const job = (await client.get(`/backup/jobs/${id}`)).json;
    if (job?.status && job.status !== 'running') return job;
    if (Date.now() > end) throw new Error(`o trabalho ${id} não terminou`);
    await sleep(400);
  }
};
const backup = async (client) => {
  const started = await client.post('/backup/backups');
  if (started.status !== 202) throw new Error(`backup recusado: ${started.status} ${started.text}`);
  const job = await waitJob(client, started.json.id);
  return { status: job.status, name: job.backupName };
};
const must = async (promise, label) => {
  const r = await promise;
  if (r.status >= 300) throw new Error(`${label}: ${r.status} ${r.text}`);
  return r.json;
};

// ---------------------------------------------------------------------------
section(`1. Instalação ${OLD} com dados`);
await up(OLD);
const admin = createClient(BASE, { legacyFinance: true });
const email = uniqueEmail('upg');
await must(admin.post('/auth/register', { email, password: PASSWORD, displayName: 'Admin Ficticio' }), 'registo');
const other = createClient(BASE, { legacyFinance: true });
await must(other.post('/auth/register', { email: uniqueEmail('upg-outro'), password: PASSWORD, displayName: 'Outra Casa' }), 'registo 2');
const memberRow = (await must(admin.get('/auth/members'), 'membros'))[0];
// A pessoa do membro é o titular das contas. Até à 0.3.0 a conta guardava o id do membro
// (`ownerMembershipId`); a partir da 1.0.0 usa `holderPersonId`, com o id da pessoa.
const member = memberRow.personId;
const holderField = OLD === '0.3.0' ? { ownerMembershipId: memberRow.membershipId } : { holderPersonId: member };
const categories = await must(admin.get('/finance/categories/flat'), 'categorias');
const expense = categories.find((c) => c.type === 'EXPENSE' && c.parentId).id;
const owned = (
  await must(
    admin.post('/finance/accounts', {
      name: 'Conta com titular',
      kind: 'ASSET',
      type: 'CHECKING',
      currency: 'EUR',
      openingBalance: '1000.00',
      ...holderField,
    }),
    'conta',
  )
).id;
const brl = (
  await must(
    admin.post('/finance/accounts', { name: 'Conta BRL', kind: 'ASSET', type: 'CHECKING', currency: 'BRL', openingBalance: '500.00' }),
    'conta brl',
  )
).id;
for (let i = 1; i <= 6; i++)
  await must(
    admin.post('/finance/transactions/expense', {
      accountId: i % 2 ? owned : brl,
      categoryId: expense,
      amount: `${i}.15`,
      currency: i % 2 ? 'EUR' : 'BRL',
      date: `2026-10-0${i}`,
      description: `Compra ${i}`,
    }),
    'despesa',
  );
const card = (await must(admin.post('/finance/cards', { name: 'Cartao', currency: 'EUR', closingDay: 20, dueDay: 28 }), 'cartao')).id;
await must(
  admin.post('/finance/transactions/installment-purchase', {
    cardId: card,
    categoryId: expense,
    totalAmount: '300.00',
    installmentCount: 3,
    currency: 'EUR',
    purchaseDate: '2026-10-10',
    description: 'Parcelado',
  }),
  'parcelas',
);
const provider = (await must(admin.post('/finance/providers', { name: 'Fornecedor Ficticio' }), 'fornecedor')).id;
const bill = (
  await must(
    admin.post('/finance/bills', {
      providerId: provider,
      periodStart: '2026-09-01',
      periodEnd: '2026-09-30',
      issueDate: '2026-10-01',
      dueDate: '2026-10-20',
      totalAmount: '1.15',
      currency: 'EUR',
    }),
    'fatura',
  )
).id;
const csv = 'Data;Descricao;Montante\n15-10-2026;LINHA FICTICIA;-12,00';
const imported = await must(
  admin.post('/finance/imports', {
    accountId: owned,
    filename: 'e.csv',
    content: csv,
    mapping: { date: 'Data', description: 'Descricao', amount: 'Montante', dateFormat: 'DMY', decimalSeparator: ',' },
  }),
  'importação',
);
await must(
  admin.post(`/finance/imports/${imported.batchId}/confirm`, { selections: [{ recordId: imported.records[0].id, categoryId: expense }] }),
  'confirmação',
);
// 0.3.0 has no API for contracts or for linking a debit to a bill: written directly.
const householdId = sqlOld(`select "householdId" from finance.financial_accounts where id = '${owned}'`);
sqlOld(
  `insert into finance.contracts (id, "householdId", "providerId", name, "contractedAmount", currency, "startDate", "updatedAt") values (gen_random_uuid(), '${householdId}', '${provider}', 'Contrato antigo', 39.90, 'EUR', '2026-01-01', now())`,
);
const linkedTx = sqlOld(`select id from finance.transactions where "householdId" = '${householdId}' and description = 'Compra 1'`);
sqlOld(`update finance.transactions set "billId" = '${bill}' where id = '${linkedTx}'`);
const balancesBefore = (await must(admin.get('/finance/accounts'), 'saldos')).map((a) => [a.id, a.balance]).sort();
const before = fingerprint(true);
check('livro equilibrado antes', '0', before.unbalanced);
// A partir da 1.0.0 o titular e a pessoa do membro são dados da API, não iguais aos ids dos
// membros: compara-se o estado antes e depois da atualização. A 0.3.0 não tem estas colunas.
const membersPersonsBefore =
  OLD === '0.3.0'
    ? null
    : sqlOld(
        `select md5(coalesce(string_agg(id::text||':'||coalesce("personId"::text,'-'),',' order by id),'')) from household_memberships`,
      );
const holdersBefore =
  OLD === '0.3.0'
    ? null
    : sqlOld(
        `select md5(coalesce(string_agg(id::text||':'||coalesce("holderPersonId"::text,'-'),',' order by id),'')) from financial_accounts`,
      );
const oldMigrations = migrations();
const oldBackup = await backup(admin);
check(`backup na ${OLD}`, 'succeeded', oldBackup.status);

// ---------------------------------------------------------------------------
section(`2. Atualização para ${NEW}`);
await up(NEW);
// The new version ships exactly the migrations found in this checkout.
const shipped = readdirSync('apps/api/prisma/migrations', { withFileTypes: true }).filter((e) => e.isDirectory()).length;
check(`migrations aplicadas (a ${OLD} tinha ${oldMigrations})`, String(shipped), migrations());
check(
  'nenhuma migration falhada',
  '0',
  scalar('select count(*) from _prisma_migrations where finished_at is null or rolled_back_at is not null'),
);
const upgraded = createClient(BASE);
check('login com a mesma palavra-passe', 200, (await upgraded.post('/auth/login', { email, password: PASSWORD })).status);
const after = fingerprint();
for (const key of Object.keys(before)) check(`${key}: inalterado`, before[key], after[key]);
check('saldos pela API iguais', balancesBefore, (await upgraded.get('/finance/accounts')).json.map((a) => [a.id, a.balance]).sort());
if (OLD === '0.3.0') {
  check(
    'cada membro passou a pessoa com o mesmo id',
    '0',
    scalar(
      `select count(*) from core.household_memberships m left join core.people p on p.id = m.id and p."householdId" = m."householdId" where p.id is null or m."personId" is distinct from m.id`,
    ),
  );
} else {
  check(
    'pessoas dos membros mantêm-se após a atualização',
    membersPersonsBefore,
    scalar(
      `select md5(coalesce(string_agg(id::text||':'||coalesce("personId"::text,'-'),',' order by id),'')) from core.household_memberships`,
    ),
  );
}
check('uma pessoa por membro', scalar('select count(*) from core.household_memberships'), scalar('select count(*) from core.people'));
if (OLD === '0.3.0') {
  check(
    'titulares copiados sem exceção',
    '0',
    scalar(`select count(*) from finance.financial_accounts where "holderPersonId" is distinct from "ownerMembershipId"`),
  );
} else {
  check(
    'titulares das contas mantêm-se após a atualização',
    holdersBefore,
    scalar(
      `select md5(coalesce(string_agg(id::text||':'||coalesce("holderPersonId"::text,'-'),',' order by id),'')) from finance.financial_accounts`,
    ),
  );
}
check('a conta mantém o titular na API', member, (await upgraded.get('/finance/accounts')).json.find((a) => a.id === owned).holderPersonId);
if (OLD === '0.3.0') {
  check(
    'a ligação débito-fatura foi convertida com o valor',
    `${linkedTx}|${bill}|1.150000`,
    scalar(`select "transactionId", "billId", amount from finance.bill_payments`),
  );
}
if (OLD === '0.3.0') {
  check(
    'contrato antigo: um preço desde o início, com os valores que tinha',
    '1|2026-01-01|39.900000',
    scalar(
      `select count(*), min("effectiveFrom"), min("contractedAmount") from finance.contract_price_versions where "contractId" in (select id from finance.contracts)`,
    ),
  );
}
check(
  'contrato antigo: valor fixo, sem desconto nem tolerância',
  'FIXED|t|0.000000',
  scalar(`select "priceType", "discountAmount" is null, "toleranceAmount" from finance.contracts`),
);

section('3. Funcionalidades novas sobre os dados atualizados');
const meal = (
  await must(
    upgraded.post('/finance/benefit-cards', {
      name: 'Refeicao',
      currency: 'EUR',
      openingBalance: '20.00',
      holderPersonId: member,
      expectedTopUpAmount: '150',
      expectedTopUpDay: 5,
    }),
    'cartão alimentação',
  )
).id;
await must(upgraded.post(`/finance/benefit-cards/${meal}/top-ups`, { amount: '150', date: '2026-11-05' }), 'carregamento');
const purchase = (
  await must(
    upgraded.post(`/finance/benefit-cards/${meal}/purchases`, {
      amount: '40',
      date: '2026-11-08',
      description: 'Mercado',
      categoryId: expense,
      otherPayment: { accountId: owned, amount: '15' },
    }),
    'compra',
  )
).id;
await must(upgraded.post(`/finance/benefit-cards/${meal}/purchases/${purchase}/reversals`, { amount: '5', date: '2026-11-09' }), 'estorno');
const contract = (await upgraded.get('/finance/contracts')).json[0].id;
const debit = (
  await must(
    upgraded.post('/finance/transactions/expense', {
      accountId: owned,
      categoryId: expense,
      amount: '49.90',
      currency: 'EUR',
      date: '2026-11-10',
      description: 'Debito',
    }),
    'débito',
  )
).id;
check(
  'auditoria do contrato antigo deteta a diferença',
  '10.000000',
  (await upgraded.post(`/finance/contracts/${contract}/debits/${debit}/audit`)).json.findings[0].delta,
);
const person = (await must(upgraded.post('/people', { displayName: 'Dependente Ficticio' }), 'pessoa')).id;
await must(upgraded.post('/invites', { personId: person }), 'convite');
await must(upgraded.patch('/profile', { preferences: { startPage: '/calendario' } }), 'perfil');
const event = (
  await must(upgraded.post('/finance/calendar/events', { title: 'IRS ficticio', startDate: '2027-06-30', frequency: 'ANNUAL' }), 'evento')
).id;
await must(upgraded.put(`/finance/calendar/events/${event}/occurrences/2027-06-30`, { status: 'PAID' }), 'ocorrência');
// Refunds over expenses that already existed before the upgrade.
const income = (await upgraded.get('/finance/categories/flat')).json.find((c) => c.type === 'INCOME' && c.parentId).id;
const oldExpenses = (await upgraded.get('/finance/transactions?limit=100&search=Compra')).json.items.filter((t) =>
  /^Compra [35]$/.test(t.description),
);
const money = (
  await must(
    upgraded.post('/finance/transactions/income', {
      accountId: owned,
      categoryId: income,
      amount: '10.00',
      currency: 'EUR',
      date: '2026-11-12',
      description: 'Reembolso ficticio',
    }),
    'entrada',
  )
).id;
const beforeLinks = fingerprint();
const made = await must(
  upgraded.post('/finance/refunds/links', {
    creditTransactionId: money,
    allocations: oldExpenses.map((t) => ({ expenseTransactionId: t.id, amount: '2.00' })),
  }),
  'ligação',
);
await must(upgraded.post(`/finance/refunds/links/${made.linkIds[1]}/unlink`, { reason: 'ensaio' }), 'desligar');
check('ligar e desligar não muda postings, transações nem saldos', JSON.stringify(beforeLinks), JSON.stringify(fingerprint()));
const refundState = async (client) => {
  const d = (await client.get(`/finance/transactions/${money}/refunds`)).json;
  return [d.linked, d.unidentified, d.links.map((l) => l.active)];
};
check('uma ligação ativa e uma desfeita', ['2.000000', '8.000000', [true, false]], await refundState(upgraded));

// Access (ADR-0020): the server command creates a single-use recovery link.
const printed = dc(NEW, 'exec', '-T', 'api', 'node', 'dist/platform/cli/reset-password.js', email);
check('o comando de recuperação cria uma ligação', true, /#recuperar=[A-Za-z0-9_-]{20,}/.test(printed));
// Bill settlement (ADR-0022): a paid bill, money returned, part of it decided.
const water = (
  await must(
    upgraded.post('/finance/bills', {
      providerId: provider,
      periodStart: '2026-10-01',
      periodEnd: '2026-10-31',
      issueDate: '2026-11-01',
      dueDate: '2026-11-20',
      totalAmount: '50.00',
      currency: 'EUR',
    }),
    'fatura 2',
  )
).id;
const waterDebit = (
  await must(
    upgraded.post('/finance/transactions/expense', {
      accountId: owned,
      categoryId: expense,
      amount: '50.00',
      currency: 'EUR',
      date: '2026-11-15',
      description: 'Agua',
    }),
    'débito 2',
  )
).id;
await must(upgraded.post(`/finance/bills/${water}/payments`, { transactionId: waterDebit }), 'ligar débito');
const returnedMoney = (
  await must(
    upgraded.post('/finance/transactions/income', {
      accountId: owned,
      categoryId: income,
      amount: '20.00',
      currency: 'EUR',
      date: '2026-11-16',
      description: 'Devolvido',
    }),
    'devolvido',
  )
).id;
await must(
  upgraded.post('/finance/refunds/links', {
    creditTransactionId: returnedMoney,
    allocations: [{ expenseTransactionId: waterDebit, amount: '20.00' }],
  }),
  'ligação 2',
);
await must(upgraded.post(`/finance/bills/${water}/adjustments`, { kind: 'REOPENED', amount: '5.00' }), 'decisão');
const billState = async (client) => {
  const s = (await client.get(`/finance/bills/${water}/settlement`)).json;
  return [s.paid, s.outstanding, s.pending];
};
check('fatura: 5 de novo em dívida e 15 por regularizar', ['45.000000', '5.000000', '15.000000'], await billState(upgraded));
// Card credit (ADR-0021): a refund above the cycle becomes credit for the next one.
await must(
  upgraded.post('/finance/transactions/card-refund', {
    cardId: card,
    categoryId: income,
    amount: '150.00',
    date: '2026-10-12',
    description: 'Devolucao no cartao',
    idempotencyKey: 'ensaio-devolucao-1',
  }),
  'devolução no cartão',
);
const cardState = async (client) =>
  (await client.get(`/finance/cards/${card}/statements`)).json
    .map((s) => [s.closingDate, s.outstanding, s.creditApplied, s.creditCarriedForward])
    .reverse();
const cardBeforeBackup = await cardState(upgraded);
check(
  'cartão: o saldo a favor passa para a fatura seguinte',
  [
    ['2026-10-20', '0.000000', '0.000000', '50.000000'],
    ['2026-11-20', '50.000000', '50.000000', '0.000000'],
    ['2026-12-20', '100.000000', '0.000000', '0.000000'],
  ],
  cardBeforeBackup,
);

section('4. Backup e restauro na versão nova');
const stateAtBackup = { ledger: fingerprint(), extra: newData() };
const mealBalance = async (client) => (await client.get('/finance/accounts')).json.find((a) => a.id === meal).balance;
// 20 opening + 150 top-up - (40 total - 15 paid by other means) + 5 refund.
check('saldo do cartão alimentação antes do backup', '150.000000', await mealBalance(upgraded));
const newBackup = await backup(upgraded);
check(`backup na ${NEW}`, 'succeeded', newBackup.status);
const verify = await upgraded.post(`/backup/backups/${newBackup.name}/verify`, {});
check('verificação', 'succeeded', (await waitJob(upgraded, verify.json.id)).status);
const rehearsal = await upgraded.post(`/backup/backups/${newBackup.name}/rehearse`, {});
check('ensaio de restauro isolado', 'succeeded', (await waitJob(upgraded, rehearsal.json.id)).status);
await upgraded.post(`/finance/benefit-cards/${meal}/top-ups`, { amount: '999', date: '2026-11-20' });
await upgraded.post('/people', { displayName: 'Depois do backup' });
await upgraded.post('/finance/calendar/events', { title: 'Depois do backup', startDate: '2027-01-01' });
check('o estado mudou depois do backup', false, JSON.stringify(newData()) === JSON.stringify(stateAtBackup.extra));
const restore = await upgraded.post(`/backup/backups/${newBackup.name}/restore`, {
  confirm: `RESTAURAR ${newBackup.name}`,
  password: PASSWORD,
  acknowledge: [],
});
check('restauro aceite', 202, restore.status);
await sleep(2000);
const restored = createClient(BASE);
for (let i = 0; i < 90; i++) {
  const login = await restored.post('/auth/login', { email, password: PASSWORD }).catch(() => ({ status: 0 }));
  if (login.status === 200 && !(await restored.get('/maintenance')).json?.active) break;
  await sleep(1000);
}
check('restauro concluído', 'succeeded', (await waitJob(restored, restore.json.id)).status);
const stateRestored = { ledger: fingerprint(), extra: newData() };
for (const key of Object.keys(stateAtBackup.ledger)) check(`restaurado: ${key}`, stateAtBackup.ledger[key], stateRestored.ledger[key]);
for (const table of NEW_TABLES) check(`restaurado: ${table}`, stateAtBackup.extra[table], stateRestored.extra[table]);
check('saldo do cartão alimentação restaurado', '150.000000', await mealBalance(restored));
check('o restauro fecha o registo público', 'f', scalar('select "registrationOpen" from core.instance_settings where id = 1'));
check(
  'o restauro não deixa convites nem recuperações pendentes',
  '0|0',
  sql(
    `select (select count(*) from core.household_invites where "revokedAt" is null and "acceptedAt" is null), (select count(*) from core.password_reset_tokens where "revokedAt" is null and "usedAt" is null)`,
  ),
);
check('ligações de reembolso restauradas', ['2.000000', '8.000000', [true, false]], await refundState(restored));
check('regularização da fatura restaurada', ['45.000000', '5.000000', '15.000000'], await billState(restored));
check('saldo a favor do cartão restaurado', cardBeforeBackup, await cardState(restored));

section(`5. Rollback para ${OLD} com o backup anterior à atualização`);
// Procedimento documentado: a versão antiga num PostgreSQL com volume novo, restaurando o
// backup feito antes da atualização. A base migrada não é tocada pela imagem antiga.
dc(NEW, 'stop');
const ROLLBACK = `${PROJECT}-rb`;
if (execFileSync('docker', ['volume', 'ls', '-q', '--filter', `name=^${ROLLBACK}-pgdata$`], { encoding: 'utf8' }).trim()) {
  console.error(`Recusado: o volume ${ROLLBACK}-pgdata já existe.`);
  process.exit(2);
}
ACTIVE = ROLLBACK;
dc(OLD, 'up', '-d', '--wait', '--wait-timeout', '300', 'postgres');
const recover = spawnSync(
  'bash',
  [
    'deploy/scripts/recover.sh',
    'default',
    oldBackup.name,
    // O volume é novo e vazio: não há estado atual a guardar. O backup de segurança do
    // estado vazio falharia (a lógica antiga espera a tabela users).
    '--allow-empty-target',
    '--skip-safety-backup',
  ],
  {
    input: `RESTAURAR ${oldBackup.name}\n`,
    encoding: 'utf8',
    env: { ...process.env, HOME_ERP_VERSION: OLD, COMPOSE_PROJECT_NAME: ROLLBACK },
    timeout: 400_000,
  },
);
check('recover.sh com a versão antiga, num volume novo', 0, recover.status);
if (recover.status !== 0) console.log((recover.stdout + recover.stderr).split('\n').slice(-25).join('\n'));
await up(OLD);
check('o esquema voltou ao da versão antiga', oldMigrations, migrations());
check(
  'as tabelas novas já não existem',
  '0',
  scalar(
    `select count(*) from information_schema.tables where table_schema in ('core','finance') and table_name in (${NEW_TABLES.map((t) => `'${t}'`).join(',')})`,
  ),
);
const rolledBack = createClient(BASE, { legacyFinance: true });
check(`login na ${OLD} após o rollback`, 200, (await rolledBack.post('/auth/login', { email, password: PASSWORD })).status);
const back = fingerprint(true);
for (const key of Object.keys(before)) check(`rollback: ${key} como antes da atualização`, before[key], back[key]);
check(
  `a API ${OLD} responde com os saldos de antes`,
  balancesBefore,
  (await rolledBack.get('/finance/accounts')).json.map((a) => [a.id, a.balance]).sort(),
);

section(`6. Nova atualização para ${NEW}`);
await up(NEW);
const again = createClient(BASE);
check('login', 200, (await again.post('/auth/login', { email, password: PASSWORD })).status);
const finalState = fingerprint();
for (const key of Object.keys(before)) check(`${key}: inalterado`, before[key], finalState[key]);

section('7. Limite de tentativas atrás do nginx');
const codes = [];
for (let i = 0; i < 12; i++) {
  codes.push(
    (
      await createClient(BASE).raw(
        'POST',
        '/auth/login',
        { email: 'alvo@exemplo.local', password: 'fake-wrong-password' },
        { 'X-Forwarded-For': `10.7.7.${i}` },
      )
    ).status,
  );
}
check(
  'um X-Forwarded-For falsificado não contorna o bloqueio: todas as tentativas são 401 ou 429',
  true,
  codes.every((code) => code === 401 || code === 429),
);

done();
