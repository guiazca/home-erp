import type { GameRecord } from './plan';

/** Everything the extension remembers, in this browser only. */
export interface State {
  enabled: boolean;
  games: GameRecord[];
  checkedAt: number | null;
  checkFailed: boolean;
  /** The one claim in progress. Kept in storage because the background can be stopped at any moment. */
  active: {
    key: string;
    tabId: number;
    startedAt: number;
    loads: number;
    /** The tab the person was in when the claim came forward. */ returnTo: number | null;
  } | null;
  /** Set by "Check now" until nothing is left to try: the games already tried in this round. */
  manual: string[] | null;
  erpOrigin: string | null;
  erp: { at: number; result: ErpResult } | null;
}

export type ErpResult = 'ok' | 'signed-out' | 'app-off' | 'no-permission' | 'unreachable';

const EMPTY: State = {
  enabled: false,
  games: [],
  checkedAt: null,
  checkFailed: false,
  active: null,
  manual: null,
  erpOrigin: null,
  erp: null,
};

export async function readState(): Promise<State> {
  return { ...EMPTY, ...(await chrome.storage.local.get()) };
}

export async function writeState(change: Partial<State>): Promise<void> {
  await chrome.storage.local.set(change);
}
