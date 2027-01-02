import { describe, expect, it } from 'vitest';
import { videoFailedDrafts, videoLabel } from './video-alert-drafts';

const NOW = new Date('2027-01-10T08:00:00Z');
const DAY = 86_400_000;

describe('videoFailedDrafts', () => {
  it('reports downloads that failed in the last 7 days, named by title or host, without the address', () => {
    const drafts = videoFailedDrafts(
      [
        { id: 'j1', title: 'Concerto', sourceUrl: 'https://video.example/watch?secret=1', updatedAt: new Date(NOW.getTime() - DAY) },
        { id: 'j2', title: null, sourceUrl: 'https://video.example/x', updatedAt: new Date(NOW.getTime() - 8 * DAY) },
      ],
      NOW,
    );
    expect(drafts).toHaveLength(1);
    expect(drafts[0]).toMatchObject({ key: 'video:j1:failed', kind: 'VIDEO_FAILED', params: { name: 'Concerto' }, link: '/videos' });
    expect(JSON.stringify(drafts)).not.toContain('secret');
  });

  it('uses the host when there is no title, and nothing when the address is unreadable', () => {
    expect(videoLabel({ title: null, sourceUrl: 'https://video.example/x' })).toBe('video.example');
    expect(videoLabel({ title: null, sourceUrl: 'https://www.video.example/watch?v=abc' })).toBe('video.example');
    expect(videoLabel({ title: null, sourceUrl: 'não é um endereço' })).toBe('');
  });
});
