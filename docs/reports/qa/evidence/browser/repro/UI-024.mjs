// UI-024: in the calendar grid (a) event titles are truncated and (b) "done" and "overdue" differ only by the colour of
// the left border (green vs red): same visible text, background, decoration and no icon (WCAG 1.4.1).
import { run, setup, browser, open, finish, inconclusive } from './_common.mjs';
run(async () => {
  const { must } = await setup();
  const month = new Date().toISOString().slice(0, 8);
  const ids = [];
  for (const [i, day] of [[1, '01'], [2, '02']]) ids.push((await must('POST', '/calendar/events', { title: `Prazo fiscal sintético número ${i}`, kind: 'TAX', startDate: month + day, idempotencyKey: `repro-evento-calendario-000${i}` })).id);
  await must('PUT', `/calendar/events/${ids[0]}/occurrences/${month}01`, { status: 'PAID' });
  const b = await browser(); await open(b, '/calendario');
  const events = await b.evaluate(`[...document.querySelectorAll('.calendar__event')].map((e) => { const s = getComputedStyle(e); return { status: e.getAttribute('aria-label').split(', ').at(-1), truncated: e.scrollWidth > e.clientWidth + 1, tooltip: Boolean(e.title), h: Math.round(e.getBoundingClientRect().height), look: { bg: s.backgroundColor, color: s.color, deco: s.textDecorationLine, before: getComputedStyle(e, '::before').content, icons: e.querySelectorAll('*').length }, border: s.borderLeftColor }; })`);
  if (events.length !== 2 || events[0].status === events[1].status) inconclusive('não há dois eventos com estados diferentes: ' + JSON.stringify(events));
  const onlyColour = JSON.stringify(events[0].look) === JSON.stringify(events[1].look) && events[0].border !== events[1].border;
  await finish(b, onlyColour || events.some((e) => e.truncated), { onlyBorderColourDiffers: onlyColour, events });
});
