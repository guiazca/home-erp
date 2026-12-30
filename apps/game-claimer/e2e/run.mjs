// Runs the built extension in a real browser against a made-up store and a made-up Home ERP, both on
// this machine. The store's names resolve here, so nothing reaches Epic. Needs Playwright and openssl.
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer as createHttp } from 'node:http';
import { createServer as createHttps } from 'node:https';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const dir = mkdtempSync(join(tmpdir(), 'game-claimer-'));
const listen = (server) => new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));

const store = { mode: 'free', orders: [], solved: false, pageLoads: 0 };
const day = 24 * 3_600_000;
const iso = (offset) => new Date(Date.now() + offset).toISOString();
const feed = () => ({
  data: {
    Catalog: {
      searchStore: {
        elements: [
          {
            id: `demo-${store.mode}`,
            title: `Jogo ${store.mode}`,
            productSlug: `demo-${store.mode}`,
            price: { totalPrice: { discountPrice: 0, originalPrice: 1999 } },
            promotions: { promotionalOffers: [{ promotionalOffers: [{ startDate: iso(-day), endDate: iso(3 * day) }] }] },
          },
        ],
      },
    },
  },
});

const product = () => `<!doctype html><title>Demo</title>
<egs-navigation isloggedin="${store.mode !== 'signedOut'}"></egs-navigation>
<button data-testid="purchase-cta-button">${store.mode === 'owned' ? 'In Library' : 'Get'}</button>
<p>Explore the city: it's all yours.</p>
<script>document.querySelector('button').onclick = (e) => {
  if (e.target.textContent !== 'Get' || document.querySelector('iframe')) return;
  const frame = document.createElement('iframe'); frame.src = '/purchase?offers=demo'; frame.style = 'width:800px;height:500px';
  document.body.append(frame);
};</script>`;
const checkout = () => {
  const isPaid = store.mode === 'paid';
  return `<!doctype html><body><div><span>Total</span><span>${isPaid ? '€19.99' : '€0.00'}</span></div>
<iframe id="captcha" src="https://newassets.hcaptcha.com/x" style="display:none;width:300px;height:300px"></iframe>
<button id="order">${isPaid ? 'Pay Now' : 'Add to library'}</button>
<script>document.querySelector('#order').onclick = async () => {
  for (;;) {
    const { status } = await (await fetch('/order', { method: 'POST' })).json();
    document.querySelector('#captcha').style.display = status === 'captcha' ? 'block' : 'none';
    if (status === 'repriced') { document.querySelector('#order').textContent = 'Pay Now'; return; }
    if (status === 'ordered') { document.body.textContent = 'Thanks for your order!'; return; }
    await new Promise((r) => setTimeout(r, 300));
  }
};</script>`;
};

execFileSync(
  'openssl',
  [
    'req',
    '-x509',
    '-newkey',
    'rsa:2048',
    '-nodes',
    '-days',
    '1',
    '-subj',
    '/CN=localhost',
    '-keyout',
    join(dir, 'k'),
    '-out',
    join(dir, 'c'),
  ],
  { stdio: 'ignore' },
);
const storePort = await listen(
  createHttps({ key: readFileSync(join(dir, 'k')), cert: readFileSync(join(dir, 'c')) }, (req, res) => {
    const path = new URL(req.url, 'https://x').pathname;
    const json = (body) => {
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify(body));
    };
    if (path === '/freeGamesPromotions') return json(feed());
    if (path === '/order') {
      store.orders.push(store.mode);
      if (store.mode === 'captcha' && !store.solved) return json({ status: 'captcha' });
      return json({ status: store.mode === 'repriced' ? 'repriced' : 'ordered' });
    }
    res.setHeader('content-type', 'text/html; charset=utf-8');
    if (path === '/purchase') return res.end(checkout());
    if (path.startsWith('/en-US/p/')) {
      store.pageLoads += 1;
      return res.end(product());
    }
    res.end('');
  }),
);

const erp = { marked: [], origins: [] };
const erpPort = await listen(
  createHttp((req, res) => {
    if (req.method === 'PUT') {
      erp.origins.push(req.headers.origin);
      if (!req.headers.cookie?.includes('home_erp_session=demo')) {
        res.statusCode = 401;
        return res.end();
      }
      erp.marked.push(decodeURIComponent(req.url.split('/').at(-2)));
      res.statusCode = 204;
      return res.end();
    }
    res.setHeader('set-cookie', 'home_erp_session=demo; HttpOnly; SameSite=Lax; Path=/');
    res.setHeader('content-type', 'text/html');
    res.end('<title>Home ERP</title>');
  }),
);
const erpOrigin = process.env.ERP_ORIGIN ?? `http://127.0.0.1:${erpPort}`;

// The browser's own question for the address of the Home ERP cannot be answered by a script.
const extension = join(dir, 'extension');
cpSync(fileURLToPath(new URL('../dist', import.meta.url)), extension, { recursive: true });
const manifest = JSON.parse(readFileSync(join(extension, 'manifest.json'), 'utf8'));
manifest.host_permissions.push('http://127.0.0.1/*');
writeFileSync(join(extension, 'manifest.json'), JSON.stringify(manifest));

const context = await chromium.launchPersistentContext(join(dir, 'profile'), {
  channel: 'chromium',
  viewport: { width: 360, height: 620 },
  deviceScaleFactor: 2,
  args: [
    `--disable-extensions-except=${extension}`,
    `--load-extension=${extension}`,
    '--ignore-certificate-errors',
    '--no-proxy-server',
    `--host-resolver-rules=MAP *.epicgames.com 127.0.0.1:${storePort}, MAP *.hcaptcha.com 127.0.0.1:${storePort}`,
  ],
});
const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
const popup = await context.newPage();
await popup.goto(`chrome-extension://${worker.url().split('/')[2]}/popup.html`);
const state = () => popup.evaluate(() => chrome.storage.local.get());
const until = async (what, test, ms = 15_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 200))) if (await test()) return;
  throw new Error(`timed out: ${what}\n${JSON.stringify(await state(), null, 1)}`);
};
const run = async (mode) => {
  Object.assign(store, { mode, orders: [], solved: false, pageLoads: 0 });
  await popup.evaluate(() => chrome.storage.local.set({ games: [], active: null, manual: null, enabled: false }));
  await popup.getByRole('button', { name: 'Verificar agora' }).click();
};
const outcome = async () => (await state()).games?.[0]?.outcome ?? null;
const ends = async (mode, expected, orders, ms) => {
  await until(`${mode} -> ${expected}`, async () => (await outcome()) === expected && !(await state()).active, ms);
  if (store.orders.length !== orders) throw new Error(`${mode}: ${store.orders.length} orders, expected ${orders}`);
  if (context.pages().some((page) => page.url().includes('epicgames'))) throw new Error(`${mode}: the store tab stayed open`);
  console.log(`ok ${mode}: ${expected}, ${orders} order(s)`);
};

try {
  if (process.env.ERP_COOKIE) await context.addCookies([{ name: 'home_erp_session', value: process.env.ERP_COOKIE, url: erpOrigin }]);
  await popup.getByLabel('Endereço do Home ERP').fill(erpOrigin);
  await popup.getByRole('button', { name: 'Ligar' }).click();

  await run('free');
  await ends('free', 'claimed', 1);
  await until('marked in the Home ERP', async () => (await state()).games[0].inErp);
  if (!process.env.ERP_ORIGIN && (erp.marked.join() !== 'epic:demo-free' || erp.origins[0] !== erpOrigin))
    throw new Error(`Home ERP got ${JSON.stringify(erp)}`);
  if (context.pages().some((page) => page.url().startsWith(erpOrigin))) throw new Error('the Home ERP tab stayed open');
  console.log('ok marked in the Home ERP with the session of the browser');
  if (process.env.SHOT) await popup.screenshot({ path: process.env.SHOT });

  await run('owned');
  await ends('owned', 'owned', 0);
  await run('signedOut');
  await ends('signedOut', 'signed-out', 0);
  await run('repriced');
  await ends('repriced', 'not-free', 1);

  // Not the neighbour the browser would choose by itself.
  const personPage = await context.newPage();
  await context.newPage();
  await personPage.bringToFront();
  const personTab = await worker.evaluate(async () => (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0].id);
  await run('captcha');
  await until('captcha tab in front', async () => {
    const page = context.pages().find((candidate) => candidate.url().includes('epicgames'));
    return page && (await page.title()).startsWith('⚠') && (await page.evaluate(() => document.visibilityState)) === 'visible';
  });
  if ((await outcome()) !== null) throw new Error('captcha: ended before the person');
  store.solved = true;
  await until('captcha -> claimed', async () => (await outcome()) === 'claimed' && !(await state()).active);
  await until('back in the tab of the person', () => worker.evaluate((id) => chrome.tabs.get(id).then((tab) => tab.active), personTab));
  console.log('ok captcha: waits for the person, then finishes');

  // Last, because it waits the whole time the store has to show a free order.
  await run('paid');
  await ends('paid', 'not-free', 0, 110_000);
} finally {
  await context.close();
}
process.exit(0);
