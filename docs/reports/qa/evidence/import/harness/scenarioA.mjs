// Scenario A: a month of daily overlapping exports (01..D for D = 01..31) in every format.
// Independent oracle: the generator's own list of movements, in integer cents.
// usage: node harness/scenarioA.mjs [apiBase] [seed]      (API with an empty or reusable database)
import { createApi, wrap, toMicro, cents, uiDefaultSelections } from '../repro/_lib.mjs';
import { session } from './session.mjs';

const base = process.argv[2] ?? 'http://127.0.0.1:3343';
const SEED = Number(process.argv[3] ?? 20261126);

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** variant 'unique': every amount differs; 'repeats': legitimate equal purchases. */
export function generate(seed, variant, { withIncome = true } = {}) {
  const r = rng(seed);
  const int = (n) => Math.floor(r() * n);
  const shops = ['MERCADO EXEMPLO', 'PADARIA EXEMPLO', 'FARMACIA EXEMPLO', 'POSTO EXEMPLO', 'LIVRARIA EXEMPLO', 'TASCA EXEMPLO'];
  const used = new Set();
  const uniqueAmount = () => {
    let v;
    do v = 300 + int(40000); while (used.has(v));
    used.add(v);
    return v;
  };
  const moves = [];
  let doc = 1000;
  for (let day = 1; day <= 31; day++) {
    const n = 1 + int(3);
    for (let i = 0; i < n; i++) {
      moves.push({ day, appear: day, cents: -uniqueAmount(), desc: shops[int(shops.length)], doc: String(doc++) });
    }
    if (withIncome && (day === 1 || day === 15)) moves.push({ day, appear: day, cents: 150000 + uniqueAmount(), desc: 'ORDENADO EXEMPLO', doc: String(doc++) });
  }
  if (variant === 'repeats') {
    const same = (day, appear, c, desc) => moves.push({ day, appear, cents: c, desc, doc: '' });
    // the same coffee on consecutive days (same amount and text, different date)
    for (const d of [3, 4, 5, 6, 10, 11]) same(d, d, -120, 'CAFE EXEMPLO');
    // two equal purchases the same day, both in the same export
    same(8, 8, -1500, 'MERCADO REPETIDO EXEMPLO');
    same(8, 8, -1500, 'MERCADO REPETIDO EXEMPLO');
    // two equal purchases the same day, the second one posted one day later
    same(14, 14, -1500, 'MERCADO TARDIO EXEMPLO');
    same(14, 15, -1500, 'MERCADO TARDIO EXEMPLO');
    // three equal tickets, appearing one at a time
    same(20, 20, -250, 'BILHETE EXEMPLO');
    same(20, 21, -250, 'BILHETE EXEMPLO');
    same(20, 22, -250, 'BILHETE EXEMPLO');
  }
  moves.forEach((m, i) => (m.n = i));
  moves.sort((a, b) => a.day - b.day || a.n - b.n);
  return moves;
}

const dd = (d) => String(d).padStart(2, '0');
const iso = (d) => `2026-10-${dd(d)}`;
const dmy = (d, sep) => `${dd(d)}${sep}10${sep}2026`;
const br = (c) => {
  const a = Math.abs(c);
  const units = String(Math.floor(a / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${c < 0 ? '-' : ''}${units},${String(a % 100).padStart(2, '0')}`;
};
const OPENING = 1000000; // cents

export const FORMATS = {
  generic: {
    currency: 'EUR',
    mapping: { date: 'date', description: 'description', amount: 'amount', dateFormat: 'ISO', decimalSeparator: '.' },
    render: (ms) => ['date;description;amount', ...ms.map((m) => `${iso(m.day)};${m.desc};${cents(m.cents)}`)].join('\n'),
    describe: (m) => m.desc,
  },
  millennium: {
    currency: 'EUR',
    // what the web sends after recognising the header (ImportPage.tsx lines 286-296)
    mapping: { date: 'Data lançamento', description: 'Descrição', amount: 'Montante', dateFormat: 'DMY', decimalSeparator: '.' },
    render: (ms, D) => {
      let bal = OPENING;
      const rows = ms.map((m) => {
        bal += m.cents;
        return `${dmy(m.day, '-')};${dmy(m.day, '-')};${m.desc};${cents(m.cents)};${m.cents < 0 ? 'Débito' : 'Crédito'};${cents(bal)}`;
      });
      return ['Extrato de movimentos', 'Conta:;000-000000-00', 'Moeda:;EUR', 'Data de:;01-10-2026', `Data até:;${dmy(D, '-')}`, '',
        'Data lançamento;Data valor;Descrição;Montante;Tipo;Saldo', ...rows].join('\r\n');
    },
    describe: (m) => m.desc,
  },
  bb: {
    currency: 'BRL',
    mapping: { date: 'x', description: 'y', amount: 'z' },
    render: (ms) => {
      let bal = OPENING;
      const rows = ms.map((m) => {
        bal += m.cents;
        return `${dmy(m.day, '/')},Compra com Cartao,${m.desc},${m.doc || '0'},"${br(m.cents)}",${m.cents < 0 ? 'Saída' : 'Entrada'}`;
      });
      return ['Data,Lançamento,Detalhes,Nº documento,Valor,Tipo Lançamento', `30/09/2026,Saldo Anterior,,0,"${br(OPENING)}",`, ...rows,
        `31/10/2026,S A L D O,,0,"${br(bal)}",`].join('\n');
    },
    describe: (m) => `Compra com Cartao ${m.desc}${m.doc ? ` ${m.doc}` : ''}`,
  },
  bradesco: {
    currency: 'BRL',
    mapping: { date: 'x', description: 'y', amount: 'z' },
    render: (ms) => {
      let bal = OPENING;
      const rows = ms.map((m) => {
        bal += m.cents;
        return `${dmy(m.day, '/')};${m.desc};${m.doc};${m.cents > 0 ? br(m.cents) : ''};${m.cents < 0 ? br(-m.cents) : ''};${br(bal)}`;
      });
      return ['Extrato de: Ag: 0000 | Conta: 0000000-0', 'Data;Histórico;Docto.;Crédito (R$);Débito (R$);Saldo (R$)',
        `30/09/2026;SALDO ANTERIOR;;;;${br(OPENING)}`, ...rows, 'Total;;;;;', 'Os dados acima têm como base o processamento'].join('\n');
    },
    describe: (m) => `${m.desc}${m.doc ? ` ${m.doc}` : ''}`,
  },
  card: {
    currency: 'EUR', kind: 'card',
    mapping: { date: 'date', description: 'description', amount: 'amount', dateFormat: 'ISO', decimalSeparator: '.' },
    render: (ms) => ['date;description;amount', ...ms.map((m) => `${iso(m.day)};${m.desc};${cents(m.cents)}`)].join('\n'),
    describe: (m) => m.desc,
  },
  benefit: {
    currency: 'EUR', kind: 'benefit',
    mapping: { date: 'date', description: 'description', amount: 'amount', dateFormat: 'ISO', decimalSeparator: '.' },
    render: (ms) => ['date;description;amount', ...ms.map((m) => `${iso(m.day)};${m.desc};${cents(m.cents)}`)].join('\n'),
    describe: (m) => m.desc,
  },
};

/**
 * 'ui'      : the person accepts what the web preselects and clicks confirm.
 * 'review'  : the person also ticks every "Talvez duplicado" line (they know they are real); never a "Duplicado".
 * 'api'     : every line is sent, never separateMovement (relies on the server's own copy counting).
 */
function selections(strategy, ctx, preview, fmt) {
  if (strategy === 'ui') {
    if (fmt.kind === 'benefit') {
      return preview.records
        .filter((x) => x.verdict === 'NEW' && x.errors.length === 0 && x.amount?.startsWith('-') && x.suggestedCategoryId)
        .map((x) => ({ recordId: x.id, categoryId: x.suggestedCategoryId }));
    }
    return uiDefaultSelections(preview);
  }
  const list = strategy === 'review' ? preview.records.filter((x) => x.verdict !== 'EXACT') : preview.records;
  return list.filter((x) => x.errors.length === 0).map((x) => {
    if (fmt.kind === 'benefit' && !x.amount.startsWith('-')) return { recordId: x.id, benefitKind: 'TOP_UP' };
    if (fmt.kind === 'card' && !x.amount.startsWith('-')) return { recordId: x.id, cardLine: 'REFUND', categoryId: ctx.income };
    return { recordId: x.id, categoryId: ctx.catFor(x) };
  });
}

const key = (date, micro, desc) => `${date}|${micro}|${desc}`;

export async function runMonth(ctx, formatName, variant, strategy, seed) {
  const fmt = FORMATS[formatName];
  // CREDITS=1 also adds positive lines to card (as refunds) and benefit (as top-ups) statements
  const moves = generate(seed, variant, { withIncome: Boolean(process.env.CREDITS) || (formatName !== 'card' && formatName !== 'benefit') });
  const name = `${formatName}-${variant}-${strategy}-${seed}`;
  let accountId;
  if (fmt.kind === 'card') accountId = (await ctx.card(name, fmt.currency)).accountId;
  else if (fmt.kind === 'benefit') accountId = await ctx.benefit(name, fmt.currency, cents(OPENING));
  else accountId = await ctx.account(name, fmt.currency, cents(OPENING));
  const opening = fmt.kind === 'card' ? 0n : BigInt(OPENING) * 10000n;

  const steps = [];
  let firstDivergence = null;
  const unexplainedSkips = [];
  for (let D = 1; D <= 31; D++) {
    const visible = moves.filter((m) => m.appear <= D);
    const p = await ctx.preview(accountId, fmt.render(visible, D), fmt.mapping, `export-${dd(D)}.csv`);
    if (p.records.length !== visible.length) throw new Error(`${name} D${D}: file rows ${visible.length} != preview ${p.records.length}`);
    const sels = selections(strategy, ctx, p, fmt);
    let res = { imported: 0, skipped: 0, errors: [] };
    if (sels.length > 0) res = await ctx.confirm(p.batchId, sels);
    if (res.errors.length) unexplainedSkips.push({ D, errors: res.errors.slice(0, 3) });
    const actual = await ctx.movements(accountId);
    const expectedBalance = opening + visible.reduce((s, m) => s + BigInt(m.cents) * 10000n, 0n);
    const actualBalance = toMicro(await ctx.balance(accountId));
    const step = { D, rows: p.records.length, selected: sels.length, ...res, errors: res.errors.length, expected: visible.length, actual: actual.length, balanceDiff: String(actualBalance - expectedBalance), warnings: p.warnings.filter((w) => !w.includes('já foi carregado')) };
    steps.push(step);
    if (!firstDivergence && (step.actual !== step.expected || step.balanceDiff !== '0')) firstDivergence = step;
  }
  // multiset comparison at the end
  const want = new Map();
  for (const m of moves) {
    const k = key(iso(m.day), BigInt(m.cents) * 10000n, fmt.describe(m));
    want.set(k, (want.get(k) ?? 0) + 1);
  }
  const got = new Map();
  for (const t of await ctx.movements(accountId)) {
    // the account side of the movement
    const line = t.accounts?.find((x) => x.id === accountId);
    const amount = line ? toMicro(line.amount) : null;
    const k = key(String(t.date).slice(0, 10), amount ?? (() => { throw new Error(`no account line: ${JSON.stringify(t)}`); })(), t.description);
    got.set(k, (got.get(k) ?? 0) + 1);
  }
  const lost = [];
  const duplicated = [];
  for (const [k, n] of want) if ((got.get(k) ?? 0) < n) lost.push({ k, missing: n - (got.get(k) ?? 0) });
  for (const [k, n] of got) if (n > (want.get(k) ?? 0)) duplicated.push({ k, extra: n - (want.get(k) ?? 0) });
  const last = steps.at(-1);
  return {
    name, movementsInMonth: moves.length, finalCount: last.actual, finalBalanceDiffMicro: last.balanceDiff,
    lostCount: lost.reduce((s, x) => s + x.missing, 0), duplicatedCount: duplicated.reduce((s, x) => s + x.extra, 0),
    lost, duplicated, firstDivergence, refusedLines: unexplainedSkips, steps,
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const ctx = await session(base);
  await ctx.rule('EXEMPLO', ctx.expense, 100).catch(() => {});
  await ctx.rule('ORDENADO EXEMPLO', ctx.income, 50).catch(() => {});
  const results = [];
  const only = process.argv[4];
  for (const f of Object.keys(FORMATS).filter((f) => !only || f === only)) {
    for (const variant of ['unique', 'repeats']) {
      for (const strategy of ['ui', 'review', 'api']) {
        const r = await runMonth(ctx, f, variant, strategy, SEED);
        results.push(r);
        console.log(`${r.name.padEnd(40)} expected=${r.movementsInMonth} got=${r.finalCount} lost=${r.lostCount} dup=${r.duplicatedCount} balDiffMicro=${r.finalBalanceDiffMicro} firstDivDay=${r.firstDivergence?.D ?? '-'} refused=${r.refusedLines.length}`);
      }
    }
  }
  const fs = await import('node:fs');
  fs.writeFileSync(new URL(`../evidence/scenarioA-${SEED}${only ? `-${only}` : ''}.json`, import.meta.url), JSON.stringify(results, null, 1));
}
