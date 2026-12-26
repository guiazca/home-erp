/**
 * The one idempotency key generator of the app: 128 random bits from the Web Crypto API, as 32 hex
 * characters (8-80 chars, letters and digits, accepted by the API). `getRandomValues` (unlike
 * `randomUUID`) also works over plain HTTP on the home network. Use it once per filled-in form, and
 * keep it across retries so a repeated request cannot record the movement twice.
 */
export function generateIdempotencyKey(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
}
