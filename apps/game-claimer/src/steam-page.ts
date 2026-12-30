import { normalize } from './labels';
import type { Outcome } from './plan';

/**
 * Steam's free-to-keep page: reads what the store page shows and, only when it is a free game with the
 * «add to account» action, clicks that action once. It never clicks a cart or purchase button, never
 * types a password or a code, and never passes an age or human check.
 *
 * UNVERIFIED: the selectors and labels below are written from how Steam's public pages are known to
 * look. They have not been checked against the live store or a signed-in account. Confirm them before
 * relying on this claim; until then the claim is only exercised with synthetic pages in tests.
 */

export type SteamPageState =
  | { kind: 'add'; button: HTMLElement }
  | { kind: 'owned' }
  | { kind: 'signed-out' }
  | { kind: 'age-check' }
  | { kind: 'priced' }
  | { kind: 'unknown' };

const PURCHASE = '#game_area_purchase';
const AGE_CHECK = '#agecheck_form';
const SIGN_IN = '#global_action_menu a[href*="/login"]';
const OWNED_NOTE = '.game_area_already_owned';
const PRICE = '.game_purchase_price';

/** The add-to-account action of a free game. Cart and buy actions are not in this list on purpose. */
const ADD_FREE = new Set(
  [
    'Add to Account',
    'Adicionar à Conta',
    'Adicionar à minha conta',
    'Añadir a la cuenta',
    'Zum Konto hinzufügen',
    'Aggiungi all’account',
  ].map(normalize),
);
const FREE_PRICE = new Set(['Free', 'Grátis', 'Gratis', 'Kostenlos', 'Gratuit', 'Gratuito'].map(normalize));

export function readSteamPage(doc: Document): SteamPageState {
  if (doc.querySelector(AGE_CHECK)) return { kind: 'age-check' };
  if (doc.querySelector(SIGN_IN)) return { kind: 'signed-out' };

  const purchase = doc.querySelector<HTMLElement>(PURCHASE);
  if (!purchase) return { kind: 'unknown' };
  if (purchase.querySelector(OWNED_NOTE)) return { kind: 'owned' };

  const add = [...purchase.querySelectorAll<HTMLElement>('a, button')].find(
    (element) => !element.hasAttribute('disabled') && ADD_FREE.has(normalize(element.textContent)),
  );
  if (!add) return { kind: 'priced' };

  const price = normalize(purchase.querySelector(PRICE)?.textContent);
  return FREE_PRICE.has(price) ? { kind: 'add', button: add } : { kind: 'priced' };
}

export interface SteamClaimHost {
  page: Document;
  click(element: HTMLElement): void;
  wait(ms: number): Promise<void>;
}

/**
 * Claims the free game of the page. The result is `claimed` only when the page reads as owned again
 * after the click, so a click that did nothing is not reported as a claim.
 */
export async function claimSteamGame(host: SteamClaimHost): Promise<Outcome> {
  const state = readSteamPage(host.page);
  switch (state.kind) {
    case 'owned':
      return 'owned';
    case 'signed-out':
      return 'signed-out';
    case 'age-check':
      return 'needs-you';
    case 'priced':
      return 'not-free';
    case 'unknown':
      return 'failed';
    case 'add':
      host.click(state.button);
      await host.wait(3_000);
      return readSteamPage(host.page).kind === 'owned' ? 'claimed' : 'failed';
  }
}
