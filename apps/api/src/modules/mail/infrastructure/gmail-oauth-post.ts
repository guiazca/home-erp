import { GmailGrantRejectedError, type GmailTokenResponse, type OAuthPost } from '../domain/gmail-oauth';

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
      signal: AbortSignal.timeout(20_000),
    });
    // invalid_grant answers 400 and invalid_client 401: only a new authorization, or new settings, can fix them.
    if (response.status === 400 || response.status === 401) throw new GmailGrantRejectedError();
    if (!response.ok) {
      throw new Error(`Gmail token endpoint refused the request with status ${response.status}`);
    }
    return (await response.json()) as GmailTokenResponse;
  };
}
