import { GET, LOADING, normalize, OWNED, REGION } from './labels';

/** What a product page shows. `loading` covers everything that may still change by itself. */
export type PageState =
  | { kind: 'get'; button: HTMLButtonElement }
  | { kind: 'owned' | 'signed-out' | 'unavailable' | 'person-needed' | 'loading' }
  | { kind: 'other'; label: string };

/** Only the game's own buy button: other buttons of the page belong to add-ons and editions. */
const BUY_BUTTON = '[data-testid="purchase-cta-button"], button[class*="_sidebarBuyButton_"]';
const CLOUDFLARE = '.cf_challenge_container, #challenge-form, #challenge-running';

const buyButtons = (doc: Document) => [...doc.querySelectorAll<HTMLButtonElement>(BUY_BUTTON)];
export const ownedButtons = (doc: Document): number => buyButtons(doc).filter((button) => OWNED.has(normalize(button.textContent))).length;

export function readPage(doc: Document): PageState {
  if (/^just a moment/i.test(doc.title.trim()) || doc.querySelector(CLOUDFLARE)) return { kind: 'person-needed' };
  if (doc.querySelector('egs-navigation')?.getAttribute('isloggedin') === 'false') return { kind: 'signed-out' };

  const gate = doc.querySelector('section[data-testid="content-gate"]');
  if (gate) {
    const text = normalize(`${gate.getAttribute('aria-label') ?? ''} ${gate.textContent ?? ''}`);
    return { kind: REGION.some((phrase) => text.includes(phrase)) ? 'unavailable' : 'person-needed' };
  }

  const buttons = buyButtons(doc);
  const get = buttons.find((button) => !button.disabled && GET.has(normalize(button.textContent)));
  if (get) return { kind: 'get', button: get };
  if (ownedButtons(doc) > 0) return { kind: 'owned' };
  const label = normalize(buttons[0]?.textContent);
  return label === '' || LOADING.has(label) ? { kind: 'loading' } : { kind: 'other', label };
}
