import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, access } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer, type Server } from "node:http";
import { createRequestHandler } from "./server.ts";
import type { MediaDownloader, DownloadResult } from "./download.ts";

async function start(downloader: MediaDownloader): Promise<{ server: Server; base: string }> {
  const handler = createRequestHandler({ downloader, publicDir: join(import.meta.dirname, "public") });
  const server = createServer(handler);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("no address");
  return { server, base: `http://127.0.0.1:${address.port}` };
}

async function stop(server: Server) {
  await new Promise<void>((resolve) => server.close(() => resolve()));
}

function fakeDownloader(result: DownloadResult): MediaDownloader & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    async download(url: string) {
      calls.push(url);
      return result;
    },
  };
}

test("GET / devolve a página com cabeçalhos de segurança", async () => {
  const { server, base } = await start(fakeDownloader({ ok: false, error: "unavailable" }));
  try {
    const response = await fetch(`${base}/`);
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type") ?? "", /text\/html/);
    assert.equal(response.headers.get("x-content-type-options"), "nosniff");
    assert.match(response.headers.get("content-security-policy") ?? "", /default-src 'self'/);
    assert.match(await response.text(), /<title>/);
  } finally {
    await stop(server);
  }
});

test("POST /api/resolve valida o link e devolve o tipo e o URL canónico", async () => {
  const { server, base } = await start(fakeDownloader({ ok: false, error: "unavailable" }));
  try {
    const response = await fetch(`${base}/api/resolve`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ url: "https://www.instagram.com/reel/XyZ9/?x=1" }),
    });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      kind: "reel",
      canonicalUrl: "https://www.instagram.com/reel/XyZ9/",
    });
  } finally {
    await stop(server);
  }
});

test("POST /api/resolve recusa links inválidos com 400 e sem detalhes internos", async () => {
  const { server, base } = await start(fakeDownloader({ ok: false, error: "unavailable" }));
  try {
    const response = await fetch(`${base}/api/resolve`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ url: "http://169.254.169.254/" }),
    });
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { error: "unsupported-scheme" });
  } finally {
    await stop(server);
  }
});

test("POST /api/download envia o ficheiro e apaga a pasta temporária depois", async () => {
  const workDir = await mkdtemp(join(tmpdir(), "ihd-test-"));
  const file = join(workDir, "Video [XyZ9].mp4");
  await writeFile(file, "fake-video-bytes");

  const downloader = fakeDownloader({ ok: true, files: [file] });
  const { server, base } = await start(downloader);
  try {
    const response = await fetch(`${base}/api/download`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ url: "https://www.instagram.com/p/AbCdE/" }),
    });
    assert.equal(response.status, 200);
    assert.equal(await response.text(), "fake-video-bytes");
    assert.match(response.headers.get("content-disposition") ?? "", /^attachment; filename=/);
    assert.deepEqual(downloader.calls, ["https://www.instagram.com/p/AbCdE/"]);
  } finally {
    await stop(server);
  }

  // Cleanup runs after the response closes, so wait for it instead of assuming an order.
  for (let attempt = 0; attempt < 50; attempt++) {
    try {
      await access(workDir);
      await new Promise((resolve) => setTimeout(resolve, 50));
    } catch {
      return;
    }
  }
  assert.fail("temporary work directory was not removed");
});

test("POST /api/download traduz erros do adaptador em códigos HTTP sem detalhes", async () => {
  const { server, base } = await start(fakeDownloader({ ok: false, error: "extractor-failed" }));
  try {
    const response = await fetch(`${base}/api/download`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ url: "https://www.instagram.com/p/AbCdE/" }),
    });
    assert.equal(response.status, 502);
    assert.deepEqual(await response.json(), { error: "extractor-failed" });
  } finally {
    await stop(server);
  }
});

test("rotas desconhecidas e métodos errados não correm nada", async () => {
  const downloader = fakeDownloader({ ok: true, files: [] });
  const { server, base } = await start(downloader);
  try {
    assert.equal((await fetch(`${base}/nao-existe`)).status, 404);
    assert.equal((await fetch(`${base}/api/download`)).status, 405);
    assert.equal(downloader.calls.length, 0);
  } finally {
    await stop(server);
  }
});
