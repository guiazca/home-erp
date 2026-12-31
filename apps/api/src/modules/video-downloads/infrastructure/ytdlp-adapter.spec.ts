import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DownloadFailure } from '../application/download-port';
import { buildYtDlpArgs, createYtDlpAdapter, measureDir, parseProgressLine, spawnProcess, type RunProcess } from './ytdlp-adapter';

const ENABLED = new Set(['youtube'] as const);
const JOB_ID = '0190b0a0-0000-7000-8000-0000000000f1';
const URL_OK = 'https://www.youtube.com/watch?v=abc123';

describe('buildYtDlpArgs', () => {
  it('passes the URL after "--" and forbids playlists, exec and other side effects', () => {
    const args = buildYtDlpArgs({
      sourceUrl: URL_OK,
      formatId: '137',
      maxBytes: 5_000n,
      outputTemplate: '/out/download.%(ext)s',
      titleFile: '/out/title.txt',
    });

    expect(args).toContain('--no-playlist');
    expect(args).toContain('--no-exec');
    expect(args).toContain('--abort-on-unavailable-fragments');
    expect(args).toContain('--max-filesize');
    expect(args[args.indexOf('--max-filesize') + 1]).toBe('5000');
    expect(args[args.length - 2]).toBe('--');
    expect(args[args.length - 1]).toBe(URL_OK);
  });

  it('rejects format ids that could be read as options or shell syntax', () => {
    for (const formatId of ['-x', '137;rm -rf /', '137 --exec', '', 'a'.repeat(65)]) {
      expect(() =>
        buildYtDlpArgs({ sourceUrl: URL_OK, formatId, maxBytes: 1n, outputTemplate: '/out/d.%(ext)s', titleFile: '/out/title.txt' }),
      ).toThrow(RangeError);
    }
  });
});

describe('formats offered on the screen', () => {
  const argsOf = (formatId: string) =>
    buildYtDlpArgs({ sourceUrl: URL_OK, formatId, maxBytes: 1n, outputTemplate: '/out/d.%(ext)s', titleFile: '/out/title.txt' });

  it('joins the best picture and sound, because sources only offer them together at low resolution', () => {
    const args = argsOf('best');
    expect(args[args.indexOf('-f') + 1]).toBe('bv*+ba/b');
    expect(args[args.indexOf('--merge-output-format') + 1]).toBe('mp4/mkv');
  });

  it('caps the picture at 720p for a smaller file, keeping the same sound rules', () => {
    const args = argsOf('p720');
    expect(args[args.indexOf('-S') + 1]).toBe('res:720,vcodec:h264,acodec:aac');
    expect(args[args.indexOf('-f') + 1]).toBe('bv*+ba/b');
    expect(args[args.indexOf('--merge-output-format') + 1]).toBe('mp4/mkv');
  });

  it('asks for sound only with a selector yt-dlp knows', () => {
    const args = argsOf('audio');
    expect(args[args.indexOf('-f') + 1]).toBe('ba/b');
    expect(args).toContain('--extract-audio');
  });
});

describe('createYtDlpAdapter', () => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'vd-adapter-'));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  function adapter(run: RunProcess, measure = () => Promise.resolve(1234n)) {
    return createYtDlpAdapter({ binary: 'yt-dlp', outputRoot: root, enabledProviders: ENABLED, run, measure });
  }

  it('rejects a URL outside the enabled providers without starting a process', async () => {
    let started = false;
    const run: RunProcess = () => {
      started = true;
      return Promise.resolve({ exitCode: 0, stderr: '' });
    };

    await expect(
      adapter(run).download({
        jobId: JOB_ID,
        sourceUrl: 'https://example.com/video',
        formatId: '137',
        maxBytes: 10n,
        signal: new AbortController().signal,
      }),
    ).rejects.toMatchObject({ reason: 'invalid-source' });
    expect(started).toBe(false);
  });

  it('returns the measured bytes when the process exits cleanly', async () => {
    const run: RunProcess = ({ args }) => {
      expect(args).toContain(URL_OK);
      return Promise.resolve({ exitCode: 0, stderr: '' });
    };

    const result = await adapter(run).download({
      jobId: JOB_ID,
      sourceUrl: URL_OK,
      formatId: '137',
      maxBytes: 10_000n,
      signal: new AbortController().signal,
    });

    expect(result).toEqual({ bytes: 1234n, title: null });
  });

  it('keeps a finished file in done/, outside the temporary area that is swept', async () => {
    const run: RunProcess = async ({ args }) => {
      const template = args[args.indexOf('-o') + 1]!;
      await writeFile(template.replace('%(ext)s', 'mp4'), 'video');
      return { exitCode: 0, stderr: '' };
    };

    await adapter(run).download({
      jobId: JOB_ID,
      sourceUrl: URL_OK,
      formatId: '137',
      maxBytes: 10_000n,
      signal: new AbortController().signal,
    });

    expect(await readdir(join(root, 'done', JOB_ID))).toEqual(['download.mp4']);
    expect(await readdir(join(root, 'tmp'))).toEqual([]);
  });

  it('takes the title from yt-dlp without keeping its file, and replaces what an earlier attempt left', async () => {
    await mkdir(join(root, 'done', JOB_ID), { recursive: true });
    await writeFile(join(root, 'done', JOB_ID, 'old.mp4'), 'old');
    const run: RunProcess = async ({ args }) => {
      await writeFile(args[args.indexOf('--print-to-file') + 2]!, `Um\u0000 título ${'x'.repeat(400)}\nsegunda linha\n`);
      await writeFile(args[args.indexOf('-o') + 1]!.replace('%(ext)s', 'mp4'), 'video');
      return { exitCode: 0, stderr: '' };
    };

    const result = await adapter(run).download({
      jobId: JOB_ID,
      sourceUrl: URL_OK,
      formatId: 'best',
      maxBytes: 10_000n,
      signal: new AbortController().signal,
    });

    expect(result.title).toMatch(/^Um {2}título x+$/);
    expect(result.title).toHaveLength(300);
    expect(await readdir(join(root, 'done', JOB_ID))).toEqual(['download.mp4']);
  });

  it('does not call a download complete when yt-dlp ended well but skipped the file', async () => {
    const attempt = (line: string) =>
      adapter(
        ({ onLine }) => {
          onLine?.(line);
          return Promise.resolve({ exitCode: 0, stderr: '' });
        },
        () => Promise.resolve(0n),
      ).download({ jobId: JOB_ID, sourceUrl: URL_OK, formatId: 'best', maxBytes: 10n, signal: new AbortController().signal });

    await expect(attempt('[download] File is larger than max-filesize (99 bytes > 10 bytes). Aborting.')).rejects.toMatchObject({
      reason: 'storage-full',
    });
    await expect(attempt('')).rejects.toMatchObject({ reason: 'provider-unavailable' });
  });

  it('maps a missing requested format to format-unavailable', async () => {
    const run: RunProcess = () => Promise.resolve({ exitCode: 1, stderr: 'ERROR: Requested format is not available' });

    await expect(
      adapter(run).download({ jobId: JOB_ID, sourceUrl: URL_OK, formatId: '999', maxBytes: 10n, signal: new AbortController().signal }),
    ).rejects.toMatchObject({ reason: 'format-unavailable' });
  });

  it('maps any other non-zero exit to a transient provider-unavailable failure', async () => {
    const run: RunProcess = () => Promise.resolve({ exitCode: 1, stderr: 'ERROR: HTTP Error 503' });

    const error = await adapter(run)
      .download({ jobId: JOB_ID, sourceUrl: URL_OK, formatId: '137', maxBytes: 10n, signal: new AbortController().signal })
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(DownloadFailure);
    expect((error as DownloadFailure).reason).toBe('provider-unavailable');
  });

  it('reports storage-full when the written file exceeds the allowed bytes', async () => {
    const run: RunProcess = () => Promise.resolve({ exitCode: 0, stderr: '' });

    await expect(
      adapter(run, () => Promise.resolve(11n)).download({
        jobId: JOB_ID,
        sourceUrl: URL_OK,
        formatId: '137',
        maxBytes: 10n,
        signal: new AbortController().signal,
      }),
    ).rejects.toMatchObject({ reason: 'storage-full' });
  });

  it('forwards cancellation to the process and reports cancelled', async () => {
    const controller = new AbortController();
    const run: RunProcess = ({ signal }) =>
      new Promise((resolve) => {
        signal.addEventListener('abort', () => resolve({ exitCode: null, stderr: '' }));
        controller.abort();
      });

    await expect(
      adapter(run).download({ jobId: JOB_ID, sourceUrl: URL_OK, formatId: '137', maxBytes: 10n, signal: controller.signal }),
    ).rejects.toMatchObject({ reason: 'cancelled' });
  });

  it('removes its temporary directory after a failure', async () => {
    const run: RunProcess = async ({ args }) => {
      const template = args[args.indexOf('-o') + 1]!;
      await writeFile(template.replace('%(ext)s', 'part'), 'partial');
      return { exitCode: 1, stderr: 'ERROR: HTTP Error 503' };
    };

    await adapter(run)
      .download({ jobId: JOB_ID, sourceUrl: URL_OK, formatId: '137', maxBytes: 10n, signal: new AbortController().signal })
      .catch(() => undefined);

    expect(await readdir(join(root, 'tmp'))).toEqual([]);
  });
});

describe('spawnProcess', () => {
  it('returns the exit code of a child process without a shell', async () => {
    const result = await spawnProcess({
      file: process.execPath,
      args: ['-e', 'process.exit(3)'],
      signal: new AbortController().signal,
    });
    expect(result).toEqual({ exitCode: 3, stderr: '' });
  });

  it('kills the child when the signal aborts', async () => {
    const controller = new AbortController();
    const pending = spawnProcess({
      file: process.execPath,
      args: ['-e', 'setInterval(() => {}, 1000)'],
      signal: controller.signal,
    });
    setTimeout(() => controller.abort(), 50);
    const result = await pending;
    expect(result.exitCode).not.toBe(0);
  });

  it('captures stderr written by the child', async () => {
    const result = await spawnProcess({
      file: process.execPath,
      args: ['-e', 'process.stderr.write("boom"); process.exit(2)'],
      signal: new AbortController().signal,
    });
    expect(result).toEqual({ exitCode: 2, stderr: 'boom' });
  });

  it('rejects when the binary does not exist', async () => {
    await expect(spawnProcess({ file: 'home-erp-no-such-binary', args: [], signal: new AbortController().signal })).rejects.toThrow();
  });
});

describe('measureDir', () => {
  it('sums the sizes of regular files directly inside the directory', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'vd-measure-'));
    try {
      await writeFile(join(dir, 'a.bin'), Buffer.alloc(100));
      await writeFile(join(dir, 'b.bin'), Buffer.alloc(23));
      await mkdir(join(dir, 'nested'));
      await writeFile(join(dir, 'nested', 'c.bin'), Buffer.alloc(1000));

      expect(await measureDir(dir)).toBe(123n);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe('parseProgressLine', () => {
  it('reads downloaded and total bytes from a progress line', () => {
    expect(parseProgressLine('VD 50 100 NA')).toEqual({ downloadedBytes: 50, totalBytes: 100 });
  });

  it('falls back to the estimated total when the exact total is unknown', () => {
    expect(parseProgressLine('VD 50 NA 200.7')).toEqual({ downloadedBytes: 50, totalBytes: 200 });
  });

  it('reports a null total when neither size is known', () => {
    expect(parseProgressLine('VD 50 NA NA')).toEqual({ downloadedBytes: 50, totalBytes: null });
  });

  it('ignores lines that are not progress lines or have no downloaded size', () => {
    expect(parseProgressLine('[download] 10.0% of 1MiB')).toBeNull();
    expect(parseProgressLine('VD NA 100 100')).toBeNull();
    expect(parseProgressLine('VD -5 100 100')).toBeNull();
    expect(parseProgressLine('')).toBeNull();
  });
});

describe('progress reporting in the adapter', () => {
  it('asks yt-dlp for one machine-readable progress line per update', () => {
    const args = buildYtDlpArgs({
      sourceUrl: URL_OK,
      formatId: '137',
      maxBytes: 1n,
      outputTemplate: '/out/d.%(ext)s',
      titleFile: '/out/title.txt',
    });

    expect(args).toContain('--newline');
    const template = args[args.indexOf('--progress-template') + 1];
    expect(template).toMatch(/^download:VD /);
    expect(template).toContain('%(progress.downloaded_bytes)s');
  });

  it('forwards parsed progress lines from the process to the request callback', async () => {
    const seen: Array<[number, number | null]> = [];
    const run: RunProcess = ({ onLine }) => {
      onLine?.('[download] not a progress line');
      onLine?.('VD 25 100 NA');
      onLine?.('VD 100 100 NA');
      return Promise.resolve({ exitCode: 0, stderr: '' });
    };
    const root = await mkdtemp(join(tmpdir(), 'vd-progress-'));
    try {
      await createYtDlpAdapter({
        binary: 'yt-dlp',
        outputRoot: root,
        enabledProviders: ENABLED,
        run,
        measure: () => Promise.resolve(1n),
      }).download({
        jobId: JOB_ID,
        sourceUrl: URL_OK,
        formatId: '137',
        maxBytes: 10n,
        signal: new AbortController().signal,
        reportProgress: (downloaded, total) => seen.push([downloaded, total]),
      });
    } finally {
      await rm(root, { recursive: true, force: true });
    }

    expect(seen).toEqual([
      [25, 100],
      [100, 100],
    ]);
  });
});

describe('spawnProcess line output', () => {
  it('delivers stdout lines as they are printed, without the line terminators', async () => {
    const lines: string[] = [];
    const result = await spawnProcess({
      file: process.execPath,
      args: ['-e', "console.log('VD 1 2 NA'); console.log('second')"],
      signal: new AbortController().signal,
      onLine: (line) => lines.push(line),
    });

    expect(result.exitCode).toBe(0);
    expect(lines).toEqual(['VD 1 2 NA', 'second']);
  });
});

describe('a download that must be stopped', () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'vd-stop-'));
  });
  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  /** Runs until it is told to stop. */
  const endless: RunProcess = ({ signal }) =>
    new Promise((resolve) => signal.addEventListener('abort', () => resolve({ exitCode: null, stderr: '' })));
  const request = () => ({ jobId: JOB_ID, sourceUrl: URL_OK, formatId: 'best', maxBytes: 10n, signal: new AbortController().signal });
  const make = (options: Partial<Parameters<typeof createYtDlpAdapter>[0]>) =>
    createYtDlpAdapter({ binary: 'yt-dlp', outputRoot: root, enabledProviders: ENABLED, run: endless, ...options });

  it('stops after the time limit', async () => {
    await expect(make({ timeoutMs: 20 }).download(request())).rejects.toMatchObject({ reason: 'timeout' });
  });

  it('stops while running when the files pass twice the limit', async () => {
    const adapter = make({ watchMs: 10, measure: () => Promise.resolve(21n) });
    await expect(adapter.download(request())).rejects.toMatchObject({ reason: 'storage-full' });
  });

  it('refuses a live stream', async () => {
    const run: RunProcess = ({ onLine }) => {
      onLine?.('[download] Some title does not pass filter (!is_live), skipping ..');
      return Promise.resolve({ exitCode: 0, stderr: '' });
    };
    await expect(make({ run }).download(request())).rejects.toMatchObject({ reason: 'live-stream' });
  });

  it('logs why the tool failed, without addresses', async () => {
    const seen: string[] = [];
    const run: RunProcess = () => Promise.resolve({ exitCode: 1, stderr: `ERROR: Private video. See ${URL_OK}&token=s` });
    await expect(make({ run, onFailure: (d) => seen.push(d) }).download(request())).rejects.toMatchObject({
      reason: 'source-unavailable',
    });
    expect(seen).toEqual(['ERROR: Private video. See <url>']);
  });

  it('kills what the child started too', async () => {
    const controller = new AbortController();
    const grandchild = "require('child_process').spawn(process.execPath,['-e','setTimeout(()=>{},60000)'],{stdio:'inherit'})";
    const pending = spawnProcess({
      file: process.execPath,
      args: ['-e', `${grandchild}; console.log('ready'); setInterval(()=>{},1000)`],
      signal: controller.signal,
      onLine: () => controller.abort(),
    });
    // The pipe is shared with the grandchild: it closes only when both are gone.
    await expect(pending).resolves.toMatchObject({ exitCode: null });
  }, 4_000);
});
