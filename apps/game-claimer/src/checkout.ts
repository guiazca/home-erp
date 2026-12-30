import { CONSENT, CONTINUE, DONE, FREE_ORDER, isPaidOrder, normalize, NOT_SUPPORTED, TOTAL } from './labels';
import { ownedButtons } from './page';

/**
 * Reads the store's checkout, which opens in a frame of the same site. The store writes "Add to library"
 * only when its server priced the order at zero, so that button is the only one that places an order here.
 * Anything that reads as a paid order, or a total other than zero, holds the click back.
 */
export type Order = { kind: 'free'; button: HTMLButtonElement } | { kind: 'paid' } | { kind: 'none' };

export function frames(page: Document): Document[] {
  return [...page.querySelectorAll('iframe')].flatMap((frame) => {
    try {
      const doc = frame.contentDocument;
      return doc && /^https?:$/.test(doc.location?.protocol ?? '') ? [doc] : [];
    } catch {
      return []; // another site's frame, such as the captcha's
    }
  });
}

/** The product page is never read as a checkout: it can sell an edition or an add-on. */
export function checkouts(page: Document): Document[] {
  return frames(page).filter((doc) => /^\/(?:[a-z]{2}(?:-[a-z]{2,4})?\/)?(?:checkout|purchase)(?:\/|$)/i.test(doc.location.pathname));
}

/** The checkout carries its own texts in a script, by key, whatever the language of the account. */
function message(docs: readonly Document[], key: string): string | undefined {
  const pattern = new RegExp(`"${key.replaceAll('.', '\\.')}"\\s*:\\s*("(?:[^"\\\\]|\\\\.)*")`);
  for (const doc of docs) {
    for (const script of doc.querySelectorAll('script:not([src])')) {
      const found = pattern.exec(script.textContent ?? '')?.[1];
      if (!found) continue;
      try {
        return normalize(String(JSON.parse(found)));
      } catch {
        // not a text; keep looking
      }
    }
  }
  return undefined;
}

const buttons = (docs: readonly Document[]) => docs.flatMap((doc) => [...doc.querySelectorAll<HTMLButtonElement>('button')]);

/** True when a "Total" row shows an amount that is not zero. A row that cannot be read holds nothing back. */
function hasPaidTotal(docs: readonly Document[]): boolean {
  return docs.some((doc) =>
    [...doc.querySelectorAll('body *')]
      .filter(
        (element) =>
          element.childElementCount === 0 && !element.closest('script, style, template') && TOTAL.has(normalize(element.textContent)),
      )
      .some((label) => {
        const row = label.parentElement;
        if (!row) return false;
        const rest = normalize(
          [...row.children]
            .filter((cell) => cell !== label)
            .map((cell) => cell.textContent)
            .join(' '),
        );
        const digits = rest.replace(/\D/g, '');
        return digits !== '' && !/^0+$/.test(digits);
      }),
  );
}

export function readOrder(docs: readonly Document[]): Order {
  const payNow = message(docs, 'pay.now');
  const all = buttons(docs);
  // A disabled one counts: it is how the store shows a paid order without a payment method.
  if (all.some((button) => isPaidOrder(normalize(button.textContent), payNow)) || hasPaidTotal(docs)) return { kind: 'paid' };
  const translated = message(docs, 'add.to.library');
  const button = all.find((candidate) => {
    const label = normalize(candidate.textContent);
    return !candidate.disabled && (FREE_ORDER.has(label) || (label !== '' && label === translated));
  });
  return button ? { kind: 'free', button } : { kind: 'none' };
}

/** The consent the EU asks for (right of withdrawal), shown after the free order. */
export function findConsent(docs: readonly Document[]): HTMLButtonElement | null {
  const translated = message(docs, 'i.accept');
  return (
    buttons(docs).find((button) => {
      const label = normalize(button.textContent);
      return !button.disabled && (CONSENT.has(label) || (label !== '' && label === translated));
    }) ?? null
  );
}

/** "This device is not supported": the game can still be claimed. */
export function findDeviceContinue(docs: readonly Document[]): HTMLButtonElement | null {
  for (const dialog of docs.flatMap((doc) => [...doc.querySelectorAll('[role="dialog"]')])) {
    const text = normalize(dialog.textContent);
    if (!NOT_SUPPORTED.some((phrase) => text.includes(phrase))) continue;
    const button = [...dialog.querySelectorAll('button')].find(
      (candidate) => !candidate.disabled && CONTINUE.has(normalize(candidate.textContent)),
    );
    if (button) return button;
  }
  return null;
}

/** The store keeps an empty captcha frame in every page; only a visible one waits for a person. */
export function isCaptchaShown(docs: readonly Document[]): boolean {
  return docs
    .flatMap((doc) => [...doc.querySelectorAll<HTMLIFrameElement>('iframe[src*="hcaptcha.com"]')])
    .some((frame) => {
      const { width, height } = frame.getBoundingClientRect();
      return width > 0 && height > 0 && frame.ownerDocument.defaultView?.getComputedStyle(frame).visibility !== 'hidden';
    });
}

const LAUNCHER_PROMPT =
  '#launcher-onboard-install-prompt-title, #launcher-onboard-rewards-intro-title, #launcher-onboard-install-retry-title';

/** innerText, because the page also carries these texts in a script. */
function saysDone(doc: Document): boolean {
  const text = normalize(doc.body?.innerText);
  return DONE.some((phrase) => text.includes(phrase));
}

/** What the product page showed before the order, so that its own words never read as a finished claim. */
export interface Before {
  owned: number;
  saidDone: boolean;
}
export const lookBefore = (page: Document): Before => ({ owned: ownedButtons(page), saidDone: saysDone(page) });

export function isDone(page: Document, before: Before): boolean {
  const inside = frames(page);
  return (
    ownedButtons(page) > before.owned ||
    [page, ...inside].some((doc) => doc.querySelector(LAUNCHER_PROMPT) !== null) ||
    (before.saidDone ? inside : [page, ...inside]).some(saysDone)
  );
}
