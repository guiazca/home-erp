import type { ErpResult } from './state';

/** Also used by the popup: `http://host:port`, without a path. */
export function originOf(address: string): string | null {
  try {
    const url = new URL(address.trim());
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.origin : null;
  } catch {
    return null;
  }
}

export interface MarkAnswer {
  result: ErpResult;
  marked: string[];
}

/**
 * Runs inside a page of the Home ERP, with the session the person already has there: the extension
 * holds no password and no token. It must not use anything from outside its own body.
 * A 404 is a game the server has not read yet; it is sent again later.
 */
export async function markInPage(keys: string[]): Promise<MarkAnswer> {
  const marked: string[] = [];
  for (const key of keys) {
    let status: number;
    try {
      status = (
        await fetch(`/api/v1/game-deals/free-offers/${encodeURIComponent(key)}/claimed`, { method: 'PUT', credentials: 'same-origin' })
      ).status;
    } catch {
      return { result: 'unreachable', marked };
    }
    if (status === 204) marked.push(key);
    else if (status === 401) return { result: 'signed-out', marked };
    else if (status === 403) return { result: 'app-off', marked };
    else if (status !== 404) return { result: 'unreachable', marked };
  }
  return { result: 'ok', marked };
}

function loaded(tabId: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const stop = (error?: Error) => {
      clearTimeout(timer);
      chrome.tabs.onUpdated.removeListener(listen);
      if (error) reject(error);
      else resolve();
    };
    const listen = (id: number, change: { status?: string }) => {
      if (id === tabId && change.status === 'complete') stop();
    };
    const timer = setTimeout(() => stop(new Error('timeout')), 20_000);
    chrome.tabs.onUpdated.addListener(listen);
    void chrome.tabs.get(tabId).then(
      (tab) => tab.status === 'complete' && stop(),
      () => stop(new Error('closed')),
    );
  });
}

/** Marks the games in the Home ERP through a tab in the background, closed at the end. */
export async function markInErp(origin: string, keys: string[]): Promise<MarkAnswer> {
  if (!(await chrome.permissions.contains({ origins: [`${origin}/*`] }))) return { result: 'no-permission', marked: [] };
  let tabId: number | undefined;
  try {
    tabId = (await chrome.tabs.create({ url: `${origin}/jogos-gratis`, active: false })).id;
    if (tabId === undefined) throw new Error('no tab');
    await loaded(tabId);
    const [run] = await chrome.scripting.executeScript({ target: { tabId }, func: markInPage, args: [keys] });
    return (run?.result) ?? { result: 'unreachable', marked: [] };
  } catch {
    return { result: 'unreachable', marked: [] };
  } finally {
    if (tabId !== undefined) await chrome.tabs.remove(tabId).catch(() => undefined);
  }
}
