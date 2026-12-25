import { createReadStream } from 'node:fs';
import { readFile, rm, stat } from 'node:fs/promises';
import { basename, dirname, extname, join } from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { DownloadError, MediaDownloader } from './download.ts';
import { parseInstagramUrl } from './url.ts';

export interface HandlerOptions {
  downloader: MediaDownloader;
  publicDir: string;
  /**
   * Off unless the operator turns it on. ADR-0053 is not accepted yet: until the owner
   * decides, nothing is resolved or downloaded by default.
   */
  downloadsEnabled: boolean;
}

const MAX_BODY_BYTES = 4096;

const STATUS_FOR_DOWNLOAD_ERROR: Record<DownloadError, number> = {
  'invalid-url': 400,
  timeout: 504,
  'extractor-failed': 502,
  unavailable: 503,
};

const STATIC_FILES: Record<string, { file: string; type: string }> = {
  '/': { file: 'index.html', type: 'text/html; charset=utf-8' },
  '/app.css': { file: 'app.css', type: 'text/css; charset=utf-8' },
  '/app.js': { file: 'app.js', type: 'text/javascript; charset=utf-8' },
};

const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
  'content-security-policy': "default-src 'self'; img-src 'self' data:; object-src 'none'; frame-ancestors 'none'",
};

function sendJson(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { ...SECURITY_HEADERS, 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}

class BodyError extends Error {}

async function readJsonUrl(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY_BYTES) throw new BodyError('too-large');
    chunks.push(chunk as Buffer);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new BodyError('invalid-json');
  }
  const url = (parsed as { url?: unknown })?.url;
  if (typeof url !== 'string') throw new BodyError('missing-url');
  return url;
}

function safeFilename(name: string): string {
  return name.replace(/[^A-Za-z0-9._ \-\[\]()]/g, '_').slice(0, 150) || 'download';
}

function contentTypeFor(file: string): string {
  return extname(file).toLowerCase() === '.mp4' ? 'video/mp4' : 'application/octet-stream';
}

export function createRequestHandler(options: HandlerOptions) {
  const { downloader, publicDir, downloadsEnabled } = options;

  return async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const path = new URL(req.url ?? '/', 'http://localhost').pathname;
    const method = req.method ?? 'GET';

    try {
      if (method === 'GET' && STATIC_FILES[path]) {
        const body = await readFile(join(publicDir, STATIC_FILES[path].file));
        res.writeHead(200, { ...SECURITY_HEADERS, 'content-type': STATIC_FILES[path].type });
        res.end(body);
        return;
      }

      if (method === 'GET' && path === '/api/status') {
        sendJson(res, 200, { downloadsEnabled });
        return;
      }

      if (path === '/api/resolve' || path === '/api/download') {
        if (method !== 'POST') {
          res.writeHead(405, { ...SECURITY_HEADERS, allow: 'POST' });
          res.end();
          return;
        }
      } else {
        res.writeHead(404, SECURITY_HEADERS);
        res.end();
        return;
      }

      if (!downloadsEnabled) {
        sendJson(res, 503, { error: 'disabled' });
        return;
      }

      let rawUrl: string;
      try {
        rawUrl = await readJsonUrl(req);
      } catch (error) {
        sendJson(res, 400, { error: error instanceof BodyError ? error.message : 'invalid-body' });
        return;
      }

      const parsed = parseInstagramUrl(rawUrl);
      if (!parsed.ok) {
        sendJson(res, 400, { error: parsed.error });
        return;
      }

      if (path === '/api/resolve') {
        sendJson(res, 200, { kind: parsed.kind, canonicalUrl: parsed.canonicalUrl });
        return;
      }

      const result = await downloader.download(parsed.canonicalUrl);
      if (!result.ok) {
        sendJson(res, STATUS_FOR_DOWNLOAD_ERROR[result.error], { error: result.error });
        return;
      }

      const file = result.files[0];
      const workDir = dirname(file);
      const cleanup = () => rm(workDir, { recursive: true, force: true }).catch(() => undefined);

      let size: number;
      try {
        size = (await stat(file)).size;
      } catch {
        await cleanup();
        sendJson(res, 502, { error: 'extractor-failed' });
        return;
      }

      res.writeHead(200, {
        ...SECURITY_HEADERS,
        'content-type': contentTypeFor(file),
        'content-length': String(size),
        'content-disposition': `attachment; filename="${safeFilename(basename(file))}"`,
        'cache-control': 'no-store',
      });
      const stream = createReadStream(file);
      stream.pipe(res);
      res.on('close', () => void cleanup());
    } catch {
      if (!res.headersSent) sendJson(res, 500, { error: 'internal' });
      else res.destroy();
    }
  };
}
