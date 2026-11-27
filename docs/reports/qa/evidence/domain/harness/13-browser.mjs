// Real UI (vite dev on 5187 -> own API on 3347, real clock), headless Chrome with throwaway profile.
import { household, sql, recorder, A, PW } from './lib.mjs';
const { openBrowser } = await import('<repo>/scripts/e2e/browser.mjs');
const R = recorder('13-browser');
const WEB = 'http://127.0.0.1:5187';
const h = await household();
const today = (await h.get('/calendar?from=2027-01-01&to=2027-01-02')).today;
const shift = (n) => new Date(Date.parse(today + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const bank = await h.account('Banco QA', { openingBalanceDate: '2025-01-01' });
const prov = (await h.post('/providers', { name: 'Operadora QA' })).id;
const cid = (await h.post('/contracts', { providerId: prov, name: 'Fibra QA', currency: 'EUR', startDate: '2026-01-01', contractedAmount: '39.90' })).id;
const periodEnd = shift(-60), pastFrom = shift(-90), earlier = shift(-150);
const bill = (await h.post('/bills', { providerId: prov, contractId: cid, periodStart: shift(-89), periodEnd, issueDate: periodEnd, dueDate: shift(-45), totalAmount: '43.90', currency: 'EUR' })).id;
const versions = () => sql(`select "effectiveFrom", "contractedAmount", ("supersededAt" is not null) from contract_price_versions where "contractId"='${cid}' order by "effectiveFrom","createdAt"`).map((x) => `${x[0]}|${Number(x[1]).toFixed(2)}|${x[2] === "t"}`);
const alert = () => sql(`select r.status from discrepancies d join review_items r on r."discrepancyId"=d.id where d."billId"='${bill}'`).map((x) => x[0]);
// recurring charge for the discard flows: first charge in 3 days, plus one overdue and flagged
const ruleA = (await h.post('/recurring', { name: 'Ginasio QA', categoryId: h.expCat, accountId: bank, expectedAmount: '30.00', currency: 'EUR', frequency: 'MONTHLY', dayOfMonth: Number(shift(3).slice(8)), startDate: today })).id;
const ruleB = (await h.post('/recurring', { name: 'Revista QA', categoryId: h.expCat, accountId: bank, expectedAmount: '7.00', currency: 'EUR', frequency: 'MONTHLY', dayOfMonth: Number(shift(5).slice(8)), startDate: today })).id;
const charges = (id) => sql(`select "dueDate", status, coalesce("dismissReason",'') from expected_charges where "ruleId"='${id}' order by 1`).map((x) => x.join('|'));
const txCount = () => sql(`select count(*) from transactions where "householdId"='${h.hid}'`)[0][0];
const audits = (action) => sql(`select count(*) from audit_events where "householdId"='${h.hid}' and action='${action}'`)[0][0];

const b = await openBrowser({ width: 1280, height: 900, artifacts: `${A}/evidence/screens` });
const text = () => b.text();
try {
  await b.goto(`${WEB}/`);
  await b.fill('Email', h.email); await b.fill('Palavra-passe', PW); await b.submit('Email');
  await b.has('Banco QA').catch(() => b.sleep(500));

  R.section('Browser 1: contract price change with a PAST effective date (D13)');
  R.log(`  today=${today}; bill period ends ${periodEnd} total 43.90 vs contracted 39.90; new price from ${pastFrom}`);
  R.check('initial: one version, one open alert', [['2026-01-01|39.90|false'], ['OPEN']], [versions(), alert()]);
  await b.goto(`${WEB}/contratos`); await b.has('Fibra QA'); await b.click('Editar');
  await b.fill('Valor por período, sem desconto', '43,90');
  R.check('date field appears and defaults to today', today, await b.valueOf('Novo preço válido a partir de'));
  R.check('no confirmation box for today', false, (await text()).includes('Confirmo que este preço muda'));
  await b.fill('Novo preço válido a partir de', pastFrom);
  await b.has('Confirmo que este preço muda');
  await b.shot('01-past-price-form.png');
  await b.submit('Nome do contrato'); await b.sleep(600);
  await b.shot('02-past-price-refused.png');
  R.check('submit WITHOUT confirmation: error shown, database unchanged', [true, ['2026-01-01|39.90|false']], [/Confirme que o quer fazer/.test(await text()), versions()]);
  await b.check('Confirmo que este preço muda');
  // the box stays ticked when the date is changed afterwards: record what the person would send
  await b.fill('Novo preço válido a partir de', earlier);
  const stillTicked = await b.evaluate(`[...document.querySelectorAll('input[type=checkbox]')].some((c) => c.checked && c.closest('label')?.textContent.includes('Confirmo'))`);
  R.log(`  after ticking and then moving the date to ${earlier}, the confirmation stays ticked: ${stillTicked}`);
  await b.fill('Novo preço válido a partir de', pastFrom);
  await b.submit('Nome do contrato'); await b.sleep(900);
  await b.shot('03-past-price-saved.png');
  R.check('with confirmation: new version stored with the chosen date', ['2026-01-01|39.90|false', `${pastFrom}|43.90|false`], versions());
  R.check('audit says from when the price applies', true, sql(`select reason from audit_events where "entityId"='${cid}' and action='contract.updated' order by "occurredAt" desc limit 1`)[0][0].includes(`preço válido desde ${pastFrom}`));
  const aud = await h.get(`/bills/${bill}/audit`);
  R.check('past bill now compared with 43.90', ['43.900000', 'PAYMENT_NOT_FOUND'], [aud.contracted, aud.status]);
  R.log(`  stored alert right after saving in the UI (no re-audit yet): ${alert()}`);
  await b.goto(`${WEB}/atencao`); await b.sleep(800);
  R.log(`  /atencao still lists the old divergence: ${(await text()).includes('Operadora QA')}`);
  await b.shot('04-inbox-after-retro-change.png');

  R.section('Browser 1b: name-only edit creates no version; earlier-than-latest refused in the UI');
  await b.goto(`${WEB}/contratos`); await b.has('Fibra QA'); await b.click('Editar');
  await b.fill('Nome do contrato', 'Fibra QA renomeada'); await b.submit('Nome do contrato'); await b.sleep(800);
  R.check('no new version', 2, versions().length);
  await b.has('Fibra QA renomeada'); await b.click('Editar');
  await b.fill('Valor por período, sem desconto', '40,00'); await b.fill('Novo preço válido a partir de', earlier); await b.check('Confirmo que este preço muda'); await b.submit('Nome do contrato'); await b.sleep(700);
  R.check('earlier than the latest version: error, unchanged', [true, 2], [/Já há um preço válido desde/.test(await text()), versions().length]);
  await b.shot('05-earlier-than-latest.png');

  R.section('Browser 2: discard an expected charge from /recorrencias (D17)');
  await b.goto(`${WEB}/recorrencias`); await b.has('Ginasio QA');
  const beforeA = charges(ruleA), n0 = txCount();
  const openDiscard = (name) => b.evaluate(`(() => { const el=[...document.querySelectorAll('button')].find((x)=>(x.getAttribute('aria-label')||'').startsWith('Descartar a cobrança ${name}')); el.click(); return el.getAttribute('aria-label'); })()`);
  R.log('  opened: ' + await openDiscard('Ginasio QA')); await b.sleep(500);
  await b.shot('06-discard-dialog.png');
  await b.click('Voltar', { inDialog: true });
  R.check('"Voltar" changes nothing', beforeA, charges(ruleA));
  await openDiscard('Ginasio QA'); await b.sleep(400);
  await b.fill('Motivo', 'ab');
  const validShort = await b.evaluate(`document.querySelector('dialog[open] form').checkValidity()`);
  await b.fill('Motivo', 'Contrato do ginásio terminado'); await b.click('Descartar cobrança', { inDialog: true }); await b.sleep(900);
  await b.shot('07-discard-done.png');
  R.log(`  2-character reason passes browser validation: ${validShort}`);
  const after = charges(ruleA);
  R.check('first charge DISMISSED with reason; others untouched', [`${beforeA[0].split('|')[0]}|DISMISSED|Contrato do ginásio terminado`, ...beforeA.slice(1)], after);
  R.check('no movement created; one audit event; who and when stored', [n0, '1', 't'], [txCount(), audits('recurring.charge_dismissed'), sql(`select "dismissedById" is not null and "dismissedAt" is not null from expected_charges where "ruleId"='${ruleA}' and status='DISMISSED'`)[0][0]]);

  R.section('Browser 2b: discard an OVERDUE/missing charge from the calendar event detail');
  const overdue = shift(-12);
  const cidB = sql(`select id from expected_charges where "ruleId"='${ruleB}' order by "dueDate" limit 1`)[0][0];
  sql(`update expected_charges set "dueDate"='${overdue}' where id='${cidB}'`); // simulate time passed (own DB)
  await h.post('/inbox/run-checks');
  const itemB = () => sql(`select status||'|'||coalesce(resolution,'') from review_items where "subjectId"='${cidB}'`)[0]?.[0];
  R.check('missing alert open', 'OPEN|', itemB());
  await b.goto(`${WEB}/calendario`); await b.has('Revista QA');
  if (overdue.slice(0, 7) !== today.slice(0, 7)) R.log('  overdue date in previous month: using the "Por resolver" list');
  const openEvent = await b.evaluate(`(() => { const els=[...document.querySelectorAll('button')].filter((x)=>x.textContent.includes('Revista QA')); els[0]?.click(); return els.map((e)=>e.textContent.trim().slice(0,80)); })()`);
  R.log('  calendar buttons for the rule: ' + JSON.stringify(openEvent.slice(0, 3))); await b.sleep(700);
  await b.shot('08-calendar-detail.png');
  await b.has('Se esta cobrança não vai chegar');
  await openDiscard('Revista QA'); await b.sleep(400);
  await b.fill('Motivo', 'Assinatura cancelada'); await b.click('Descartar cobrança', { inDialog: true }); await b.sleep(1200);
  await b.shot('09-calendar-after-discard.png');
  R.check('DB: dismissed with reason; alert closed with the reason', ['DISMISSED', 'Assinatura cancelada', true], [sql(`select status from expected_charges where id='${cidB}'`)[0][0], sql(`select "dismissReason" from expected_charges where id='${cidB}'`)[0][0], itemB().startsWith('RESOLVED|Cobrança descartada: Assinatura cancelada')]);
  const ev = (await h.get(`/calendar?from=${overdue}&to=${overdue}`)).events.find((e) => e.title === 'Revista QA');
  R.check('calendar: CANCELLED with reason, no discard action left', ['CANCELLED', true, undefined], [ev.status, ev.detail.includes('Assinatura cancelada'), ev.expectedChargeId]);
  await b.goto(`${WEB}/recorrencias`); await b.has('Ginasio QA');
  const rec = await text();
  R.log(`  /recorrencias shows discarded history/reason: ${/descartad/i.test(rec)}; reason visible: ${rec.includes('Assinatura cancelada')}`);
  await b.shot('10-recurring-history.png');

  R.section('Browser 3: phone width (390px) for the two flows');
  await b.viewport(390, 844, true);
  for (const [path, name] of [['/contratos', '11-contracts-390.png'], ['/recorrencias', '12-recurring-390.png'], ['/calendario', '13-calendar-390.png']]) {
    await b.goto(`${WEB}${path}`); await b.sleep(900);
    R.check(`${path}: no horizontal page scroll at 390`, true, await b.evaluate('document.documentElement.scrollWidth <= window.innerWidth + 1'));
    await b.shot(name);
  }
} finally {
  R.log('  browser problems: ' + JSON.stringify([...new Set(b.problems)].map((p) => p.replace(/\?.*$/, ''))));
  await b.close();
}
R.done();
