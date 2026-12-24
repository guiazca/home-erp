/** Chooses the best available format for a request. Pure: never mutates its input. */

export type MediaFormat = {
  id: string;
  kind: 'video' | 'audio';
  /** Null for audio-only formats. */
  height: number | null;
  bitrateKbps: number;
  sizeBytes: number | null;
};

export type FormatRequest = { kind: 'video'; maxHeight?: number; maxSizeBytes?: number } | { kind: 'audio'; maxSizeBytes?: number };

export function selectFormat(formats: readonly MediaFormat[], request: FormatRequest): MediaFormat | null {
  const candidates = formats.filter((f) => {
    if (f.kind !== request.kind) return false;
    if (request.kind === 'video' && request.maxHeight !== undefined) {
      if (f.height === null || f.height > request.maxHeight) return false;
    }
    if (request.maxSizeBytes !== undefined && f.sizeBytes !== null && f.sizeBytes > request.maxSizeBytes) {
      return false;
    }
    return true;
  });
  if (candidates.length === 0) return null;

  const score = (f: MediaFormat) => (request.kind === 'video' ? (f.height ?? 0) * 1_000_000 + f.bitrateKbps : f.bitrateKbps);
  return candidates.reduce((best, f) => (score(f) > score(best) ? f : best));
}
