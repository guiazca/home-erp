const TIMEOUT_MS = 20_000;
const MAX_BODY_BYTES = 5 * 1024 * 1024;

/**
 * Reads public JSON from a fixed store address. It says what it is, follows no redirect and gives up
 * on a refusal, a slow answer or a body over the limit: the caller treats any error as "store not read".
 */
export function createPublicJsonFetcher(fetchImpl: typeof fetch): (url: string) => Promise<unknown> {
  return async (url) => {
    // The signal also covers the reading of the body.
    const response = await fetchImpl(url, {
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { accept: 'application/json', 'user-agent': 'HomeERP-GameDeals/1.0 (self-hosted)' },
    });
    if (!response.ok || !response.body) {
      await response.body?.cancel();
      throw new Error(`store answered ${response.status}`);
    }

    const chunks: Uint8Array[] = [];
    let size = 0;
    // Leaving the loop with an error cancels the body.
    for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
      size += chunk.byteLength;
      if (size > MAX_BODY_BYTES) throw new Error('store answer too large');
      chunks.push(chunk);
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
  };
}
