import { describe, expect, it } from 'vitest';
import { selectFormat, type MediaFormat } from './format-selection';

const formats: MediaFormat[] = [
  { id: 'v360', kind: 'video', height: 360, bitrateKbps: 700, sizeBytes: 10_000_000 },
  { id: 'v720', kind: 'video', height: 720, bitrateKbps: 2500, sizeBytes: 40_000_000 },
  { id: 'v1080', kind: 'video', height: 1080, bitrateKbps: 5000, sizeBytes: 90_000_000 },
  { id: 'a128', kind: 'audio', height: null, bitrateKbps: 128, sizeBytes: 4_000_000 },
  { id: 'a256', kind: 'audio', height: null, bitrateKbps: 256, sizeBytes: 8_000_000 },
];

describe('selectFormat', () => {
  it('picks the highest video resolution within the maximum height', () => {
    expect(selectFormat(formats, { kind: 'video', maxHeight: 1080 })?.id).toBe('v1080');
    expect(selectFormat(formats, { kind: 'video', maxHeight: 800 })?.id).toBe('v720');
  });

  it('picks the highest audio bitrate for audio-only downloads', () => {
    expect(selectFormat(formats, { kind: 'audio' })?.id).toBe('a256');
  });

  it('returns null when no format satisfies the request', () => {
    expect(selectFormat(formats, { kind: 'video', maxHeight: 240 })).toBeNull();
  });

  it('does not mutate the input list', () => {
    const copy = formats.map((f) => f.id);
    selectFormat(formats, { kind: 'video' });
    expect(formats.map((f) => f.id)).toEqual(copy);
  });

  it('respects a maximum size in bytes when given', () => {
    expect(selectFormat(formats, { kind: 'video', maxSizeBytes: 50_000_000 })?.id).toBe('v720');
  });
});

describe('selectFormat ordering (L04-06)', () => {
  it('prefers a higher resolution even when a lower one has a much higher bitrate', () => {
    const pair: MediaFormat[] = [
      { id: 'low-high-bitrate', kind: 'video', height: 1080, bitrateKbps: 2_000_000, sizeBytes: null },
      { id: 'high-res', kind: 'video', height: 1081, bitrateKbps: 100, sizeBytes: null },
    ];
    expect(selectFormat(pair, { kind: 'video' })?.id).toBe('high-res');
  });
});
