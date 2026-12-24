import { parseInstagramUrl } from './url.ts';

/**
 * Download adapter. The rest of the application depends only on `MediaDownloader`,
 * so the yt-dlp implementation below can be replaced without touching the flow above it.
 */

export type DownloadError = 'invalid-url' | 'timeout' | 'extractor-failed' | 'unavailable';

export type DownloadResult = { ok: true; files: string[] } | { ok: false; error: DownloadError };

export interface MediaDownloader {
  download(canonicalUrl: string): Promise<DownloadResult>;
}

/**
 * Runs the external tool with an argument array (never through a shell).
 * Resolves with the exit code and stdout. Rejects with `code: "ETIMEDOUT"` on timeout.
 */
export type CommandRunner = (args: string[], timeoutMs: number) => Promise<{ code: number; stdout: string }>;

export interface YtDlpOptions {
  run: CommandRunner;
  createWorkDir: () => Promise<string>;
  timeoutMs: number;
  maxFilesize?: string;
}

export class YtDlpDownloader implements MediaDownloader {
  private readonly run: CommandRunner;
  private readonly createWorkDir: () => Promise<string>;
  private readonly timeoutMs: number;
  private readonly maxFilesize: string;

  constructor(options: YtDlpOptions) {
    this.run = options.run;
    this.createWorkDir = options.createWorkDir;
    this.timeoutMs = options.timeoutMs;
    this.maxFilesize = options.maxFilesize ?? '500M';
  }

  async download(canonicalUrl: string): Promise<DownloadResult> {
    // Defence in depth: only URLs rebuilt by the validator may reach the tool,
    // and the canonical form must be reproduced exactly.
    const parsed = parseInstagramUrl(canonicalUrl);
    if (!parsed.ok || parsed.canonicalUrl !== canonicalUrl) {
      return { ok: false, error: 'invalid-url' };
    }

    let workDir: string;
    try {
      workDir = await this.createWorkDir();
    } catch {
      return { ok: false, error: 'unavailable' };
    }

    const args = [
      '--no-playlist',
      '--no-exec',
      '--no-config-locations',
      '--max-filesize',
      this.maxFilesize,
      '--paths',
      workDir,
      '--print',
      'after_move:filepath',
      '--',
      canonicalUrl,
    ];

    let outcome: { code: number; stdout: string };
    try {
      outcome = await this.run(args, this.timeoutMs);
    } catch (error) {
      const code = (error as { code?: unknown }).code;
      return { ok: false, error: code === 'ETIMEDOUT' ? 'timeout' : 'unavailable' };
    }

    if (outcome.code !== 0) return { ok: false, error: 'extractor-failed' };

    // Only accept paths inside the work directory the adapter created.
    const files = outcome.stdout
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.length > 0 && line.startsWith(`${workDir}/`));

    if (files.length === 0) return { ok: false, error: 'extractor-failed' };
    return { ok: true, files };
  }
}
