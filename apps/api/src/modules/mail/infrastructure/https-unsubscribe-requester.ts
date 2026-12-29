import type { UnsubscribeRequester } from '../application/mail-unsubscribe.service';

/**
 * Sends the single request to a sender's https unsubscribe link. A GET, because the stored header does
 * not say whether the sender expects a POST (RFC 8058). Redirects are not followed, and no body is read.
 * Some senders answer with a confirmation page, so a 2xx only means the request was accepted.
 */
export const createHttpsUnsubscribeRequester = (deps: { fetch: typeof fetch; timeoutMs: number }): UnsubscribeRequester => ({
  async request(url: string): Promise<{ status: number }> {
    if (!url.startsWith('https://')) {
      throw new Error('unsubscribe refused: the link is not https');
    }
    try {
      const response = await deps.fetch(url, {
        method: 'GET',
        redirect: 'manual',
        signal: AbortSignal.timeout(deps.timeoutMs),
        headers: { 'user-agent': 'home-erp-mail' },
      });
      await response.body?.cancel();
      return { status: response.status };
    } catch {
      // Rethrown without the cause: the cause may echo the link, which holds a token.
      throw new Error('unsubscribe request failed');
    }
  },
});
