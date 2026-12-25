import { describe, expect, it } from 'vitest';
import { progressPercent } from './download-progress';

describe('download progress', () => {
  it('reports the whole number of percent downloaded', () => {
    expect(progressPercent(50, 200)).toBe(25);
    expect(progressPercent(1, 3)).toBe(33);
  });

  it('reports completion as 100', () => {
    expect(progressPercent(200, 200)).toBe(100);
  });

  it('clamps overshoot to 100 and undershoot to 0', () => {
    expect(progressPercent(300, 200)).toBe(100);
    expect(progressPercent(-5, 200)).toBe(0);
  });

  it('returns null when the total size is unknown or not positive', () => {
    expect(progressPercent(10, null)).toBeNull();
    expect(progressPercent(10, 0)).toBeNull();
  });
});
