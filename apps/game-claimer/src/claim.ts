import { checkouts, findConsent, findDeviceContinue, frames, isCaptchaShown, isDone, readOrder } from './checkout';
import type { Outcome } from './plan';
import { ownedButtons, readPage } from './page';

export interface ClaimHost {
  page: Document;
  now(): number;
  wait(ms: number): Promise<void>;
  /** A person is needed: brings the tab forward and says so. Called once for each check. */
  askPerson(): void;
  personDone(): void;
  /** A hidden tab can be too slow to finish the checkout. */
  showTab(): void;
}

const POLL = 500;
const PAGE_MS = 45_000;
const CHECKOUT_MS = 90_000;
const SLOW_MS = 30_000;
const PERSON_MS = 10 * 60_000;

function click(button: HTMLElement): void {
  for (const type of ['mousedown', 'mouseup', 'click']) button.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true }));
}

/** Claims the game of the page it runs in. It never clicks a button that reads as a paid order. */
export async function claimGame(host: ClaimHost): Promise<Outcome> {
  const start = await waitForButton(host);
  if (typeof start === 'string') return start;

  const ownedBefore = ownedButtons(host.page);
  const clickedAt = host.now();
  click(start);
  return finishCheckout(host, ownedBefore, clickedAt);
}

async function waitForButton(host: ClaimHost): Promise<HTMLButtonElement | Outcome> {
  let deadline = host.now() + PAGE_MS;
  let asked = false;
  let last = readPage(host.page);
  for (; host.now() < deadline; await host.wait(POLL), last = readPage(host.page)) {
    if (last.kind === 'get') {
      if (asked) host.personDone();
      return last.button;
    }
    if (last.kind === 'owned' || last.kind === 'signed-out' || last.kind === 'unavailable') return last.kind;
    if (last.kind === 'person-needed' && !asked) {
      asked = true;
      deadline = host.now() + PERSON_MS;
      host.askPerson();
    }
  }
  if (last.kind === 'person-needed') return 'needs-you';
  return last.kind === 'other' ? 'not-free' : 'failed';
}

async function finishCheckout(host: ClaimHost, ownedBefore: number, clickedAt: number): Promise<Outcome> {
  const { page } = host;
  let deadline = clickedAt + CHECKOUT_MS;
  let captcha = false;
  let shown = false;
  let ordered = false;
  let consented = false;
  let sawPaid = false;

  for (; host.now() < deadline; await host.wait(POLL)) {
    if (isDone(page, ownedBefore)) return 'claimed';

    if (isCaptchaShown([page, ...frames(page)])) {
      if (!captcha) {
        captcha = true;
        deadline = host.now() + PERSON_MS;
        host.askPerson();
      }
      continue;
    }
    if (captcha) {
      // The store may go on by itself or want the same step again.
      captcha = false;
      ordered = consented = false;
      deadline = host.now() + CHECKOUT_MS;
      host.personDone();
      await host.wait(3000);
      continue;
    }

    const notSupported = findDeviceContinue([page, ...frames(page)]);
    if (notSupported) {
      click(notSupported);
      await host.wait(1000);
      continue;
    }

    const order = readOrder(checkouts(page));
    sawPaid = order.kind === 'paid';
    // The price changed after the free order was sent: nothing else is clicked.
    if (sawPaid && ordered) return 'not-free';
    if (order.kind === 'free' && !ordered) {
      // Read again once the dialog has settled, right before the click: the order can still change.
      await host.wait(400);
      const settled = readOrder(checkouts(page));
      if (settled.kind !== 'free') continue;
      ordered = true;
      click(settled.button);
      deadline = Math.max(deadline, host.now() + CHECKOUT_MS);
      await host.wait(1000);
      continue;
    }
    const consent = ordered && !consented ? findConsent(checkouts(page)) : null;
    if (consent) {
      consented = true;
      click(consent);
      await host.wait(1000);
      continue;
    }

    if (!shown && host.now() - clickedAt > SLOW_MS) {
      shown = true;
      host.showTab();
    }
  }
  if (isDone(page, ownedBefore)) return 'claimed';
  if (captcha) return 'needs-you';
  return sawPaid ? 'not-free' : 'failed';
}
