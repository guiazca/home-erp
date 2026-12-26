import { test } from 'node:test';
import assert from 'node:assert/strict';
import { YtDlpDownloader, type CommandRunner } from './download.ts';

const CANONICAL = 'https://www.instagram.com/reel/XyZ9/';

function fakeRunner(result: { code: number; stdout: string } | Error, calls: { args: string[]; timeoutMs: number }[]): CommandRunner {
  return async (args, timeoutMs) => {
    calls.push({ args, timeoutMs });
    if (result instanceof Error) throw result;
    return result;
  };
}

const workDir = async () => '/tmp/ihd-test-work';

test('usa argumentos em array, sem shell, e termina as opções antes do URL', async () => {
  const calls: { args: string[]; timeoutMs: number }[] = [];
  const downloader = new YtDlpDownloader({
    run: fakeRunner({ code: 0, stdout: '/tmp/ihd-test-work/XyZ9.mp4\n' }, calls),
    createWorkDir: workDir,
    timeoutMs: 60_000,
  });

  const result = await downloader.download(CANONICAL);

  assert.equal(calls.length, 1);
  const args = calls[0].args;
  assert.equal(args[args.length - 2], '--');
  assert.equal(args[args.length - 1], CANONICAL);
  assert.ok(args.includes('--no-playlist'));
  assert.ok(args.includes('--no-exec'));
  assert.ok(args.includes('--max-filesize'));
  assert.equal(calls[0].timeoutMs, 60_000);
  assert.deepEqual(result, { ok: true, files: ['/tmp/ihd-test-work/XyZ9.mp4'] });
});

test('recusa URLs que não sejam canónicos do Instagram, sem executar nada', async () => {
  const calls: { args: string[]; timeoutMs: number }[] = [];
  const downloader = new YtDlpDownloader({
    run: fakeRunner({ code: 0, stdout: '' }, calls),
    createWorkDir: workDir,
    timeoutMs: 60_000,
  });

  for (const url of [
    'http://169.254.169.254/latest/meta-data/',
    'https://www.instagram.com/reel/XyZ9/?x=--exec',
    '--exec=rm',
    'https://evil.example/reel/XyZ9/',
  ]) {
    assert.deepEqual(await downloader.download(url), { ok: false, error: 'invalid-url' }, url);
  }
  assert.equal(calls.length, 0);
});

test('devolve erro legível quando o processo sai com código diferente de zero', async () => {
  const calls: { args: string[]; timeoutMs: number }[] = [];
  const downloader = new YtDlpDownloader({
    run: fakeRunner({ code: 1, stdout: '' }, calls),
    createWorkDir: workDir,
    timeoutMs: 60_000,
  });

  assert.deepEqual(await downloader.download(CANONICAL), {
    ok: false,
    error: 'extractor-failed',
  });
});

test('devolve timeout quando o processo excede o limite', async () => {
  const downloader = new YtDlpDownloader({
    run: async () => {
      throw Object.assign(new Error('timed out'), { code: 'ETIMEDOUT' });
    },
    createWorkDir: workDir,
    timeoutMs: 1_000,
  });

  assert.deepEqual(await downloader.download(CANONICAL), { ok: false, error: 'timeout' });
});

test('não expõe detalhes internos do erro ao chamador', async () => {
  const downloader = new YtDlpDownloader({
    run: async () => {
      throw new Error('spawn /secret/path/yt-dlp ENOENT with token=abc');
    },
    createWorkDir: workDir,
    timeoutMs: 1_000,
  });

  const result = await downloader.download(CANONICAL);
  assert.deepEqual(result, { ok: false, error: 'unavailable' });
  const serialized = JSON.stringify(result);
  assert.ok(!serialized.includes('/secret/path'), 'o caminho do binário não pode sair');
  assert.ok(!serialized.includes('abc'), 'o valor do segredo não pode sair');
});

test('descarta caminhos devolvidos pelo yt-dlp que estejam fora da pasta de trabalho', async () => {
  const calls: { args: string[]; timeoutMs: number }[] = [];
  const downloader = new YtDlpDownloader({
    run: fakeRunner({ code: 0, stdout: '/etc/passwd\n/tmp/ihd-test-work-other/x.mp4\n' }, calls),
    createWorkDir: workDir,
    timeoutMs: 60_000,
  });

  assert.deepEqual(await downloader.download(CANONICAL), { ok: false, error: 'extractor-failed' });
});

test('não aceita um caminho que só contém a pasta de trabalho sem a barra de separação', async () => {
  const calls: { args: string[]; timeoutMs: number }[] = [];
  const downloader = new YtDlpDownloader({
    run: fakeRunner({ code: 0, stdout: '/tmp/ihd-test-work-evil/XyZ9.mp4\n' }, calls),
    createWorkDir: workDir,
    timeoutMs: 60_000,
  });

  assert.deepEqual(await downloader.download(CANONICAL), { ok: false, error: 'extractor-failed' });
});

test('devolve extractor-failed quando o yt-dlp sai com código 0 mas não indica nenhum ficheiro', async () => {
  const calls: { args: string[]; timeoutMs: number }[] = [];
  const downloader = new YtDlpDownloader({
    run: fakeRunner({ code: 0, stdout: '\n   \n' }, calls),
    createWorkDir: workDir,
    timeoutMs: 60_000,
  });

  assert.deepEqual(await downloader.download(CANONICAL), { ok: false, error: 'extractor-failed' });
});

test('devolve unavailable, sem executar o yt-dlp, quando a pasta de trabalho não pode ser criada', async () => {
  const calls: { args: string[]; timeoutMs: number }[] = [];
  const downloader = new YtDlpDownloader({
    run: fakeRunner({ code: 0, stdout: '/tmp/ihd-test-work/XyZ9.mp4\n' }, calls),
    createWorkDir: async () => {
      throw new Error('EACCES');
    },
    timeoutMs: 60_000,
  });

  assert.deepEqual(await downloader.download(CANONICAL), { ok: false, error: 'unavailable' });
  assert.equal(calls.length, 0);
});
