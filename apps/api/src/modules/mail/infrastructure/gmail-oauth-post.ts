import type { GmailTokenResponse, OAuthPost } from '../domain/gmail-oauth';

/**
 * Form-encoded POST to the Google token endpoint, through an injected fetch. A refused request
 * throws with the status only: the provider body may echo request values, including the secret.
 */
export function createGmailOAuthPost(fetchImpl: typeof fetch): OAuthPost {
  return async (url: string, body: Record<string, string>): Promise<GmailTokenResponse> => {
    const response = await fetchImpl(url, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(body).toString(),
    });
    if (!response.ok) {
      throw new Error(`Gmail token endpoint refused the request with status ${response.status}`);
    }
    return (await response.json()) as GmailTokenResponse;
  };
}
