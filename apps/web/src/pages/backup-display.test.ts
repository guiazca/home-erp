import { describe, expect, it } from 'vitest';
import { acksShownFor, formatBytes } from './backup-display';

describe('formatBytes', () => {
  it('writes sizes with the decimal separator of the household locale', () => {
    expect(formatBytes(1536, 'pt-PT')).toBe('1,5 KB');
    expect(formatBytes(1536, 'en-GB')).toBe('1.5 KB');
  });

  it('keeps bytes whole and marks a missing size', () => {
    expect(formatBytes(900, 'pt-PT')).toBe('900 B');
    expect(formatBytes(null, 'pt-PT')).toBe('—');
  });

  it('switches unit exactly at 1024, never at 1023', () => {
    expect(formatBytes(0, 'pt-PT')).toBe('0 B');
    expect(formatBytes(1023, 'pt-PT')).toBe('1023 B');
    expect(formatBytes(1024, 'en-GB')).toBe('1.0 KB');
    expect(formatBytes(1024 * 1024, 'pt-PT')).toBe('1,0 MB');
  });

  it('stops at terabytes instead of inventing a unit beyond them', () => {
    expect(formatBytes(1024 ** 5, 'pt-PT')).toBe('1024,0 TB');
  });
});

describe('acksShownFor (which confirmations a restore asks for)', () => {
  it('asks for nothing when there is no set selected', () => {
    expect(acksShownFor(undefined, '1.2.0')).toEqual({ legacy: false, newer: false, unverified: false });
  });

  it('asks only for the legacy confirmation on a legacy set, whatever its version', () => {
    expect(acksShownFor({ legacy: true, appVersion: '1.2.0' }, '1.2.0')).toEqual({ legacy: true, newer: false, unverified: false });
    expect(acksShownFor({ legacy: true, appVersion: 'dev' }, '1.2.0')).toEqual({ legacy: true, newer: false, unverified: false });
  });

  it('asks nothing for a SemVer set of the same version as the installation', () => {
    expect(acksShownFor({ legacy: false, appVersion: '1.2.0' }, '1.2.0')).toEqual({ legacy: false, newer: false, unverified: false });
  });

  it('asks the version confirmation when two comparable SemVer versions differ', () => {
    expect(acksShownFor({ legacy: false, appVersion: '1.1.0' }, '1.2.0')).toEqual({ legacy: false, newer: true, unverified: false });
  });

  it('asks the explicit confirmation when the set has no comparable version (BKP-017)', () => {
    expect(acksShownFor({ legacy: false, appVersion: 'dev-build' }, '1.2.0')).toEqual({ legacy: false, newer: false, unverified: true });
    expect(acksShownFor({ legacy: false, appVersion: null }, '1.2.0')).toEqual({ legacy: false, newer: false, unverified: true });
  });

  it('asks the explicit confirmation when the installed version is not SemVer either', () => {
    expect(acksShownFor({ legacy: false, appVersion: '1.2.0' }, 'local')).toEqual({ legacy: false, newer: false, unverified: true });
  });
});
