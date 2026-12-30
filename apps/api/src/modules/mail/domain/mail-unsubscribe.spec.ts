import { describe, expect, it } from 'vitest';
import { assertUnsubscribeConfirmed, MailUnsubscribeError } from './mail-unsubscribe';

const httpsPreview = {
  sender: 'news@shop.test',
  basedOnMessageCount: 3,
  target: { kind: 'https' as const, url: 'https://shop.test/unsubscribe?token=abc', oneClick: true },
};

const confirmation = { sender: 'news@shop.test', basedOnMessageCount: 3, host: 'shop.test' };

describe('assertUnsubscribeConfirmed', () => {
  it('returns the stored https link when the confirmation repeats the sender, count and host', () => {
    expect(assertUnsubscribeConfirmed(httpsPreview, confirmation)).toEqual({
      url: 'https://shop.test/unsubscribe?token=abc',
    });
  });

  it('refuses a mailto target, which needs a send scope not granted yet', () => {
    const preview = {
      sender: 'news@shop.test',
      basedOnMessageCount: 1,
      target: { kind: 'mailto' as const, address: 'leave@shop.test', subject: null },
    };
    expect(() => assertUnsubscribeConfirmed(preview, { ...confirmation, basedOnMessageCount: 1, host: 'shop.test' })).toThrow(
      MailUnsubscribeError,
    );
  });

  it('refuses a sender with no safe target', () => {
    const preview = { sender: 'news@shop.test', basedOnMessageCount: 0, target: { kind: 'none' as const, reason: 'no-header' as const } };
    expect(() => assertUnsubscribeConfirmed(preview, { ...confirmation, basedOnMessageCount: 0 })).toThrow(MailUnsubscribeError);
  });

  it('refuses when the sender or the count changed since the preview', () => {
    expect(() => assertUnsubscribeConfirmed(httpsPreview, { ...confirmation, sender: 'other@shop.test' })).toThrow(MailUnsubscribeError);
    expect(() => assertUnsubscribeConfirmed(httpsPreview, { ...confirmation, basedOnMessageCount: 4 })).toThrow(MailUnsubscribeError);
  });

  it('refuses when the host the user confirmed is not the host of the stored link', () => {
    expect(() => assertUnsubscribeConfirmed(httpsPreview, { ...confirmation, host: 'evil.test' })).toThrow(MailUnsubscribeError);
  });
});
