/**
 * Validates user-supplied Instagram URLs.
 *
 * Only public content paths on the Instagram domain are accepted. The result is a
 * canonical URL rebuilt from validated parts: the user's original string is never
 * forwarded, so query strings, fragments and credentials cannot reach the downloader.
 */

export type InstagramUrlError = 'empty' | 'too-long' | 'invalid-url' | 'unsupported-scheme' | 'unsupported-host' | 'unsupported-path';

export type InstagramUrlResult =
  | { ok: false; error: InstagramUrlError }
  | {
      ok: true;
      kind: 'post' | 'reel' | 'video';
      code: string;
      canonicalUrl: string;
    }
  | {
      ok: true;
      kind: 'story';
      username: string;
      storyId: string;
      canonicalUrl: string;
    };

const MAX_INPUT_LENGTH = 2048;
const ALLOWED_HOSTS = new Set(['instagram.com', 'www.instagram.com']);
const SHORTCODE = /^[A-Za-z0-9_-]{1,64}$/;
const USERNAME = /^[A-Za-z0-9._]{1,30}$/;
const STORY_ID = /^[0-9]{1,30}$/;

const CONTENT_PATHS: Record<string, { kind: 'post' | 'reel' | 'video'; segment: string }> = {
  p: { kind: 'post', segment: 'p' },
  reel: { kind: 'reel', segment: 'reel' },
  reels: { kind: 'reel', segment: 'reel' },
  tv: { kind: 'video', segment: 'tv' },
};

export function parseInstagramUrl(input: string): InstagramUrlResult {
  const trimmed = input.trim();
  if (trimmed.length === 0) return { ok: false, error: 'empty' };
  if (trimmed.length > MAX_INPUT_LENGTH) return { ok: false, error: 'too-long' };

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return { ok: false, error: 'invalid-url' };
  }

  if (url.protocol !== 'https:') return { ok: false, error: 'unsupported-scheme' };
  if (url.username !== '' || url.password !== '') {
    return { ok: false, error: 'unsupported-host' };
  }
  if (url.port !== '') return { ok: false, error: 'unsupported-host' };
  if (!ALLOWED_HOSTS.has(url.hostname)) return { ok: false, error: 'unsupported-host' };

  const segments = url.pathname.split('/').filter((segment) => segment !== '');

  const [first, second, third, extra] = segments;
  if (first === 'stories') {
    if (second === undefined || third === undefined || extra !== undefined) {
      return { ok: false, error: 'unsupported-path' };
    }
    if (!USERNAME.test(second) || !STORY_ID.test(third)) {
      return { ok: false, error: 'unsupported-path' };
    }
    return {
      ok: true,
      kind: 'story',
      username: second,
      storyId: third,
      canonicalUrl: `https://www.instagram.com/stories/${second}/${third}/`,
    };
  }

  // Own keys only: `constructor` or `toString` must not resolve to inherited members.
  const pathInfo = first !== undefined && Object.hasOwn(CONTENT_PATHS, first) ? CONTENT_PATHS[first] : undefined;
  if (pathInfo === undefined || second === undefined || third !== undefined) {
    return { ok: false, error: 'unsupported-path' };
  }
  if (!SHORTCODE.test(second)) return { ok: false, error: 'unsupported-path' };

  return {
    ok: true,
    kind: pathInfo.kind,
    code: second,
    canonicalUrl: `https://www.instagram.com/${pathInfo.segment}/${second}/`,
  };
}
