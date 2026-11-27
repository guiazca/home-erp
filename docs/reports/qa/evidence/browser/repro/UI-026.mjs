// UI-026 (backup screen, /backup/* responses MOCKED in the browser: no backup-agent): the column says "Data (UTC)"
// but the value is rendered in the browser's local time zone.
import { run, setup, browser, open, finish } from './_common.mjs';
run(async () => {
  await setup();
  const b = await browser(); await b.send('Emulation.setTimezoneOverride', { timezoneId: 'America/Sao_Paulo' });
  const status = { config: { destinationId: 'local', schedule: { kind: 'off', hour: 3, minute: 0, weekday: 0 }, retention: { keepLast: 14 }, nextRun: null }, destinations: [{ id: 'local', ok: true, problem: null, freeBytes: 1, totalBytes: 2 }], running: null, maintenance: null, timezone: 'Europe/Lisbon', appVersion: '0.4.0-alpha.0' };
  const sets = [{ name: 'homeerp-20261126T023000Z', kind: 'scheduled-or-manual', createdAt: '2026-11-26T02:30:00Z', sizeBytes: 1, complete: true, appVersion: '0.4.0-alpha.0', legacy: false, schemaLatest: 'x', retentionCandidate: false, lastVerify: null }];
  b.on('Fetch.requestPaused', (p) => { const path = new URL(p.request.url).pathname; const body = path.endsWith('/status') ? status : path.endsWith('/backups') ? sets : []; void b.send('Fetch.fulfillRequest', { requestId: p.requestId, responseCode: 200, responseHeaders: [{ name: 'Content-Type', value: 'application/json' }], body: Buffer.from(JSON.stringify(body)).toString('base64') }); });
  await b.send('Fetch.enable', { patterns: [{ urlPattern: '*/api/v1/backup/*' }] });
  await open(b, '/configuracoes/backup'); await b.sleep(800);
  const ui = await b.evaluate(`({ header: document.querySelector('main table th').textContent, value: document.querySelector('main table tbody td').childNodes[0].textContent })`);
  await finish(b, ui.header.includes('UTC') && !ui.value.includes('02:30'), { mocked: true, createdAtUtc: '2026-11-26T02:30:00Z', browserZone: 'America/Sao_Paulo', ...ui });
});
