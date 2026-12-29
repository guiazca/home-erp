import { describe, expect, it } from 'vitest';
import { readDownloadWorkerConfig } from './worker-config';

const ON = {
  VIDEO_DOWNLOADS_WORKER: 'on',
  VIDEO_DOWNLOADS_YTDLP: '/opt/homebrew/bin/yt-dlp',
  VIDEO_DOWNLOADS_DIR: '/var/lib/home-erp/video-downloads',
};

describe('readDownloadWorkerConfig', () => {
  it('stays off unless the worker is explicitly switched on', () => {
    expect(readDownloadWorkerConfig({})).toBeNull();
    expect(readDownloadWorkerConfig({ ...ON, VIDEO_DOWNLOADS_WORKER: 'true' })).toBeNull();
    expect(readDownloadWorkerConfig({ ...ON, VIDEO_DOWNLOADS_WORKER: 'off' })).toBeNull();
  });

  it('reads the binary, the output root and the defaults', () => {
    expect(readDownloadWorkerConfig(ON)).toEqual({
      binary: '/opt/homebrew/bin/yt-dlp',
      outputRoot: '/var/lib/home-erp/video-downloads',
      concurrency: 2,
      maxBytesPerJob: 2n * 1024n * 1024n * 1024n,
      intervalMs: 5_000,
    });
  });

  it('fails fast when the binary or the output root is missing', () => {
    expect(() => readDownloadWorkerConfig({ ...ON, VIDEO_DOWNLOADS_YTDLP: '  ' })).toThrow('VIDEO_DOWNLOADS_CONFIG_INVALID');
    expect(() => readDownloadWorkerConfig({ ...ON, VIDEO_DOWNLOADS_DIR: undefined })).toThrow('VIDEO_DOWNLOADS_CONFIG_INVALID');
  });

  it('requires an absolute output root, never a relative one', () => {
    expect(() => readDownloadWorkerConfig({ ...ON, VIDEO_DOWNLOADS_DIR: 'data/video' })).toThrow('VIDEO_DOWNLOADS_CONFIG_INVALID');
  });

  it('accepts a concurrency between 1 and 4 and refuses anything else', () => {
    expect(readDownloadWorkerConfig({ ...ON, VIDEO_DOWNLOADS_CONCURRENCY: '4' })?.concurrency).toBe(4);
    expect(() => readDownloadWorkerConfig({ ...ON, VIDEO_DOWNLOADS_CONCURRENCY: '0' })).toThrow('VIDEO_DOWNLOADS_CONFIG_INVALID');
    expect(() => readDownloadWorkerConfig({ ...ON, VIDEO_DOWNLOADS_CONCURRENCY: '5' })).toThrow('VIDEO_DOWNLOADS_CONFIG_INVALID');
    expect(() => readDownloadWorkerConfig({ ...ON, VIDEO_DOWNLOADS_CONCURRENCY: 'many' })).toThrow('VIDEO_DOWNLOADS_CONFIG_INVALID');
  });
});

describe('readDownloadWorkerConfig storage budget', () => {
  it('leaves the household storage budget unset by default', () => {
    expect(readDownloadWorkerConfig(ON)?.storageBudgetBytes).toBeUndefined();
  });

  it('reads an optional positive storage budget in bytes', () => {
    expect(readDownloadWorkerConfig({ ...ON, VIDEO_DOWNLOADS_STORAGE_BUDGET_BYTES: '10737418240' })?.storageBudgetBytes).toBe(
      10_737_418_240n,
    );
  });

  it('refuses a budget that is not a positive whole number of bytes', () => {
    for (const raw of ['0', '-1', '1.5', 'ten', '1e9']) {
      expect(() => readDownloadWorkerConfig({ ...ON, VIDEO_DOWNLOADS_STORAGE_BUDGET_BYTES: raw })).toThrow(
        'VIDEO_DOWNLOADS_CONFIG_INVALID',
      );
    }
  });
});
