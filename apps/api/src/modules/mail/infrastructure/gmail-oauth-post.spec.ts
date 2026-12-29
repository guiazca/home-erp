import { describe, expect, it } from 'vitest';
import { GmailGrantRejectedError } from '../domain/gmail-oauth';
import { createGmailOAuthPost } from './gmail-oauth-post';

const BODY = { code: 'codigo-sintetico', client_secret: 'falso', grant_type: 'authorization_code' };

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
    const fakeFetch = () => Promise.resolve(new Response('eco: falso', { status: 500 }));
    const post = createGmailOAuthPost(fakeFetch);

    const error = await post('https://oauth2.googleapis.com/token', BODY).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe('Gmail token endpoint refused the request with status 500');
    expect((error as Error).message).not.toContain('falso');
  });

  it.each([400, 401])('tells a grant that Google no longer accepts (%i) from a passing failure', async (status) => {
    const post = createGmailOAuthPost(() => Promise.resolve(new Response('eco: falso', { status })));

    await expect(post('https://oauth2.googleapis.com/token', BODY)).rejects.toBeInstanceOf(GmailGrantRejectedError);
  });
});
