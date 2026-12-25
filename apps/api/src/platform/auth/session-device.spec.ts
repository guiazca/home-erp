import { describe, expect, it } from 'vitest';
import { summarizeDevice } from './session-device';

/** Synthetic user agents. Only the browser and the system are read; nothing else leaves the server. */
describe('summarizeDevice (D-10)', () => {
  it('names the browser and the system, not the full user agent', () => {
    expect(
      summarizeDevice('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36'),
    ).toEqual({ browser: 'chrome', os: 'macos' });
    expect(summarizeDevice('Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:126.0) Gecko/20100101 Firefox/126.0')).toEqual({
      browser: 'firefox',
      os: 'windows',
    });
    expect(
      summarizeDevice(
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36 Edg/124.0',
      ),
    ).toEqual({ browser: 'edge', os: 'windows' });
  });

  it('tells Safari from Chrome and reads phones before the generic Linux', () => {
    expect(
      summarizeDevice(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1',
      ),
    ).toEqual({ browser: 'safari', os: 'ios' });
    expect(
      summarizeDevice('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36'),
    ).toEqual({
      browser: 'chrome',
      os: 'android',
    });
  });

  it('answers other when it does not recognise the agent, and never fails on a missing one', () => {
    expect(summarizeDevice('curl/8.4.0')).toEqual({ browser: 'other', os: 'other' });
    expect(summarizeDevice(null)).toEqual({ browser: 'other', os: 'other' });
    expect(summarizeDevice(undefined)).toEqual({ browser: 'other', os: 'other' });
  });
});
