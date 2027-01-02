import { describe, expect, it } from 'vitest';
import { mailReconnectDrafts } from './mail-alert-drafts';

describe('mailReconnectDrafts', () => {
  it('tells only the titular, and never when the titular has left the household', () => {
    const drafts = mailReconnectDrafts([
      { id: 'acc-1', label: 'Pessoal', titularUserId: 'user-1' },
      { id: 'acc-2', label: 'Casa', titularUserId: null },
    ]);
    expect(drafts).toEqual([
      {
        key: 'mail:acc-1:reconnect',
        kind: 'MAIL_RECONNECT',
        params: { name: 'Pessoal' },
        link: '/correio',
        userId: 'user-1',
      },
    ]);
  });
});
