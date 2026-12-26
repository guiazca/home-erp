// Keyboard focus check in WebKit (Playwright), for UI-013 (#248).
//
// Usage (from apps/web, with the dev server running):
//   BASE=http://127.0.0.1:5173 node scripts/keyboard-focus-webkit.mjs
//
// Needs the WebKit browser: `pnpm exec playwright install webkit`.
// Fictional data only: every /api call is intercepted, no database is used.
//
// Check B1 needs the narrow-menu focus return (Escape gives focus back to the
// toggle). Check A1 needs focus to move into the movement form when it opens.
import { webkit } from '@playwright/test';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5173';
const ME = {
  user: { id: 'u1', email: 'teste@exemplo.local', displayName: 'Teste' },
  household: { id: 'h1', name: 'Casa Teste', baseCurrency: 'EUR', timezone: 'Europe/Lisbon', locale: 'pt-PT' },
  role: 'OWNER',
};
const rows = [
  {
    id: 't1',
    kind: 'EXPENSE',
    status: 'CLEARED',
    description: 'Movimento fictício 1',
    date: '2026-11-10',
    merchant: null,
    category: { id: 'c1', name: 'Categoria fictícia', type: 'EXPENSE' },
    accounts: [{ id: 'a1', name: 'Banco fictício', kind: 'ASSET', amount: '-10.000000' }],
    amount: '10.000000',
    currency: 'EUR',
    refundLinked: '0.000000',
    installment: null,
  },
];
const json = (body, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });

async function openPage(browser, width) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, locale: 'pt-PT' });
  const page = await ctx.newPage();
  await page.route('**/api/v1/**', (route) => {
    const p = new URL(route.request().url()).pathname.replace('/api/v1', '');
    if (p === '/auth/me') return route.fulfill(json(ME));
    if (p === '/accounts')
      return route.fulfill(
        json([
          { id: 'a1', name: 'Banco fictício', kind: 'ASSET', type: 'CHECKING', currency: 'EUR', balance: '0.000000', archived: false },
        ]),
      );
    if (p === '/categories/flat') return route.fulfill(json([{ id: 'c1', name: 'Categoria fictícia', type: 'EXPENSE' }]));
    if (p === '/cards') return route.fulfill(json([]));
    if (p === '/transactions') return route.fulfill(json({ items: rows, nextCursor: null }));
    return route.fulfill(json([]));
  });
  await page.goto(`${BASE}/transacoes`);
  await page.waitForSelector('table tbody tr', { timeout: 20000 });
  return { ctx, page };
}

// Name of the element that currently has focus, plus whether it is inside a form.
const focused = (page) =>
  page.evaluate(() => {
    const el = document.activeElement;
    return {
      tag: el?.tagName,
      name: (el?.getAttribute('aria-label') || el?.textContent || '').trim().slice(0, 40),
      inForm: !!el?.closest('form'),
    };
  });

const browser = await webkit.launch();
const out = [];
const check = (label, ok, detail) => out.push({ label, ok, detail });

// The browser is closed even when a check throws, so a failure does not leave WebKit running.
try {
  // A. Desktop: «Despesa» opens the form and focus goes into it; Cancel returns focus to «Despesa».
  {
    const { ctx, page } = await openPage(browser, 1280);
    const btn = page.getByRole('button', { name: 'Despesa', exact: true });
    await btn.focus();
    await page.keyboard.press('Enter');
    await page.waitForTimeout(400);
    const f = await focused(page);
    // The movement form has no Cancel button (only «Guardar»); focus goes to its title.
    check('A1 Despesa abre o formulário e o foco vai para o título «Nova despesa»', f.name.startsWith('Nova despesa'), f);
    await ctx.close();
  }

  // B. Narrow (375 px): the menu opens from the keyboard, and Escape from a link returns focus to the toggle.
  {
    const { ctx, page } = await openPage(browser, 375);
    const toggle = page.locator('.nav-toggle');
    await toggle.focus();
    await page.keyboard.press('Enter');
    await page.waitForTimeout(300);
    const link = page.locator('#main-nav a').first();
    await link.focus();
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    const h = await focused(page);
    check(
      'B1 Escape no menu devolve o foco ao botão do menu',
      h.tag === 'BUTTON' && h.name.length > 0 && (await page.locator('.nav-toggle').evaluate((el) => el === document.activeElement)),
      h,
    );
    await ctx.close();
  }
} finally {
  await browser.close();
}
let fail = 0;
for (const r of out) {
  console.log(`${r.ok ? 'OK  ' : 'FAIL'} ${r.label}  ${JSON.stringify(r.detail)}`);
  if (!r.ok) fail++;
}
console.log(`\n${out.length - fail}/${out.length} checks passed (WebKit)`);
process.exit(fail ? 1 : 0);
