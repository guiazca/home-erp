import { describe, expect, it } from 'vitest';
import { ENABLED_PROVIDERS } from './video-downloads.module';

describe('video downloads configuration', () => {
  it('enables exactly the approved sources', () => {
    expect([...ENABLED_PROVIDERS].sort()).toEqual(['instagram', 'youtube']);
  });
});
