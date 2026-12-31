import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readdir, readFile, rename, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { DownloadFailure, type DownloadPort, type FailureReason } from '../application/download-port';
import { type SourceProvider, validateSourceUrl } from '../domain/source-url';

// A leading "-" would be read by yt-dlp as an option, so the first character cannot be one.
const FORMAT_ID = /^[A-Za-z0-9_][A-Za-z0-9_-]{0,63}$/;
const STDERR_LIMIT = 16_384;
/** Prefix that marks a progress line, so ordinary yt-dlp output is never mistaken for one. */
const PROGRESS_TEMPLATE = 'download:VD %(progress.downloaded_bytes)s %(progress.total_bytes)s %(progress.total_bytes_estimate)s';
const PROGRESS_LINE = /^VD (\S+) (\S+) (\S+)$/;
const NUMBER = /^\d+(\.\d+)?$/;

function toWholeNumber(text: string): number | null {
  if (!NUMBER.test(text)) return null;
  const value = Math.floor(Number(text));
  return Number.isSafeInteger(value) ? value : null;
}

/**
 * Reads one line written by yt-dlp with PROGRESS_TEMPLATE. yt-dlp prints "NA" for unknown
 * fields: the exact total is preferred, then the estimate, and null when neither is known.
 */
export function parseProgressLine(line: string): { downloadedBytes: number; totalBytes: number | null } | null {
  const match = PROGRESS_LINE.exec(line.trim());
  if (!match) return null;
  const [, downloaded = '', exactTotal = '', estimatedTotal = ''] = match;
  const downloadedBytes = toWholeNumber(downloaded);
  if (downloadedBytes === null) return null;
  return { downloadedBytes, totalBytes: toWholeNumber(exactTotal) ?? toWholeNumber(estimatedTotal) };
}

/**
 * What each choice on the screen asks of yt-dlp. Best quality needs the picture and the sound
 * joined, because sources only offer them together at low resolution. H.264 with AAC in MP4 plays
 * on every phone and television; sources publish it up to 1080p.
 */
const FORMAT_ARGS: Readonly<Record<string, readonly string[]>> = {
  best: ['-f', 'bv*+ba/b', '-S', 'res:1080,vcodec:h264,acodec:aac', '--merge-output-format', 'mp4/mkv'],
  p720: ['-f', 'bv*+ba/b', '-S', 'res:720,vcodec:h264,acodec:aac', '--merge-output-format', 'mp4/mkv'],
  audio: ['-f', 'ba/b', '-S', 'acodec:aac', '--extract-audio', '--audio-format', 'm4a'],
};

const TITLE_MAX = 300;

export interface ProcessInput {
  file: string;
  args: string[];
  signal: AbortSignal;
  /** Called once per complete output line (stdout or stderr), without the terminator. */
  onLine?: (line: string) => void;
}

export interface ProcessResult {
  /** Null when the process ended by signal, including cancellation. */
  exitCode: number | null;
  stderr: string;
}

export type RunProcess = (input: ProcessInput) => Promise<ProcessResult>;

export interface BuildArgsInput {
  sourceUrl: string;
  formatId: string;
  maxBytes: bigint;
  outputTemplate: string;
  /** File yt-dlp writes the title of the video to. */
  titleFile: string;
}

/**
 * Arguments for yt-dlp. Never built through a shell: each value is one argv entry.
 * The URL comes after "--" so it can never be read as an option.
 */
export function buildYtDlpArgs(input: BuildArgsInput): string[] {
  if (!FORMAT_ID.test(input.formatId)) {
    throw new RangeError('formatId must be 1-64 characters of letters, digits, "_" or "-"');
  }
  return [
    '--ignore-config',
    // The container is read-only, and Node (already there) solves the scripts some sources require.
    '--no-cache-dir',
    '--js-runtimes',
    'node',
    '--no-playlist',
    '--no-exec',
    '--no-warnings',
    '--newline',
    '--progress-template',
    PROGRESS_TEMPLATE,
    '--print-to-file',
    'before_dl:%(title)s',
    input.titleFile,
    ...(FORMAT_ARGS[input.formatId] ?? ['-f', input.formatId]),
    // Without this a missing piece is skipped and an incomplete video counts as finished.
    '--abort-on-unavailable-fragments',
    // A live stream has no size and no end.
    '--match-filter',
    '!is_live',
    '--socket-timeout',
    '30',
    '--max-filesize',
    input.maxBytes.toString(),
    '-o',
    input.outputTemplate,
    '--',
    input.sourceUrl,
  ];
}

/**
 * Runs a child process with an argument array and no shell. The child leads its own process group,
 * so that when `signal` aborts, what it started (ffmpeg, node) is killed with it.
 */
export function spawnProcess({ file, args, signal, onLine }: ProcessInput): Promise<ProcessResult> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return resolve({ exitCode: null, stderr: '' });
    const child = spawn(file, args, {
      shell: false,
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { PATH: process.env.PATH ?? '' },
    });
    const kill = (): void => {
      if (child.pid === undefined) return;
      try {
        process.kill(-child.pid, 'SIGKILL');
      } catch {
        child.kill('SIGKILL');
      }
    };
    signal.addEventListener('abort', kill, { once: true });
    let stderr = '';
    // The last lines say why it failed, so the end is what is kept.
    child.stderr.on('data', (chunk: Buffer) => {
      stderr = (stderr + chunk.toString('utf8')).slice(-STDERR_LIMIT);
    });
    if (onLine) {
      child.stdout.on('data', splitLines(onLine));
      child.stderr.on('data', splitLines(onLine));
    } else {
      child.stdout.resume();
    }
    child.on('error', (error) => {
      signal.removeEventListener('abort', kill);
      reject(error);
    });
    child.on('close', (exitCode) => {
      signal.removeEventListener('abort', kill);
      resolve({ exitCode, stderr });
    });
  });
}

/** Calls `onLine` for each complete line of a stream; a partial line waits for its end. */
function splitLines(onLine: (line: string) => void): (chunk: Buffer) => void {
  let pending = '';
  return (chunk) => {
    pending += chunk.toString('utf8');
    let end = pending.search(/\r?\n/);
    while (end !== -1) {
      onLine(pending.slice(0, end));
      pending = pending.slice(pending[end] === '\r' ? end + 2 : end + 1);
      end = pending.search(/\r?\n/);
    }
  };
}

const TOO_LARGE = /larger than max-filesize/i;
const LIVE = /does not pass filter \(!is_live\)/i;

/** What yt-dlp wrote on failure, as a reason the screen can explain. */
const FAILURES: readonly [RegExp, FailureReason][] = [
  [/requested format is not available/i, 'format-unavailable'],
  [
    /private video|video unavailable|has been removed|sign in|log ?in required|members[- ]only|not available in your country/i,
    'source-unavailable',
  ],
  [/timed out|connection (reset|refused)|temporary failure in name resolution|getaddrinfo|network is unreachable/i, 'network'],
];

const reasonOf = (stderr: string): FailureReason => FAILURES.find(([pattern]) => pattern.test(stderr))?.[1] ?? 'provider-unavailable';

/** Addresses carry the video and sometimes tokens: they never reach the log. */
export const redactStderr = (stderr: string): string => stderr.replace(/[a-z][a-z0-9+.-]*:\/\/\S+/gi, '<url>').slice(-1_000);

/** A download that takes longer than this is stopped. */
const DEFAULT_TIMEOUT_MS = 2 * 3_600_000;
const DEFAULT_WATCH_MS = 2_000;

/** Reads and removes the title file, so that only the media stays in the directory. */
async function readTitle(path: string): Promise<string | null> {
  const text = await readFile(path, 'utf8').catch(() => '');
  await rm(path, { force: true });
  // Untrusted text: no control characters (PostgreSQL refuses NUL), one line, cut by character.
  // eslint-disable-next-line no-control-regex
  const title = (text.split('\n')[0] ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  return title === '' ? null : [...title].slice(0, TITLE_MAX).join('');
}

/** Sums the sizes of the regular files directly inside `dir`. */
export async function measureDir(dir: string): Promise<bigint> {
  let total = 0n;
  for (const name of await readdir(dir)) {
    // A part file can be renamed between the listing and the look at it.
    const info = await stat(join(dir, name)).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    if (info?.isFile()) total += BigInt(info.size);
  }
  return total;
}

/** Under the output root: attempts in progress. Only this directory is ever swept. */
export const TEMP_SUBDIR = 'tmp';
/** Under the output root: finished downloads, one directory per job, named after it. Never removed automatically. */
export const DONE_SUBDIR = 'done';

export interface YtDlpAdapterOptions {
  /** Executable name or path, set by configuration. Never taken from a request. */
  binary: string;
  /** Directory under which each job gets its own directory, in `tmp/` and then in `done/`. */
  outputRoot: string;
  enabledProviders: ReadonlySet<SourceProvider>;
  run?: RunProcess;
  measure?: (dir: string) => Promise<bigint>;
  timeoutMs?: number;
  /** How often the size of a running download is checked. */
  watchMs?: number;
  /** Receives why yt-dlp failed, with addresses removed. */
  onFailure?: (detail: string) => void;
}

/**
 * DownloadPort backed by yt-dlp. The URL is validated again here, so the adapter
 * stays safe even if a caller skips validation. A failed job removes its directory.
 */
export function createYtDlpAdapter(options: YtDlpAdapterOptions): DownloadPort {
  const run = options.run ?? spawnProcess;
  const measure = options.measure ?? measureDir;

  return {
    async download({ jobId, sourceUrl, formatId, maxBytes, signal, reportProgress }) {
      const check = validateSourceUrl(sourceUrl, options.enabledProviders);
      if (!check.ok) throw new DownloadFailure('invalid-source');
      if (signal.aborted) throw new DownloadFailure('cancelled');

      await mkdir(join(options.outputRoot, TEMP_SUBDIR), { recursive: true });
      const dir = await mkdtemp(join(options.outputRoot, TEMP_SUBDIR, 'ytdlp-'));
      const titleFile = join(dir, 'title.txt');
      try {
        const args = buildYtDlpArgs({
          sourceUrl: check.url,
          formatId,
          maxBytes,
          outputTemplate: join(dir, 'download.%(ext)s'),
          titleFile,
        });
        let tooLarge = false;
        let live = false;
        const onLine = (line: string): void => {
          if (TOO_LARGE.test(line)) tooLarge = true;
          if (LIVE.test(line)) live = true;
          const progress = reportProgress && parseProgressLine(line);
          if (progress) reportProgress(progress.downloadedBytes, progress.totalBytes);
        };

        // One signal for the three ways an attempt is stopped: the caller, the clock and the size.
        const stop = new AbortController();
        let stopped: FailureReason | null = null;
        const abort = (reason: FailureReason): void => {
          stopped ??= reason;
          stop.abort();
        };
        const onAbort = (): void => abort('cancelled');
        signal.addEventListener('abort', onAbort, { once: true });
        const clock = setTimeout(() => abort('timeout'), options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
        // Picture and sound sit side by side while they are joined, so twice the limit is allowed.
        const watch = setInterval(() => {
          void measure(dir)
            .then((bytes) => {
              if (bytes > maxBytes * 2n) abort('storage-full');
            })
            .catch(() => undefined);
        }, options.watchMs ?? DEFAULT_WATCH_MS);
        let result: ProcessResult;
        try {
          result = await run({ file: options.binary, args, signal: stop.signal, onLine });
        } finally {
          clearTimeout(clock);
          clearInterval(watch);
          signal.removeEventListener('abort', onAbort);
        }
        if (signal.aborted) throw new DownloadFailure('cancelled');
        if (stopped) throw new DownloadFailure(stopped);
        if (result.exitCode !== 0) {
          options.onFailure?.(redactStderr(result.stderr));
          throw new DownloadFailure(reasonOf(result.stderr));
        }
        if (live) throw new DownloadFailure('live-stream');
        const title = await readTitle(titleFile);
        const bytes = await measure(dir);
        // yt-dlp skips a file over the limit and still ends with success.
        if (tooLarge || bytes > maxBytes) throw new DownloadFailure('storage-full');
        if (bytes === 0n) throw new DownloadFailure('provider-unavailable');
        const done = join(options.outputRoot, DONE_SUBDIR, jobId);
        await mkdir(join(options.outputRoot, DONE_SUBDIR), { recursive: true });
        // Left by an attempt that stopped before its job was marked completed.
        await rm(done, { recursive: true, force: true });
        await rename(dir, done);
        return { bytes, title };
      } catch (error) {
        await rm(dir, { recursive: true, force: true });
        throw error;
      }
    },
  };
}
