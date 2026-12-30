import { FEED_URL, parseFeed } from './catalog';
import { markInErp } from './erp';
import type { PageMessage, PopupMessage, ReadyAnswer } from './messages';
import { isOwned, mergeOffers, nextToClaim, type Outcome } from './plan';
import { readState, writeState } from './state';

/**
 * Reads the store's public list every hour, which is one small request, and opens the store only when
 * there is a game to claim. One game at a time, with a pause between them. Nothing is kept in memory:
 * the browser stops this script whenever it is idle.
 */
const CHECK_MINUTES = 60;
const PAUSE_MINUTES = 1;
const CLAIM_LIMIT_MS = 30 * 60_000;
const ERP_RETRY_MS = 6 * 3_600_000;
/** A page that keeps reloading (a security check that never passes) does not hold the queue. */
const MAX_LOADS = 6;

let queue: Promise<unknown> = Promise.resolve();
/** Events arrive together; each one sees the state the one before it left. */
function inOrder<T>(work: () => Promise<T>): Promise<T> {
  const run = queue.then(work);
  queue = run.catch((error: unknown) => console.error('[home-erp]', error));
  return run;
}

function notify(id: string, title: string, message: string): void {
  void chrome.notifications.create(id, { type: 'basic', iconUrl: 'icon.png', title, message });
}

async function check(isManual: boolean): Promise<void> {
  const now = Date.now();
  const { enabled, games } = await readState();
  if (!enabled && !isManual) return;
  if (isManual) await writeState({ manual: [] });
  try {
    const response = await fetch(FEED_URL, { credentials: 'omit', signal: AbortSignal.timeout(20_000) });
    if (!response.ok) throw new Error(`store answered ${response.status}`);
    await writeState({ games: mergeOffers(games, parseFeed(await response.json(), now), now), checkedAt: now, checkFailed: false });
  } catch (error) {
    console.warn('[home-erp] store not read:', error);
    await writeState({ checkFailed: true });
  }
  await claimNext();
  await syncErp(isManual);
}

async function claimNext(): Promise<void> {
  const now = Date.now();
  const state = await readState();
  if (state.active) {
    if (now - state.active.startedAt < CLAIM_LIMIT_MS) return;
    await finish('failed');
    return;
  }
  if (!state.enabled && state.manual === null) return;

  const tried = new Set(state.manual ?? []);
  const next = nextToClaim(
    state.games.filter((game) => !tried.has(game.key)),
    now,
    state.manual !== null,
  );
  if (!next) {
    if (state.manual !== null) await writeState({ manual: null });
    return;
  }
  // Opened empty first: the page must not ask what to do before the claim is written down.
  const tab = await chrome.tabs.create({ url: 'about:blank', active: false });
  if (tab.id === undefined) return;
  await writeState({
    active: { key: next.key, tabId: tab.id, startedAt: now, loads: 0, returnTo: null },
    manual: state.manual && [...state.manual, next.key],
    games: state.games.map((game) => (game.key === next.key ? { ...game, attemptedAt: now } : game)),
  });
  await chrome.tabs.update(tab.id, { url: next.url });
}

async function finish(outcome: Outcome): Promise<void> {
  const { active, games } = await readState();
  if (!active) return;
  const game = games.find((candidate) => candidate.key === active.key);
  await writeState({ active: null, games: games.map((item) => (item.key === active.key ? { ...item, outcome } : item)) });
  // Back to where the person was, unless they already left the claim's tab.
  const isInFront = (await chrome.tabs.get(active.tabId).catch(() => undefined))?.active;
  if (isInFront && active.returnTo !== null) await chrome.tabs.update(active.returnTo, { active: true }).catch(() => undefined);
  await chrome.tabs.remove(active.tabId).catch(() => undefined);
  void chrome.notifications.clear('person');

  if (game && outcome === 'claimed') notify(`claimed-${game.key}`, 'Jogo resgatado', `${game.title} já está na sua biblioteca da Epic.`);
  if (outcome === 'signed-out')
    notify('signed-out', 'Entre na Epic', 'A sessão da Epic terminou neste browser. Entre na loja para a extensão continuar.');
  if (outcome === 'claimed' || outcome === 'owned') await syncErp(true);
  await chrome.alarms.create('next', { delayInMinutes: PAUSE_MINUTES });
}

async function syncErp(isNow: boolean): Promise<void> {
  const { erpOrigin, erp, games } = await readState();
  const keys = games.filter((game) => isOwned(game) && !game.inErp).map((game) => game.key);
  if (!erpOrigin || keys.length === 0) return;
  if (!isNow && erp && erp.result !== 'ok' && Date.now() - erp.at < ERP_RETRY_MS) return;

  const { result, marked } = await markInErp(erpOrigin, keys);
  const latest = await readState();
  await writeState({
    erp: { at: Date.now(), result },
    games: latest.games.map((game) => (marked.includes(game.key) ? { ...game, inErp: true } : game)),
  });
}

async function showClaimTab(tabId: number, withWindow: boolean): Promise<void> {
  const { active } = await readState();
  const { windowId } = await chrome.tabs.get(tabId);
  const [current] = await chrome.tabs.query({ active: true, windowId });
  if (active && current?.id !== undefined && current.id !== tabId) await writeState({ active: { ...active, returnTo: current.id } });
  const tab = await chrome.tabs.update(tabId, { active: true });
  if (withWindow && tab) await chrome.windows.update(tab.windowId, { focused: true });
}

async function onPage(message: PageMessage, tabId: number): Promise<ReadyAnswer | undefined> {
  const { active, games } = await readState();
  if (active?.tabId !== tabId) return { claim: false };
  switch (message.type) {
    case 'ready':
      if (active.loads >= MAX_LOADS) {
        await finish('failed');
        return { claim: false };
      }
      await writeState({ active: { ...active, loads: active.loads + 1 } });
      return { claim: true };
    case 'ask-person':
      notify(
        'person',
        'A Epic precisa de si',
        `Conclua a verificação para resgatar ${games.find((game) => game.key === active.key)?.title ?? 'o jogo'}.`,
      );
      await showClaimTab(tabId, true);
      return undefined;
    case 'person-done':
      void chrome.notifications.clear('person');
      return undefined;
    case 'show-tab':
      await showClaimTab(tabId, false);
      return undefined;
    case 'result':
      await finish(message.outcome);
      return undefined;
  }
}

chrome.runtime.onMessage.addListener((message: PageMessage | PopupMessage, sender, respond) => {
  if (sender.id !== chrome.runtime.id) return false;
  const work = (): Promise<unknown> => {
    if (message.type === 'check-now') return check(true);
    if (message.type === 'sync-erp') return syncErp(true);
    return sender.tab?.id === undefined ? Promise.resolve(undefined) : onPage(message, sender.tab.id);
  };
  void inOrder(work).then(respond, () => respond(undefined));
  return true;
});

chrome.alarms.onAlarm.addListener((alarm) => void inOrder(() => (alarm.name === 'next' ? claimNext() : check(false))));

// Closed by the person: that game is tried again later, and the queue goes on.
chrome.tabs.onRemoved.addListener((tabId) => {
  void inOrder(async () => {
    if ((await readState()).active?.tabId === tabId) await finish('failed');
  });
});

// The browser's own question can close the popup before it hears the answer.
chrome.permissions.onAdded.addListener(() => void inOrder(() => syncErp(true)));

// "Get" with an ended session leads to the sign-in page, where the claim script does not run.
chrome.tabs.onUpdated.addListener((tabId, change) => {
  if (!change.url || !/^https:\/\/www\.epicgames\.com\/id\//.test(change.url)) return;
  void inOrder(async () => {
    if ((await readState()).active?.tabId === tabId) await finish('signed-out');
  });
});

async function schedule(): Promise<void> {
  if (!(await chrome.alarms.get('check'))) await chrome.alarms.create('check', { delayInMinutes: 1, periodInMinutes: CHECK_MINUTES });
}
chrome.runtime.onInstalled.addListener(() => void schedule());
chrome.runtime.onStartup.addListener(() => {
  // Tab ids do not survive a restart of the browser.
  void inOrder(async () => {
    await writeState({ active: null });
    await schedule();
    await check(false);
  });
});
