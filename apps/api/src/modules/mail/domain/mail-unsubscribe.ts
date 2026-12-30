import type { UnsubscribeChoice } from './unsubscribe-target';

/**
 * Confirmed request to a sender's unsubscribe link (ADR-0055, cancelamento de subscrição). The link
 * always comes from the stored metadata, never from the client: the client only repeats what it saw.
 * Only https links are requested; mailto needs a send scope that is not granted (a separate decision).
 */

/** What the user saw and confirmed in the preview. The host is shown alone, so tokens never reach the client. */
export interface UnsubscribeConfirmation {
  sender: string;
  basedOnMessageCount: number;
  host: string;
}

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

/** Returns the stored https link when the confirmation matches the preview; throws otherwise. */
export const assertUnsubscribeConfirmed = (preview: UnsubscribePreviewFacts, confirmation: UnsubscribeConfirmation): { url: string } => {
  if (preview.target.kind !== 'https') {
    throw new MailUnsubscribeError('the sender has no https unsubscribe link');
  }
  if (!preview.target.oneClick) {
    throw new MailUnsubscribeError('the sender does not offer one-click cancellation');
  }
  if (confirmation.sender.toLowerCase() !== preview.sender || confirmation.basedOnMessageCount !== preview.basedOnMessageCount) {
    throw new MailUnsubscribeError('confirmation does not match the previewed sender or count');
  }
  const url = preview.target.url;
  if (confirmation.host !== new URL(url).hostname) {
    throw new MailUnsubscribeError('confirmed host does not match the stored link');
  }
  return { url };
};
