import { describe, expect, it } from 'vitest';
import { selectTempFilesToRemove, type TempEntry } from './temp-cleanup';

const ROOT = '/data/video-downloads/tmp';
const HOUR = 60 * 60 * 1000;
const NOW = Date.parse('2026-12-24T12:00:00Z');

function entry(path: string, ageHours: number): TempEntry {
  return { path, modifiedAt: NOW - ageHours * HOUR };
}

describe('selectTempFilesToRemove', () => {
  it('selects old files inside the temporary root', () => {
    const result = selectTempFilesToRemove({
      tempRoot: ROOT,
      entries: [entry(`${ROOT}/job-1.part`, 30), entry(`${ROOT}/job-2.part`, 1)],
      now: NOW,
      maxAgeMs: 24 * HOUR,
      activePaths: [],
    });
    expect(result).toEqual([`${ROOT}/job-1.part`]);
  });

  it('never selects a path outside the temporary root, even when it looks like one', () => {
    const result = selectTempFilesToRemove({
      tempRoot: ROOT,
      entries: [
        entry('/data/video-downloads/tmp-other/x.part', 100),
        entry(`${ROOT}/../../etc/passwd`, 100),
        entry('/etc/passwd', 100),
        entry(`${ROOT}-evil/a`, 100),
      ],
      now: NOW,
      maxAgeMs: 24 * HOUR,
      activePaths: [],
    });
    expect(result).toEqual([]);
  });

  it('never removes the temporary root itself', () => {
    const result = selectTempFilesToRemove({
      tempRoot: ROOT,
      entries: [entry(ROOT, 100), entry(`${ROOT}/`, 100)],
      now: NOW,
      maxAgeMs: 24 * HOUR,
      activePaths: [],
    });
    expect(result).toEqual([]);
  });

  it('keeps files that belong to an active job, however old', () => {
    const result = selectTempFilesToRemove({
      tempRoot: ROOT,
      entries: [entry(`${ROOT}/job-1.part`, 100)],
      now: NOW,
      maxAgeMs: 24 * HOUR,
      activePaths: [`${ROOT}/job-1.part`],
    });
    expect(result).toEqual([]);
  });

  it('normalises relative segments before deciding containment', () => {
    const result = selectTempFilesToRemove({
      tempRoot: ROOT,
      entries: [entry(`${ROOT}/sub/../job-3.part`, 100)],
      now: NOW,
      maxAgeMs: 24 * HOUR,
      activePaths: [],
    });
    expect(result).toEqual([`${ROOT}/job-3.part`]);
  });

  it('rejects a temporary root that is not absolute', () => {
    expect(() =>
      selectTempFilesToRemove({
        tempRoot: 'tmp',
        entries: [],
        now: NOW,
        maxAgeMs: HOUR,
        activePaths: [],
      }),
    ).toThrow('tempRoot must be an absolute path');
  });

  it('rejects a negative or zero maximum age, which would remove everything', () => {
    expect(() =>
      selectTempFilesToRemove({
        tempRoot: ROOT,
        entries: [],
        now: NOW,
        maxAgeMs: 0,
        activePaths: [],
      }),
    ).toThrow('maxAgeMs must be a positive number');
  });

  it('keeps everything inside the working directory of an active job, however old', () => {
    const result = selectTempFilesToRemove({
      tempRoot: ROOT,
      entries: [entry(`${ROOT}/ytdlp-abc/video.f137.part`, 100), entry(`${ROOT}/ytdlp-abc-old/video.part`, 100)],
      now: NOW,
      maxAgeMs: 24 * HOUR,
      activePaths: [`${ROOT}/ytdlp-abc/`],
    });
    expect(result).toEqual([`${ROOT}/ytdlp-abc-old/video.part`]);
  });
});
