/**
 * SEC-001 (QA-001): one anonymous request whose compressed body is followed by
 * more bytes terminated the whole API process (GHSA-27r3-jxmh-p828,
 * body-parser below 2.4.0). Restarting it also emptied the in-memory limit of
 * failed logins. Body parsing runs before authentication and routing.
 *
 * Only the gzip cases reproduced the crash on body-parser 2.3.0. The deflate and
 * br cases passed before the fix too: they guard the same path, they do not
 * prove it.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { connect } from 'node:net';
import { join } from 'node:path';
import * as zlib from 'node:zlib';
import { brotliCompressSync, deflateSync, gzipSync } from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';

const SERVER = join(__dirname, '../../../test/fixtures/body-parser-server.cjs');
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

let child: ChildProcess | undefined;
afterEach(() => {
  child?.kill('SIGKILL');
});

async function startServer(): Promise<{ port: number; stderr: () => string }> {
  child = spawn(process.execPath, [SERVER], { stdio: ['ignore', 'ignore', 'pipe', 'ipc'] });
  let stderr = '';
  child.stderr?.on('data', (chunk: Buffer) => (stderr += chunk.toString()));
  const port = await new Promise<number>((resolve, reject) => {
    child?.once('message', (message) => resolve((message as { port: number }).port));
    child?.once('exit', (code) => reject(new Error(`server exited early (${code}): ${stderr}`)));
  });
  return { port, stderr: () => stderr };
}

/** A complete compressed frame, then bytes that arrive after the decoder ended. */
async function sendFrameWithTrailingBytes(port: number, encoding: string, contentType: string, frame: Buffer) {
  const parts = [Buffer.concat([frame, Buffer.alloc(4)]), Buffer.alloc(32 * 1024, 0x41), Buffer.alloc(128 * 1024, 0x42)];
  const length = parts.reduce((total, part) => total + part.length, 0);
  await new Promise<void>((resolve) => {
    const socket = connect(port, '127.0.0.1');
    socket.on('data', () => undefined);
    socket.on('error', () => undefined);
    socket.on('connect', () => {
      void (async () => {
        socket.write(
          `POST /any HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: ${contentType}\r\n` +
            `Content-Encoding: ${encoding}\r\nContent-Length: ${length}\r\n\r\n`,
        );
        for (const part of parts) {
          if (socket.destroyed) break;
          socket.write(part);
          await sleep(1);
        }
        await sleep(300);
        socket.destroy();
        resolve();
      })();
    });
  });
}

const CODECS: Array<[string, (input: string) => Buffer]> = [
  ['gzip', gzipSync],
  ['deflate', deflateSync],
  ['br', brotliCompressSync],
];
// body-parser 2.4.0 started to accept zstd where Node provides it, so the fixed
// release opens one more decompression path: it gets the same attack.
const zstd = (zlib as unknown as { zstdCompressSync?: (input: string) => Buffer }).zstdCompressSync;
if (zstd) CODECS.push(['zstd', zstd]);
const BODIES: Array<[string, string]> = [
  ['application/json', '{}'],
  ['application/x-www-form-urlencoded', 'a=1'],
];

describe('compressed request bodies followed by trailing bytes', () => {
  for (const [encoding, compress] of CODECS) {
    for (const [contentType, body] of BODIES) {
      it(`keeps the process alive: ${encoding}, ${contentType}`, async () => {
        const server = await startServer();
        await sendFrameWithTrailingBytes(server.port, encoding, contentType, compress(body));
        await sleep(300);
        expect(child?.exitCode, server.stderr().slice(0, 600)).toBeNull();
        const response = await fetch(`http://127.0.0.1:${server.port}/still-there`);
        expect(response.status).toBe(404);
      });
    }
  }

  // Staying alive is not enough: a parser that rejected everything would also
  // survive. Legitimate bodies must still be read.
  it.each([
    ['plain JSON', 'application/json', undefined, '{"a":"1"}'],
    ['plain form', 'application/x-www-form-urlencoded', undefined, 'a=1'],
    ['gzip JSON', 'application/json', 'gzip', '{"a":"1"}'],
    ['gzip form', 'application/x-www-form-urlencoded', 'gzip', 'a=1'],
    ['deflate JSON', 'application/json', 'deflate', '{"a":"1"}'],
    ['br JSON', 'application/json', 'br', '{"a":"1"}'],
  ] as const)('still parses a legitimate body: %s', async (_name, contentType, encoding, body) => {
    const server = await startServer();
    const compress = CODECS.find(([name]) => name === encoding)?.[1];
    const response = await fetch(`http://127.0.0.1:${server.port}/echo`, {
      method: 'POST',
      headers: { 'content-type': contentType, ...(encoding ? { 'content-encoding': encoding } : {}) },
      body: new Uint8Array(compress ? compress(body) : Buffer.from(body)),
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ a: '1' });
  });

  it('still refuses a body above the limit, compressed or not', async () => {
    const server = await startServer();
    const huge = JSON.stringify({ a: 'x'.repeat(1024 * 1024 + 10) });
    for (const encoding of [undefined, 'gzip']) {
      const response = await fetch(`http://127.0.0.1:${server.port}/echo`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(encoding ? { 'content-encoding': encoding } : {}) },
        body: new Uint8Array(encoding ? gzipSync(huge) : Buffer.from(huge)),
      });
      expect(response.status, String(encoding)).toBe(413);
    }
  });

  it('resolves a body-parser release that contains the fix', () => {
    const lockfile = readFileSync(join(__dirname, '../../../../../pnpm-lock.yaml'), 'utf8');
    const versions = [...lockfile.matchAll(/^ {2}body-parser@(\d+)\.(\d+)\.(\d+):/gm)].map((m) => m.slice(1, 4).map(Number));
    expect(versions.length).toBeGreaterThan(0);
    for (const [major, minor, patch] of versions as Array<[number, number, number]>) {
      const fixed = major > 2 || (major === 2 && minor >= 4) || (major === 1 && (minor > 20 || (minor === 20 && patch >= 9)));
      expect(fixed, `body-parser@${major}.${minor}.${patch}`).toBe(true);
    }
  });
});
