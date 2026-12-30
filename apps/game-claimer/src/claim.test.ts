// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { claimGame, type ClaimHost } from './claim';

const PRODUCT = (label: string) =>
  `<egs-navigation isloggedin="true"></egs-navigation><button data-testid="purchase-cta-button">${label}</button>`;
const TOTAL = (amount: string) => `<div><span>Total</span><span>${amount}</span></div>`;
const FREE = `${TOTAL('€0.00')}<button>Add to library</button>`;
const PAID = `${TOTAL('€19.99')}<button>Pay Now</button>`;

/** A made-up store: the test decides what the page shows, and every click on the checkout is written down. */
function store() {
  const clicks: string[] = [];
  const calls: string[] = [];
  const timers: { at: number; run: () => void }[] = [];
  let time = 0;
  let frame: Document | null = null;

  const host: ClaimHost = {
    page: document,
    now: () => time,
    wait: (ms) => {
      time += ms;
      // Without this, a claim that never ends would hang the run instead of failing it.
      if (time > 60 * 60_000) return Promise.reject(new Error('the claim did not end'));
      for (const timer of timers.splice(0)) {
        if (timer.at <= time) timer.run();
        else timers.push(timer);
      }
      return Promise.resolve();
    },
    askPerson: () => calls.push('askPerson'),
    personDone: () => calls.push('personDone'),
    showTab: () => calls.push('showTab'),
  };

  const openCheckout = (body: string, onClick: (label: string) => void = () => undefined, path = '/purchase') => {
    frame = document.implementation.createHTMLDocument();
    frame.body.innerHTML = body;
    frame.addEventListener('click', (event) => {
      const label = (event.target as HTMLElement).textContent ?? '';
      clicks.push(label);
      onClick(label);
    });
    const inner = frame;
    const element = document.createElement('iframe');
    // jsdom loads no frames: this one answers as a checkout page of the same site would.
    Object.defineProperty(element, 'contentDocument', {
      value: {
        location: { protocol: 'https:', pathname: path },
        body: inner.body,
        querySelector: inner.querySelector.bind(inner),
        querySelectorAll: inner.querySelectorAll.bind(inner),
      },
    });
    document.body.append(element);
  };

  return {
    host,
    clicks,
    calls,
    openCheckout,
    after: (ms: number, run: () => void) => timers.push({ at: time + ms, run }),
    onGet: (run: () => void) => document.querySelector('button')!.addEventListener('click', run),
    show: (body: string) => (frame!.body.innerHTML = body),
    setTotal: (amount: string) => (frame!.querySelector('span + span')!.textContent = amount),
    setOwned: () => (document.querySelector('[data-testid="purchase-cta-button"]')!.textContent = 'In Library'),
  };
}

function captcha() {
  const element = document.createElement('iframe');
  element.setAttribute('src', 'https://newassets.hcaptcha.com/x');
  element.getBoundingClientRect = () => ({ width: 300, height: 300 }) as DOMRect;
  document.body.append(element);
  return element;
}

beforeEach(() => {
  document.body.innerHTML = PRODUCT('Get');
});

describe('claimGame', () => {
  it('orders the free game once and reports it claimed', async () => {
    const s = store();
    s.onGet(() => s.openCheckout(FREE, () => s.after(2000, s.setOwned)));

    expect(await claimGame(s.host)).toBe('claimed');
    expect(s.clicks).toEqual(['Add to library']);
  });

  it('accepts the consent asked after the free order, once', async () => {
    const s = store();
    s.onGet(() =>
      s.openCheckout(`${FREE}<button>I accept</button>`, (label) => {
        if (label === 'I accept') s.after(2000, s.setOwned);
      }),
    );

    expect(await claimGame(s.host)).toBe('claimed');
    expect(s.clicks).toEqual(['Add to library', 'I accept']);
  });

  it('clicks nothing on a paid checkout', async () => {
    const s = store();
    s.onGet(() => s.openCheckout(PAID));

    expect(await claimGame(s.host)).toBe('not-free');
    expect(s.clicks).toEqual([]);
  });

  it('reads the order again right before the click, and stops when it became paid', async () => {
    const s = store();
    s.onGet(() => {
      s.openCheckout(FREE);
      // Only the amount changes: the button on screen stays the same one.
      s.after(300, () => s.setTotal('€19.99'));
    });

    expect(await claimGame(s.host)).toBe('not-free');
    expect(s.clicks).toEqual([]);
  });

  it('stops at once when the price changes after the free order, even with a consent on screen', async () => {
    const s = store();
    s.onGet(() => s.openCheckout(FREE, () => s.show(`${PAID}<button>I accept</button>`)));

    expect(await claimGame(s.host)).toBe('not-free');
    expect(s.clicks).toEqual(['Add to library']);
  });

  it('ignores a free order button in a frame that is not the checkout', async () => {
    const s = store();
    s.onGet(() => s.openCheckout(FREE, undefined, '/en-US/p/another-game'));

    expect(await claimGame(s.host)).toBe('failed');
    expect(s.clicks).toEqual([]);
  });

  it('leaves the captcha to the person, clicks nothing meanwhile, and goes on afterwards', async () => {
    const s = store();
    const clicksDuringCaptcha: number[] = [];
    s.onGet(() => {
      s.openCheckout(FREE, () => s.after(2000, s.setOwned));
      const check = captcha();
      s.after(20_000, () => {
        clicksDuringCaptcha.push(s.clicks.length);
        check.remove();
      });
    });

    expect(await claimGame(s.host)).toBe('claimed');
    expect(clicksDuringCaptcha).toEqual([0]);
    expect(s.calls).toEqual(['askPerson', 'personDone']);
    expect(s.clicks).toEqual(['Add to library']);
  });

  it('gives up asking for the person after ten minutes, not before', async () => {
    const s = store();
    s.onGet(() => captcha());

    expect(await claimGame(s.host)).toBe('needs-you');
    expect(s.calls).toEqual(['askPerson']);
    expect(s.host.now()).toBeGreaterThanOrEqual(10 * 60_000);
    expect(s.host.now()).toBeLessThan(11 * 60_000);
  });

  it('shows a tab that is taking too long, once, and ends as failed', async () => {
    const s = store();

    expect(await claimGame(s.host)).toBe('failed');
    expect(s.calls).toEqual(['showTab']);
  });

  it.each([
    ['owned', PRODUCT('In Library')],
    ['signed-out', PRODUCT('Get').replace('true', 'false')],
    ['not-free', PRODUCT('Buy Now')],
    ['failed', PRODUCT('Loading')],
  ])('ends as %s without pressing the button of the page', async (outcome, body) => {
    document.body.innerHTML = body;
    const s = store();
    let pressed = 0;
    s.onGet(() => (pressed += 1));

    expect(await claimGame(s.host)).toBe(outcome);
    expect(pressed).toBe(0);
  });
});
