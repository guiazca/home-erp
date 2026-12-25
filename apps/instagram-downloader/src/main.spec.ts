import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import type { Server } from 'node:http';
import { configFromEnv, startServer } from './main.ts';

const publicDir = join(import.meta.dirname, 'public');

test('usa PORT 8080, host 0.0.0.0 e yt-dlp do PATH por defeito', () => {
  assert.deepEqual(configFromEnv({}), { port: 8080, host: '0.0.0.0', ytDlpPath: 'yt-dlp' });
});

test('aceita PORT, HOST e YT_DLP_PATH do ambiente', () => {
  assert.deepEqual(configFromEnv({ PORT: '9000', HOST: '127.0.0.1', YT_DLP_PATH: '/opt/yt-dlp/bin/yt-dlp' }), {
    port: 9000,
    host: '127.0.0.1',
    ytDlpPath: '/opt/yt-dlp/bin/yt-dlp',
  });
});

test('recusa PORT que não seja um número de porta válido', () => {
  for (const port of ['abc', '0', '70000', '80.5', '']) {
    assert.throws(() => configFromEnv({ PORT: port }), /PORT/, `PORT=${port}`);
  }
});

test('arranca o servidor e responde em GET / com a página', async () => {
  const server: Server = await startServer({ port: 0, host: '127.0.0.1', ytDlpPath: 'yt-dlp', publicDir });
  try {
    const address = server.address();
    if (address === null || typeof address === 'string') throw new Error('sem porta');
    const response = await fetch(`http://127.0.0.1:${address.port}/`);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type') ?? '', /text\/html/);
    assert.match(await response.text(), /<title>Instagram Video Downloader<\/title>/);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
