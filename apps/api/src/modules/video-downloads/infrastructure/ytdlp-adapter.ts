import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readdir, rename, rm, stat } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { DownloadFailure, type DownloadPort } from '../application/job-runner';
import { type SourceProvider, validateSourceUrl } from '../domain/source-url';

// A leading "-" would be read by yt-dlp as an option, so the first character cannot be one.
const FORMAT_ID = /^[A-Za-z0-9_][A-Za-z0-9_-]{0,63}$/;
const STDERR_LIMIT = 16_384;

export interface ProcessInput {
  file: string;
  args: string[];
  signal: AbortSignal;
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
    '--no-playlist',
    '--no-exec',
    '--no-warnings',
    '-f',
    input.formatId,
    '--max-filesize',
    input.maxBytes.toString(),
    '-o',
    input.outputTemplate,
    '--',
    input.sourceUrl,
  ];
}

/** Runs a child process with an argument array and no shell. Kills it when `signal` aborts. */
export function spawnProcess({ file, args, signal }: ProcessInput): Promise<ProcessResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, {
      shell: false,
      stdio: ['ignore', 'ignore', 'pipe'],
      env: { PATH: process.env.PATH ?? '' },
      signal,
    });
    let stderr = '';
    child.stderr.on('data', (chunk: Buffer) => {
      if (stderr.length < STDERR_LIMIT) stderr += chunk.toString('utf8');
    });
    child.on('error', (error) => {
      if (signal.aborted) resolve({ exitCode: null, stderr });
      else reject(error);
    });
    child.on('close', (exitCode) => resolve({ exitCode, stderr }));
  });
}

/** Sums the sizes of the regular files directly inside `dir`. */
export async function measureDir(dir: string): Promise<bigint> {
  let total = 0n;
  for (const name of await readdir(dir)) {
    const info = await stat(join(dir, name));
    if (info.isFile()) total += BigInt(info.size);
  }
  return total;
}

/** Under the output root: attempts in progress. Only this directory is ever swept. */
export const TEMP_SUBDIR = 'tmp';
/** Under the output root: finished downloads, one directory per attempt. Never removed automatically. */
export const DONE_SUBDIR = 'done';

export interface YtDlpAdapterOptions {
  /** Executable name or path, set by configuration. Never taken from a request. */
  binary: string;
  /** Directory under which each job gets its own directory, in `tmp/` and then in `done/`. */
  outputRoot: string;
  enabledProviders: ReadonlySet<SourceProvider>;
  run?: RunProcess;
  measure?: (dir: string) => Promise<bigint>;
}

/**
 * DownloadPort backed by yt-dlp. The URL is validated again here, so the adapter
 * stays safe even if a caller skips validation. A failed job removes its directory.
 */
export function createYtDlpAdapter(options: YtDlpAdapterOptions): DownloadPort {
  const run = options.run ?? spawnProcess;
  const measure = options.measure ?? measureDir;

  return {
    async download({ sourceUrl, formatId, maxBytes, signal }) {
      const check = validateSourceUrl(sourceUrl, options.enabledProviders);
      if (!check.ok) throw new DownloadFailure('invalid-source');
      if (signal.aborted) throw new DownloadFailure('cancelled');

      await mkdir(join(options.outputRoot, TEMP_SUBDIR), { recursive: true });
      const dir = await mkdtemp(join(options.outputRoot, TEMP_SUBDIR, 'ytdlp-'));
      try {
        const args = buildYtDlpArgs({
          sourceUrl: check.url,
          formatId,
          maxBytes,
          outputTemplate: join(dir, 'download.%(ext)s'),
        });
        const { exitCode, stderr } = await run({ file: options.binary, args, signal });
        if (signal.aborted) throw new DownloadFailure('cancelled');
        if (exitCode !== 0) {
          throw new DownloadFailure(/requested format is not available/i.test(stderr) ? 'format-unavailable' : 'provider-unavailable');
        }
        const bytes = await measure(dir);
        if (bytes > maxBytes) throw new DownloadFailure('storage-full');
        await mkdir(join(options.outputRoot, DONE_SUBDIR), { recursive: true });
        await rename(dir, join(options.outputRoot, DONE_SUBDIR, basename(dir)));
        return { bytes };
      } catch (error) {
        await rm(dir, { recursive: true, force: true });
        throw error;
      }
    },
  };
}
