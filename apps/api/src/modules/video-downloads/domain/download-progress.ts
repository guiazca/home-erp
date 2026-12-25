/**
 * Percent of a download completed, as a whole number from 0 to 100.
 * Returns null when the total size is unknown, so the UI shows no bar instead of a guess.
 */
export function progressPercent(downloadedBytes: number, totalBytes: number | null): number | null {
  if (totalBytes === null || totalBytes <= 0) return null;
  const ratio = Math.floor((downloadedBytes * 100) / totalBytes);
  return Math.min(100, Math.max(0, ratio));
}
