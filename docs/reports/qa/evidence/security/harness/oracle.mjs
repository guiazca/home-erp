// Independent isolation oracle: derives the household of every row from the
// database alone and reports any foreign key that crosses households.
import { sql } from './lib.mjs';

// table -> SQL expression giving the household of row alias `a`
const direct = (a) => `${a}."householdId"`;
const via = (parentTable, fk) => (a) => `(select ${owner[parentTable]('p_' + parentTable)} from ${parentTable} p_${parentTable} where p_${parentTable}.id = ${a}."${fk}")`;
const owner = {};
for (const t of ['bill_adjustments','bill_payments','bills','budgets','calendar_events','cards','categories','categorization_rules','contract_price_versions','contracts','discrepancies','file_objects','financial_accounts','household_invites','household_memberships','import_batches','imported_record_links','installment_plans','institutions','investment_assets','investment_portfolios','merchants','password_reset_tokens','people','providers','recurring_rules','reporting_rates','review_items','transaction_refund_links','transactions','audit_events']) owner[t] = direct;
owner.postings = via('transactions', 'transactionId');
owner.card_statements = via('cards', 'cardId');
owner.installments = via('installment_plans', 'planId');
owner.expected_charges = via('recurring_rules', 'ruleId');
owner.bill_lines = via('bills', 'billId');
owner.imported_records = via('import_batches', 'batchId');
owner.budget_lines = via('budgets', 'budgetId');
owner.transaction_revisions = via('transactions', 'transactionId');
owner.reconciliation_matches = via('transactions', 'transactionId');
owner.calendar_event_overrides = via('calendar_events', 'eventId');
owner.attachments = via('file_objects', 'fileId');

export function crossHousehold() {
  const fks = sql(`select tc.table_name||'|'||kcu.column_name||'|'||ccu.table_name from information_schema.table_constraints tc
    join information_schema.key_column_usage kcu on kcu.constraint_name=tc.constraint_name
    join information_schema.constraint_column_usage ccu on ccu.constraint_name=tc.constraint_name
    where tc.constraint_type='FOREIGN KEY' and tc.table_schema='public' order by 1`).split('\n').map((l) => l.split('|'));
  const findings = [];
  let checked = 0;
  for (const [child, col, parent] of fks) {
    if (!owner[child] || !owner[parent]) continue;
    checked++;
    const q = `select count(*) from ${child} c join ${parent} x on x.id = c."${col}" where ${owner[child]('c')} is distinct from ${owner[parent]('x')}`;
    const n = Number(sql(q));
    if (n > 0) findings.push({ child, col, parent, n });
  }
  // Polymorphic subjects (no FK) and audit actors.
  for (const [type, table] of [['Transaction', 'transactions'], ['Bill', 'bills'], ['ExpectedCharge', 'expected_charges']]) {
    checked++;
    const n = Number(sql(`select count(*) from review_items r join ${table} x on x.id::text = r."subjectId"::text where r."subjectType"='${type}' and r."householdId" is distinct from ${owner[table]('x')}`));
    if (n > 0) findings.push({ child: 'review_items', col: `subjectId(${type})`, parent: table, n });
  }
  // Journal lines never cross: every account/category of a posting in the same household is covered above.
  return { checked, findings };
}

if (process.argv[1].endsWith('oracle.mjs')) console.log(JSON.stringify(crossHousehold(), null, 1));
