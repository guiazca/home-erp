// Minimal headless Chrome driver over the DevTools protocol. No dependencies:
// it uses a locally installed Chrome/Chromium and a throwaway profile.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CANDIDATES = [
  process.env.CHROME_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function openBrowser({ width = 1280, height = 900, artifacts } = {}) {
  if (process.env.CHROME_PATH && !existsSync(process.env.CHROME_PATH)) {
    throw new Error(`CHROME_PATH aponta para um ficheiro que não existe: ${process.env.CHROME_PATH}`);
  }
  const executable = CANDIDATES.find((p) => p && existsSync(p));
  if (!executable) throw new Error('Chrome não encontrado. Indique CHROME_PATH.');
  const profile = mkdtempSync(join(tmpdir(), 'home-erp-e2e-'));
  const port = 9300 + Math.floor(Math.random() * 600);
  const proc = spawn(
    executable,
    [
      '--headless=new',
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${profile}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-extensions',
      'about:blank',
    ],
    { stdio: 'ignore' },
  );
  let target;
  for (let i = 0; i < 100 && !target; i++) {
    await sleep(200);
    try {
      target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page');
    } catch {
      /* starting */
    }
  }
  if (!target) {
    proc.kill();
    throw new Error('O Chrome não arrancou.');
  }

  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => {
    ws.onopen = r;
  });
  let seq = 0;
  const pending = new Map();
  const problems = [];
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++seq;
      const timer = setTimeout(() => reject(new Error(`DevTools sem resposta: ${method}`)), 20_000);
      pending.set(id, (d) => {
        clearTimeout(timer);
        resolve(d);
      });
      ws.send(JSON.stringify({ id, method, params }));
    });
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id) {
      pending.get(d.id)?.(d);
      pending.delete(d.id);
      return;
    }
    if (d.method === 'Runtime.exceptionThrown') problems.push(`exceção: ${d.params.exceptionDetails.exception?.description}`);
    else if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error')
      problems.push(
        `console.error: ${d.params.args
          .map((a) => a.value ?? a.description)
          .join(' ')
          .slice(0, 300)}`,
      );
    else if (d.method === 'Network.responseReceived' && d.params.response.status >= 400)
      problems.push(`HTTP ${d.params.response.status} ${d.params.response.url}`);
    // A native dialog would block the page for ever: the app must not open one in these flows.
    else if (d.method === 'Page.javascriptDialogOpening') {
      problems.push(`diálogo nativo: ${d.params.message}`);
      void send('Page.handleJavaScriptDialog', { accept: false });
    }
  };
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Network.enable');
  const viewport = (w, h, mobile = false) =>
    send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile });
  const theme = (value) => send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value }] });
  await viewport(width, height);

  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.result.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description);
    return r.result.result.value;
  };
  const waitFor = async (expression, label = expression) => {
    for (let i = 0; i < 75; i++) {
      if (await evaluate(`Boolean(${expression})`)) return;
      await sleep(200);
    }
    throw new Error(`tempo esgotado: ${label}\n${(await evaluate('document.body.innerText')).slice(0, 1200)}`);
  };

  // Helpers that live in the page. Elements are found by their accessible name.
  const HELPERS = `
    const nameOf = (el) => (el.getAttribute('aria-label') || [...(el.labels ?? [])].map((l) => l.textContent).join(' ') || el.textContent || '').trim();
    const field = (label) => [...document.querySelectorAll('input,select,textarea')].find((el) => nameOf(el).startsWith(label));
    const button = (text, root) => [...(root ?? document).querySelectorAll('button,a')].find((el) => nameOf(el).startsWith(text));
    const setValue = (el, value) => { const proto = el.tagName === 'SELECT' ? HTMLSelectElement : el.tagName === 'TEXTAREA' ? HTMLTextAreaElement : HTMLInputElement;
      Object.getOwnPropertyDescriptor(proto.prototype, 'value').set.call(el, value);
      el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); };`;
  const run = (js) => evaluate(`(() => { ${HELPERS} ${js} })()`);
  const q = JSON.stringify;
  const waitField = (label) => waitFor(`(() => { ${HELPERS} return field(${q(label)}) })()`, `campo «${label}»`);

  const KEYS = { Tab: 9, Enter: 13, Escape: 27 };
  return {
    problems,
    evaluate,
    waitFor,
    viewport,
    theme,
    sleep,
    goto: async (url) => {
      const navigation = await send('Page.navigate', { url });
      // A failed navigation keeps the previous page: the checks after it would read stale content.
      if (navigation?.errorText) throw new Error(`navegação falhou para ${url}: ${navigation.errorText}`);
      await sleep(600);
      await waitFor(`document.readyState === 'complete'`);
    },
    text: () => evaluate('document.body.innerText'),
    has: (t) => waitFor(`document.body.innerText.toLowerCase().includes(${q(t.toLowerCase())})`, `texto «${t}»`),
    fill: async (label, value) => {
      await waitField(label);
      await run(`setValue(field(${q(label)}), ${q(value)})`);
    },
    select: async (label, optionText) => {
      await waitFor(
        `(() => { ${HELPERS} return [...(field(${q(label)})?.options ?? [])].some((o) => o.text.includes(${q(optionText)})) })()`,
        `opção «${optionText}» em «${label}»`,
      );
      await run(`const s = field(${q(label)}); setValue(s, [...s.options].find((o) => o.text.includes(${q(optionText)})).value)`);
    },
    valueOf: async (label) => {
      await waitField(label);
      return run(`return field(${q(label)}).value`);
    },
    optionsOf: async (label) => {
      await waitField(label);
      return run(`return [...field(${q(label)}).options].map((o) => o.text)`);
    },
    click: async (text, { inDialog = false } = {}) => {
      const root = inDialog ? `document.querySelector('dialog[open]')` : 'document';
      await waitFor(`(() => { ${HELPERS} const r = ${root}; return r && button(${q(text)}, r) })()`, `botão «${text}»`);
      await run(`button(${q(text)}, ${root}).click()`);
      await sleep(350);
    },
    check: async (label) => {
      await waitField(label);
      await run(`field(${q(label)}).click()`);
      await sleep(200);
    },
    submit: async (label) => {
      await waitField(label);
      const valid = await run(
        `const f = field(${q(label)}).closest('form'); const ok = f.reportValidity(); if (ok) f.requestSubmit(); return ok`,
      );
      if (!valid) throw new Error(`formulário inválido junto de «${label}»`);
      await sleep(700);
    },
    press: async (key) => {
      const code = KEYS[key];
      await send('Input.dispatchKeyEvent', {
        type: 'keyDown',
        key,
        code: key,
        windowsVirtualKeyCode: code,
        ...(key === 'Enter' ? { text: '\r' } : {}),
      });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code: key, windowsVirtualKeyCode: code });
      await sleep(80);
    },
    shot: async (name) => {
      if (!artifacts) return;
      mkdirSync(artifacts, { recursive: true });
      const m = await send('Page.getLayoutMetrics');
      const h = Math.min(Math.ceil(m.result.cssContentSize.height), 2400);
      const r = await send('Page.captureScreenshot', {
        format: 'png',
        captureBeyondViewport: true,
        clip: { x: 0, y: 0, width: m.result.cssVisualViewport.clientWidth, height: h, scale: 1 },
      });
      writeFileSync(join(artifacts, name), Buffer.from(r.result.data, 'base64'));
    },
    close: async () => {
      ws.close();
      proc.kill();
      await sleep(400);
      rmSync(profile, { recursive: true, force: true });
    },
  };
}
