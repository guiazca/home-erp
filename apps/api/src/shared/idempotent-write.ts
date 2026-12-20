/**
 * Writes at most once per idempotency key.
 *
 * `replay` returns the result of an earlier request with the same key, or null
 * when there is none (it also throws when the key was used with other data).
 * `write` does the work. When it fails, `replay` runs again: a concurrent
 * request with the same key may have won the race, and its result is returned.
 *
 * `isRace` limits the retry to the errors that mean a race. Without it every
 * failure is retried, which is what the single-row writes do.
 */
export async function idempotentWrite<T>(
  replay: () => Promise<T | null>,
  write: () => Promise<T>,
  options: { isRace?: (error: unknown) => boolean } = {},
): Promise<T> {
  const previous = await replay();
  if (previous !== null) return previous;
  try {
    return await write();
  } catch (error) {
    if (options.isRace && !options.isRace(error)) throw error;
    const winner = await replay();
    if (winner !== null) return winner;
    throw error;
  }
}
