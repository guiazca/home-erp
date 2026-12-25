import { createServer } from 'node:http';
import { join } from 'node:path';
import { YtDlpDownloader } from './download.ts';
import { createExecRunner, createTempWorkDir } from './exec-runner.ts';
import { createRequestHandler } from './server.ts';

const port = Number(process.env.PORT ?? 8080);
// Fora do contentor só escuta localmente; a imagem define HOST=0.0.0.0 para o port mapping funcionar.
const host = process.env.HOST ?? '127.0.0.1';
const ytDlpPath = process.env.YT_DLP_PATH ?? 'yt-dlp';

// Só o valor exato liga o descarregamento: o ADR-0053 ainda não foi aceite pelo proprietário.
const downloadsEnabled = process.env.INSTAGRAM_DOWNLOADER_ENABLED === 'true';

if (!Number.isInteger(port) || port <= 0 || port > 65535) {
  throw new Error('PORT must be an integer between 1 and 65535');
}

const downloader = new YtDlpDownloader({
  run: createExecRunner(ytDlpPath),
  createWorkDir: createTempWorkDir,
  timeoutMs: 120_000,
});

const handle = createRequestHandler({
  downloader,
  publicDir: join(import.meta.dirname, 'public'),
  downloadsEnabled,
});

const server = createServer((req, res) => {
  handle(req, res).catch(() => {
    if (!res.headersSent) {
      res.writeHead(500, { 'content-type': 'application/json; charset=utf-8' });
    }
    res.end(JSON.stringify({ error: 'internal' }));
  });
});

server.listen(port, host, () => {
  console.log(`instagram-downloader listening on http://${host}:${port} (downloads ${downloadsEnabled ? 'enabled' : 'disabled'})`);
});

// O Docker envia SIGTERM ao parar o contentor; sem isto o processo espera o timeout.
process.on('SIGTERM', () => {
  server.close(() => process.exit(0));
});
