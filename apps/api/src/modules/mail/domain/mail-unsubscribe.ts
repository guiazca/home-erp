import type { UnsubscribeChoice } from './unsubscribe-target';

/**
 * Confirmed cancellation request to a sender (ADR-0055, cancelamento de subscrição): a one-click link
 * or one message to the address the sender indicates. The target always comes from the stored
 * metadata, never from the client: the client only repeats what it saw.
 */

/** What the user saw and confirmed in the preview: the host of a link, or the address of a message. */
export type UnsubscribeConfirmation = { sender: string; basedOnMessageCount: number } & ({ host: string } | { address: string });

/** The request to make, read from the stored metadata. */
export type ConfirmedUnsubscribe = { kind: 'https'; url: string } | { kind: 'mailto'; address: string; subject: string; body: string };

/** Written when the sender asks for no text of its own. List software looks for this word. */
const DEFAULT_TEXT = 'unsubscribe';

export interface UnsubscribePreviewFacts {
  sender: string;
  basedOnMessageCount: number;
  target: UnsubscribeChoice;
}

export class MailUnsubscribeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MailUnsubscribeError';
  }
}

/** Returns the stored target when the confirmation matches the preview; throws otherwise. */
export const assertUnsubscribeConfirmed = (
  preview: UnsubscribePreviewFacts,
  confirmation: UnsubscribeConfirmation,
): ConfirmedUnsubscribe => {
  const { target } = preview;
  if (target.kind === 'none') {
    throw new MailUnsubscribeError('the sender offers no cancellation');
  }
  if (target.kind === 'https' && !target.oneClick) {
    throw new MailUnsubscribeError('the sender does not offer one-click cancellation');
  }
  if (confirmation.sender.toLowerCase() !== preview.sender || confirmation.basedOnMessageCount !== preview.basedOnMessageCount) {
    throw new MailUnsubscribeError('confirmation does not match the previewed sender or count');
  }
  if (target.kind === 'mailto') {
    if (!('address' in confirmation) || confirmation.address !== target.address) {
      throw new MailUnsubscribeError('confirmed address does not match the stored one');
    }
    return { kind: 'mailto', address: target.address, subject: target.subject ?? DEFAULT_TEXT, body: target.body ?? DEFAULT_TEXT };
  }
  if (!('host' in confirmation) || confirmation.host !== new URL(target.url).hostname) {
    throw new MailUnsubscribeError('confirmed host does not match the stored link');
  }
  return { kind: 'https', url: target.url };
};
