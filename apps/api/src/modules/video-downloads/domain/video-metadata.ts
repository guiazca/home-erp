const TITLE_MAX = 300;

/** What the screen shows about a video before anything is downloaded. */
export interface VideoPreview {
  title: string;
  durationSeconds: number | null;
  /** Only https addresses are kept; anything else is dropped. */
  thumbnailUrl: string | null;
  /** Distinct video heights offered by the source, highest first. */
  heights: number[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toHttpsUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? url.toString() : null;
  } catch {
    return null;
  }
}

function toDuration(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null;
  return Math.floor(value);
}

function toHeights(formats: unknown[]): number[] {
  const heights = new Set<number>();
  for (const format of formats) {
    if (!isRecord(format)) continue;
    const { height } = format;
    if (typeof height === 'number' && Number.isInteger(height) && height > 0) heights.add(height);
  }
  return [...heights].sort((a, b) => b - a);
}

/**
 * Turns the JSON that yt-dlp prints with `--dump-single-json` into the preview the screen needs.
 * Pure: it never fetches anything and it does not trust the source's values. Throws when the
 * input is not an object with a formats list, because that means the source answered with something else.
 */
export function parseVideoMetadata(raw: unknown): VideoPreview {
  if (!isRecord(raw) || !Array.isArray(raw.formats)) {
    throw new TypeError('video metadata must be an object with a formats list');
  }
  const title = typeof raw.title === 'string' ? raw.title.trim().slice(0, TITLE_MAX) : '';
  return {
    title,
    durationSeconds: toDuration(raw.duration),
    thumbnailUrl: toHttpsUrl(raw.thumbnail),
    heights: toHeights(raw.formats),
  };
}
