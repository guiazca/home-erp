// Runs each repro once against a FRESH EMPTY database (own API on 3345, own web server on 5185). Event driven: no
// sleeps, no polling. One Chrome at a time; each repro closes its browser in a finally block.
// usage: node repro/run-all.mjs UI-018 [UI-020 ...]   (summary goes to evidence/repro-summary-<ids>.json)
import { writeFileSync } from 'node:fs';
import { AGENT, recreate, startWeb, startApi, stop, runNode } from '../lib/stack.mjs';
const ids = process.argv.slice(2); const results = []; let web;
try {
  web = await startWeb();
  for (const id of ids) {
    let api, result = { code: null, output: '' };
    try { recreate('ui_repro'); api = await startApi('ui_repro'); result = await runNode([`repro/${id}.mjs`, 'http://127.0.0.1:3345', 'http://127.0.0.1:5185'], 100000, { capture: true }); }
    catch (e) { result.output = 'ARNÊS: ' + e.message; }
    finally { await stop(api); }
    writeFileSync(`${AGENT}/evidence/repro-${id}.txt`, result.output);
    results.push({ id, exitCode: result.code, meaning: result.code === 1 ? 'defeito presente' : result.code === 0 ? 'ausente' : 'não executado' });
    console.log(JSON.stringify(results.at(-1))); console.log(result.output.replace(/\s+/g, ' ').slice(0, 1100));
    writeFileSync(`${AGENT}/evidence/repro-summary-${ids.join('_')}.json`, JSON.stringify(results, null, 1));
  }
} finally { await stop(web); }
