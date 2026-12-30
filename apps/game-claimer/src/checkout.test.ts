// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { findConsent, readOrder } from './checkout';
import { readPage } from './page';

const doc = (body: string) => new DOMParser().parseFromString(`<body>${body}</body>`, 'text/html');
const FREE = '<button><span>Add to library</span></button>';

describe('readOrder', () => {
  it('takes the free order button', () => {
    expect(readOrder([doc(FREE)]).kind).toBe('free');
    expect(readOrder([doc(`<div><span>Total</span><span>€0.00</span></div>${FREE}`)]).kind).toBe('free');
  });

  it.each([
    ['a paid button', '<button>Pay Now</button>'],
    ['a paid button beside the free one', `${FREE}<button disabled>Place Order</button>`],
    ['a price in the button', '<button>Pay €3.99</button>'],
    ['a total that is not zero', `<div><span>Total</span><span>€3.99</span></div>${FREE}`],
    ['a paid button in the language of the account', `<script>x={"pay.now":"Betala nu"}</script><button>Betala nu</button>${FREE}`],
  ])('holds the click back on %s', (_case, body) => {
    expect(readOrder([doc(body)]).kind).toBe('paid');
  });

  it('ignores a disabled button and one it does not know', () => {
    expect(readOrder([doc('<button disabled>Add to library</button><button>Apply code</button>')]).kind).toBe('none');
  });

  it("follows the checkout's own words in another language", () => {
    const page = doc(
      '<script>x={"add.to.library":"L\\u00e4gg till","i.accept":"Jag godk\\u00e4nner"}</script><button>Lägg till</button><button>Jag godkänner</button>',
    );
    expect(readOrder([page]).kind).toBe('free');
    expect(findConsent([page])?.textContent).toBe('Jag godkänner');
  });
});

describe('readPage', () => {
  const buy = (label: string) =>
    `<egs-navigation isloggedin="true"></egs-navigation><button data-testid="purchase-cta-button">${label}</button>`;

  it.each([
    ['get', buy('Get')],
    ['get', buy('Obter')],
    ['owned', buy('In Library')],
    ['loading', buy('Loading')],
    ['other', buy('Buy Now')],
    ['loading', '<p>no button yet</p><button>Get</button>'],
    ['signed-out', buy('Get').replace('true', 'false')],
    ['person-needed', '<div id="challenge-running"></div>'],
    ['person-needed', '<section data-testid="content-gate">Enter your PIN</section>'],
    ['unavailable', '<section data-testid="content-gate">This content is currently unavailable in your platform or region.</section>'],
  ])('reads %s', (kind, body) => {
    expect(readPage(doc(body)).kind).toBe(kind);
  });
});
