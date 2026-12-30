import { describe, expect, it } from 'vitest';
import { validateSourceUrl, type SourceProvider } from './source-url';

const enabled = new Set<SourceProvider>(['youtube']);

describe('validateSourceUrl', () => {
  it('accepts an https URL of an enabled provider', () => {
    const r = validateSourceUrl('https://www.youtube.com/watch?v=abc123', enabled);
    expect(r).toEqual({ ok: true, provider: 'youtube', url: 'https://www.youtube.com/watch?v=abc123' });
  });

  it('accepts the short youtu.be host', () => {
    expect(validateSourceUrl('https://youtu.be/abc123', enabled)).toMatchObject({ ok: true, provider: 'youtube' });
  });

  it.each([
    'https://youtu.be/dQw4-_9WgXc',
    'https://youtu.be/dQw4-_9WgXc?si=partilha&t=42',
    'http://youtube.com/watch?v=dQw4-_9WgXc',
    'https://m.youtube.com/watch?list=PL1&v=dQw4-_9WgXc&index=3',
    'https://www.youtube.com/shorts/dQw4-_9WgXc',
    'https://www.youtube.com/live/dQw4-_9WgXc?feature=share',
    'https://www.youtube.com/embed/dQw4-_9WgXc',
  ])('gives the same address to every way of writing one video: %s', (raw) => {
    expect(validateSourceUrl(raw, enabled)).toEqual({ ok: true, provider: 'youtube', url: 'https://www.youtube.com/watch?v=dQw4-_9WgXc' });
  });

  it.each(['https://www.youtube.com/playlist?list=PL1', 'https://www.youtube.com/watch?list=PL1', 'https://youtu.be/'])(
    'leaves an address without a video as it came: %s',
    (raw) => {
      expect(validateSourceUrl(raw, enabled)).toMatchObject({ ok: true, url: raw });
    },
  );

  it('keeps different videos apart, also when only the case of the id differs', () => {
    const urls = ['https://youtu.be/abc', 'https://youtu.be/abC'].map((raw) => validateSourceUrl(raw, enabled));
    expect(urls[0]).not.toEqual(urls[1]);
  });

  it('rejects unparseable input', () => {
    expect(validateSourceUrl('not a url', enabled)).toEqual({ ok: false, reason: 'invalid' });
  });

  it.each(['file:///etc/passwd', 'ftp://www.youtube.com/x', 'javascript:alert(1)'])('rejects non-http scheme %s', (raw) => {
    expect(validateSourceUrl(raw, enabled)).toEqual({ ok: false, reason: 'scheme' });
  });

  it('rejects URLs with embedded credentials', () => {
    expect(validateSourceUrl('https://user:pass@www.youtube.com/watch', enabled)).toEqual({
      ok: false,
      reason: 'credentials',
    });
  });

  it.each(['https://user@www.youtube.com/watch', 'https://:dummy-secret@www.youtube.com/watch'])(
    'rejects a URL with only a user or only a password: %s',
    (raw) => {
      expect(validateSourceUrl(raw, enabled)).toEqual({ ok: false, reason: 'credentials' });
    },
  );

  it('rejects non-default ports', () => {
    expect(validateSourceUrl('https://www.youtube.com:8443/watch', enabled)).toEqual({ ok: false, reason: 'port' });
  });

  it.each([
    'http://localhost/x',
    'http://127.0.0.1/x',
    'http://10.0.0.5/x',
    'http://192.168.1.10/x',
    'http://169.254.169.254/latest/meta-data',
    'http://[::1]/x',
    'http://[fd00::1]/x',
    'http://[::ffff:127.0.0.1]/x',
    'http://[::ffff:169.254.169.254]/x',
    'http://[::7f00:1]/x',
  ])('rejects private or loopback host %s', (raw) => {
    expect(validateSourceUrl(raw, enabled)).toEqual({ ok: false, reason: 'private-host' });
  });

  it('rejects port 80 on https, which only the http default allows', () => {
    expect(validateSourceUrl('https://www.youtube.com:80/watch', enabled)).toEqual({ ok: false, reason: 'port' });
  });

  it('rejects hosts of providers that are not enabled', () => {
    expect(validateSourceUrl('https://example.com/video.mp4', enabled)).toEqual({
      ok: false,
      reason: 'provider-disabled',
    });
  });

  it('does not treat a lookalike suffix as the enabled provider', () => {
    expect(validateSourceUrl('https://youtube.com.evil.test/watch', enabled)).toEqual({
      ok: false,
      reason: 'provider-disabled',
    });
  });

  it('rejects everything when no provider is enabled', () => {
    expect(validateSourceUrl('https://www.youtube.com/watch?v=a', new Set<SourceProvider>())).toEqual({
      ok: false,
      reason: 'provider-disabled',
    });
  });
});

describe('Instagram provider', () => {
  const both = new Set<SourceProvider>(['youtube', 'instagram']);

  it.each(['https://www.instagram.com/reel/abc123/', 'https://instagram.com/p/abc123/', 'https://instagr.am/p/abc123/'])(
    'accepts %s when instagram is enabled',
    (raw) => {
      expect(validateSourceUrl(raw, both)).toMatchObject({ ok: true, provider: 'instagram' });
    },
  );

  it('rejects instagram URLs while instagram is not enabled', () => {
    expect(validateSourceUrl('https://www.instagram.com/reel/abc123/', new Set<SourceProvider>(['youtube']))).toEqual({
      ok: false,
      reason: 'provider-disabled',
    });
  });

  it('rejects a lookalike host that only contains the provider name', () => {
    expect(validateSourceUrl('https://instagram.com.evil.test/p/abc', both)).toEqual({ ok: false, reason: 'provider-disabled' });
  });
});
