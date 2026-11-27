// CON-007: "provider name already exists" (case-insensitive) is bypassed by two parallel creations. usage: node CON-007.mjs <apiBase>
import { household, must, uniq, verdict } from './_client.mjs';
const { c } = await household(); let dup = 0;
for (let round = 0; round < 5; round++) {
  const n = uniq('Energia Sintetica');
  await Promise.all([n.toLowerCase(), n.toUpperCase()].map((name) => c.post('/providers', { name })));
  if (must(await c.get('/providers'), 'list').filter((p) => p.name.toLowerCase() === n.toLowerCase()).length > 1) dup++;
}
const seqName = uniq('Seq'); await c.post('/providers', { name: seqName.toLowerCase() }); const s = await c.post('/providers', { name: seqName.toUpperCase() });
verdict(dup > 0, `duplicate providers in ${dup} of 5 parallel rounds; sequential control answered ${s.status}`);
