import { postToPublicHttps, type PublicPostDeps } from '../../../shared/public-request';
import type { UnsubscribeRequester } from '../application/mail-unsubscribe.service';

/**
 * Sends the one-click cancellation of RFC 8058: a single POST to the sender's https link. Only public
 * addresses are reached, redirects are not followed and no body is read.
 */
export const createHttpsUnsubscribeRequester = (deps: PublicPostDeps): UnsubscribeRequester => ({
  async request(url: string): Promise<{ status: number }> {
    try {
      return await postToPublicHttps(url, 'List-Unsubscribe=One-Click', 'application/x-www-form-urlencoded', deps);
    } catch {
      // Rethrown without the cause: the cause may echo the link, which holds a token.
      throw new Error('unsubscribe request failed');
    }
  },
});
