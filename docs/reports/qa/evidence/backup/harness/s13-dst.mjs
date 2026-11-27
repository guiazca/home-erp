// nextRun() of the audited commit, imported as is, across DST changes. TZ comes from the environment.
//   TZ=Europe/Lisbon node s13-dst.mjs
import path from 'node:path';
const { nextRun } = await import(path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'src-head/apps/backup-agent/src/schedule.ts'));
const local = (d) => d.toLocaleString('sv-SE') + ` (${d.toISOString().slice(0, 16)}Z)`;
function walk(schedule, fromIso, n) {
  let after = new Date(fromIso); const runs = [];
  for (let i = 0; i < n; i++) { after = nextRun(schedule, after); runs.push(after); }
  return runs;
}
let bad = 0;
for (const [label, from] of [['spring forward', '2027-03-26T12:00:00Z'], ['fall back', '2026-10-23T12:00:00Z']]) {
  for (const [hour, minute] of [[0, 30], [1, 30], [2, 30], [3, 0]]) {
    const runs = walk({ kind: 'daily', hour, minute, weekday: 0 }, from, 5);
    const days = runs.map((d) => d.toLocaleDateString('sv-SE'));
    const dup = days.length - new Set(days).size;
    const gaps = runs.slice(1).map((d, i) => (d - runs[i]) / 3600_000);
    const skipped = gaps.some((h) => h > 26);
    if (dup || skipped) bad++;
    console.log(`${process.env.TZ} ${label} daily ${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}: gaps(h)=${gaps.join(',')} duplicated-days=${dup} skipped-day=${skipped}`);
    if (hour === 1) console.log('   ', runs.map(local).join(' | '));
  }
  // polling every 30 s through the change, as main.ts does: how many runs per local day?
  let slot = new Date(from); const fired = [];
  for (let now = Date.parse(from); now < Date.parse(from) + 5 * 86400_000; now += 30_000) {
    const next = nextRun({ kind: 'daily', hour: 1, minute: 30, weekday: 0 }, slot);
    if (next && next.getTime() <= now) { slot = next; fired.push(next); }
  }
  console.log(`   30 s polling at 01:30: ${fired.length} runs in 5 days, distinct days ${new Set(fired.map((d) => d.toLocaleDateString('sv-SE'))).size}`);
}
const weekly = walk({ kind: 'weekly', hour: 1, minute: 30, weekday: 0 }, '2027-03-20T12:00:00Z', 4);
console.log('weekly Sunday 01:30 across spring forward:', weekly.map(local).join(' | '));
console.log(bad ? `anomalies: ${bad}` : 'no duplicated or skipped day');
