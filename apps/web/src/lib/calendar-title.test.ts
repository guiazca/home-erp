import { afterEach, describe, expect, it } from 'vitest';
import i18next from '../i18n';
import { eventTitle } from './calendar';

afterEach(async () => {
  await i18next.changeLanguage('pt-PT');
});

describe('eventTitle', () => {
  it('adds the words to the end of a warranty, in the language of the person', async () => {
    const end = { source: 'WARRANTY', title: 'Forno' };
    expect(eventTitle(end)).toBe('Fim da garantia — Forno');
    await i18next.changeLanguage('en');
    expect(eventTitle(end)).toBe('Warranty ends — Forno');
  });

  it('leaves every other title as the server sent it', () => {
    expect(eventTitle({ source: 'BILL', title: 'Água' })).toBe('Água');
  });
});
