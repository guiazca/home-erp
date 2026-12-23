import { refusalMessage } from '../../src/shared/error-catalog';

/**
 * The text a refused call shows the person, read from the catalog by messageCode
 * (ADR-0036, opção B), the same way the screens do.
 */
export const refusalText = (error: unknown): string => refusalMessage(error as { message: string; getResponse?: () => unknown });

/** Resolves to the text of the refusal; fails when the call does not refuse. */
export async function refusalOf(call: Promise<unknown>): Promise<string> {
  try {
    await call;
  } catch (error) {
    return refusalText(error);
  }
  throw new Error('expected a refusal');
}
