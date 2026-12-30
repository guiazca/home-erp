// @vitest-environment jsdom
// Synthetic pages only: no real Steam page, account or game is used.
import { describe, expect, it } from 'vitest';
import { claimSteamGame, readSteamPage } from './steam-page';

const doc = (body: string) => new DOMParser().parseFromString(`<body>${body}</body>`, 'text/html');
const purchase = (inner: string) => `<div id="game_area_purchase">${inner}</div>`;
const FREE_ADD = purchase(`<div class="game_purchase_price">Free</div><a href="#"><span>Add to Account</span></a>`);
const PAID_CART = purchase(`<div class="game_purchase_price">€19.99</div><a href="#"><span>Add to Cart</span></a>`);
const OWNED = purchase(`<div class="game_area_already_owned">In your library</div>`);

describe('readSteamPage', () => {
  it('finds the add-to-account action of a free game', () => {
    expect(readSteamPage(doc(FREE_ADD)).kind).toBe('add');
  });

  it('does not offer to click a priced game', () => {
    expect(readSteamPage(doc(PAID_CART)).kind).toBe('priced');
  });

  it('does not click an add-to-account action whose price is not free', () => {
    const page = purchase(`<div class="game_purchase_price">€3.99</div><a><span>Add to Account</span></a>`);
    expect(readSteamPage(doc(page)).kind).toBe('priced');
  });

  it('reports a game already in the library', () => {
    expect(readSteamPage(doc(OWNED)).kind).toBe('owned');
  });

  it('stops at an age check and at a sign-in link', () => {
    expect(readSteamPage(doc(`<form id="agecheck_form"></form>${FREE_ADD}`)).kind).toBe('age-check');
    expect(readSteamPage(doc(`<div id="global_action_menu"><a href="/login/home/">Login</a></div>${FREE_ADD}`)).kind).toBe('signed-out');
  });

  it('is unknown when there is no purchase area', () => {
    expect(readSteamPage(doc('<p>nothing here</p>')).kind).toBe('unknown');
  });
});

describe('claimSteamGame', () => {
  it('claims a free game when the page reads as owned after the click', async () => {
    const page = doc(FREE_ADD);
    const host = {
      page,
      click: () => {
        page.querySelector('#game_area_purchase')!.innerHTML = OWNED.replace(/^<div id="game_area_purchase">|<\/div>$/g, '');
      },
      wait: () => Promise.resolve(),
    };
    expect(await claimSteamGame(host)).toBe('claimed');
  });

  it('does not report a claim when the click changes nothing', async () => {
    const page = doc(FREE_ADD);
    const host = { page, click: () => undefined, wait: () => Promise.resolve() };
    expect(await claimSteamGame(host)).toBe('failed');
  });

  it('never clicks a priced game', async () => {
    let clicks = 0;
    const host = { page: doc(PAID_CART), click: () => (clicks += 1), wait: () => Promise.resolve() };
    expect(await claimSteamGame(host)).toBe('not-free');
    expect(clicks).toBe(0);
  });

  it('hands an age check to the owner without clicking', async () => {
    let clicks = 0;
    const host = { page: doc(`<form id="agecheck_form"></form>${FREE_ADD}`), click: () => (clicks += 1), wait: () => Promise.resolve() };
    expect(await claimSteamGame(host)).toBe('needs-you');
    expect(clicks).toBe(0);
  });
});
