// M5: /transactions cursor pagination omits and repeats rows when (date, createdAt) ties.
// Fresh empty database. Ties arise naturally from concurrent writes (createdAt has ms precision),
// so frequency depends on timing: several independent rounds (distinct dates) are used.
import { boot, setup, verdicts, control } from './_lib.mjs';
const api = await setup(boot(150_000));
const acc = await api.account('Conta');
const cat = await api.category('Cat');
const walk = async (date, limit) => {
  const seen = []; let cursor = null; let pages = 0;
  do {
    const r = await api.get(`/transactions?from=${date}&to=${date}&limit=${limit}${cursor ? `&cursor=${cursor}` : ''}`);
    seen.push(...r.items.map((t) => t.id)); cursor = r.nextCursor;
  } while (cursor && ++pages < 500);
  return seen;
};
const analyse = async (date) => {
  const all = (await api.get(`/transactions?from=${date}&to=${date}&limit=200`)).items;
  const truth = new Set(all.map((t) => t.id));
  const out = [];
  for (const limit of [3, 7, 10]) {
    const seen = await walk(date, limit);
    const uniq = new Set(seen);
    out.push({ limit, total: truth.size, returned: seen.length, repeated: seen.length - uniq.size, omitted: [...truth].filter((id) => !uniq.has(id)).length });
  }
  return out;
};
// Control: sequential writes, distinct createdAt.
for (let i = 0; i < 60; i++) await api.expense(acc, cat, `${i + 1}.00`, '2026-03-01', `seq-${i}`);
const ctrl = await analyse('2026-03-01');
control('sequential writes paginate exactly', ctrl.every((c) => c.repeated === 0 && c.omitted === 0 && c.returned === 60), JSON.stringify(ctrl));

let failing = 0, walks = 0, om = 0, rep = 0;
for (let round = 0; round < 5; round++) {
  const date = `2026-04-0${round + 1}`;
  let next = 0;
  await Promise.all(Array.from({ length: 20 }, async () => { while (next < 100) { const i = next++; await api.expense(acc, cat, `${i + 1}.00`, date, `par-${round}-${i}`); } }));
  const res = await analyse(date);
  console.log(`round ${round} (100 rows, 20 concurrent writers): ${JSON.stringify(res)}`);
  for (const c of res) { walks++; om += c.omitted; rep += c.repeated; if (c.omitted || c.repeated) failing++; }
}
verdicts([['M5', failing > 0, `${failing} of ${walks} walks wrong; ${om} omissions, ${rep} repeats in total`]]);
