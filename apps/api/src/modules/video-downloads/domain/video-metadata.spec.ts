import { describe, expect, it } from 'vitest';
import { parseVideoMetadata } from './video-metadata';

describe('video metadata preview', () => {
  it('reads title, duration, thumbnail and the available heights from yt-dlp JSON', () => {
    const preview = parseVideoMetadata({
      title: '  Aula de piano  ',
      duration: 754.6,
      thumbnail: 'https://i.example.test/thumb.jpg',
      formats: [
        { format_id: '18', height: 360, vcodec: 'avc1', acodec: 'mp4a' },
        { format_id: '137', height: 1080, vcodec: 'avc1', acodec: 'none' },
        { format_id: '22', height: 720, vcodec: 'avc1', acodec: 'mp4a' },
        { format_id: '140', height: null, vcodec: 'none', acodec: 'mp4a' },
        { format_id: '137b', height: 1080, vcodec: 'vp9', acodec: 'none' },
      ],
    });

    expect(preview).toEqual({
      title: 'Aula de piano',
      durationSeconds: 754,
      thumbnailUrl: 'https://i.example.test/thumb.jpg',
      heights: [1080, 720, 360],
    });
  });

  it('truncates very long titles', () => {
    const preview = parseVideoMetadata({ title: 'a'.repeat(400), formats: [] });
    expect(preview.title).toHaveLength(300);
  });

  it('uses an empty title and no duration or thumbnail when the source omits them', () => {
    expect(parseVideoMetadata({ formats: [] })).toEqual({
      title: '',
      durationSeconds: null,
      thumbnailUrl: null,
      heights: [],
    });
  });

  it('drops thumbnails that are not https, so the page never loads a plain-text or local address', () => {
    for (const thumbnail of ['http://i.example.test/a.jpg', 'file:///etc/passwd', 'javascript:alert(1)', 'not a url']) {
      expect(parseVideoMetadata({ thumbnail, formats: [] }).thumbnailUrl).toBeNull();
    }
  });

  it('ignores durations that are negative, infinite or not numbers', () => {
    expect(parseVideoMetadata({ duration: -1, formats: [] }).durationSeconds).toBeNull();
    expect(parseVideoMetadata({ duration: Number.POSITIVE_INFINITY, formats: [] }).durationSeconds).toBeNull();
    expect(parseVideoMetadata({ duration: '120', formats: [] }).durationSeconds).toBeNull();
  });

  it('skips format entries that are not objects or have a non-integer height', () => {
    const preview = parseVideoMetadata({ formats: [null, 'x', 5, { height: 2.5 }, { height: 480 }] });
    expect(preview.heights).toEqual([480]);
  });

  it('rejects input that is not an object with a formats array', () => {
    expect(() => parseVideoMetadata(null)).toThrow();
    expect(() => parseVideoMetadata('{}')).toThrow();
    expect(() => parseVideoMetadata({ title: 'x' })).toThrow();
  });
});
