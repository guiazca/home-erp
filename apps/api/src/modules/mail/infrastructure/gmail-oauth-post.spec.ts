import { describe, expect, it } from 'vitest';
import { createGmailOAuthPost } from './gmail-oauth-post';

const BODY = { code: 'codigo-sintetico', client_secret: 'segredo-sintetico', grant_type: 'authorization_code' };

describe('createGmailOAuthPost (ADR-0055, point 3)', () => {
  it('sends a form-encoded POST and returns the parsed token response', async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const fakeFetch = (url: string, init?: RequestInit) => {
      calls.push({ url, init: init ?? {} });
      return Promise.resolve(new Response(JSON.stringify({ access_token: 'a' }), { status: 200 }));
    };

    const post = createGmailOAuthPost(fakeFetch as typeof fetch);
    await expect(post('https://oauth2.googleapis.com/token', BODY)).resolves.toEqual({ access_token: 'a' });

    expect(calls).toHaveLength(1);
    expect(calls[0]?.init.method).toBe('POST');
    expect(calls[0]?.init.body).toBe(new URLSearchParams(BODY).toString());
  });

  it('fails without echoing the provider body or the request secret', async () => {
    const fakeFetch = () => Promise.resolve(new Response('eco: segredo-sintetico', { status: 400 }));
    const post = createGmailOAuthPost(fakeFetch);

    const error = await post('https://oauth2.googleapis.com/token', BODY).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe('Gmail token endpoint refused the request with status 400');
    expect((error as Error).message).not.toContain('segredo-sintetico');
  });
});
