import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { parseMessagesQuery } from './mail-messages.controller';

describe('parseMessagesQuery', () => {
  it.each(['2026-02-31', '2026-13-01', '10/12/2026', '2026', 'ontem'])('refuses the date %s instead of rolling it over', (value) => {
    expect(() => parseMessagesQuery({ receivedFrom: value })).toThrow(BadRequestException);
    expect(() => parseMessagesQuery({ receivedTo: value })).toThrow(BadRequestException);
  });

  it('reads a day as the whole day: from its first instant to its last', () => {
    const { query } = parseMessagesQuery({ receivedFrom: '2026-12-10', receivedTo: '2026-12-10' });
    expect(query.receivedFrom).toEqual(new Date('2026-12-10T00:00:00.000Z'));
    expect(query.receivedTo).toEqual(new Date('2026-12-10T23:59:59.999Z'));
  });

  // ?text=a&text=b reaches the handler as an array.
  it('refuses a repeated parameter instead of failing inside the search', () => {
    expect(() => parseMessagesQuery({ text: ['a', 'b'] as unknown as string })).toThrow(BadRequestException);
  });
});
