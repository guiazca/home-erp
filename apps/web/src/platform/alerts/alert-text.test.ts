import { describe, expect, it } from 'vitest';
import { resources } from '@home-erp/i18n';
import { alertText, KNOWN_KINDS, type AlertTranslate } from './alert-text';
import type { AlertView } from './api';

const LOCALES = ['pt-PT', 'pt-BR', 'en', 'es', 'pl'] as const;

/** A translator over the real catalogue of one language, with the same `{{value}}` rule as the app. */
function translatorFor(locale: (typeof LOCALES)[number]): AlertTranslate {
  const catalogue = (resources[locale] as unknown as { alerts: Record<string, unknown> }).alerts;
  return (key, options) => {
    const text = key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown>)?.[part], catalogue);
    if (typeof text !== 'string') throw new Error(`missing ${key} in ${locale}`);
    return text.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, name: string) => options[name] ?? '');
  };
}

const alert = (over: Partial<AlertView>): AlertView => ({
  id: 'a1',
  app: 'finance',
  kind: 'BILL_DUE',
  params: { name: 'Luz', date: '2027-01-20', amount: '40.00', currency: 'EUR' },
  link: '/calendario',
  openedAt: '2027-01-10T08:00:00.000Z',
  readAt: null,
  ...over,
});

describe('alert sentences', () => {
  it.each(LOCALES)('every kind has a sentence in %s, with the data of the alert', (locale) => {
    const t = translatorFor(locale);
    for (const kind of KNOWN_KINDS) {
      const text = alertText(
        t,
        alert({ kind, params: { name: 'Nome sintético', title: 'Título sintético', date: '2027-01-20', amount: '9.90', currency: 'EUR' } }),
      );
      expect(text.length, `${locale} ${kind}`).toBeGreaterThan(0);
      expect(text, `${locale} ${kind} keeps no placeholder`).not.toMatch(/\{\{/);
    }
  });

  it.each(LOCALES)('a kind this version does not know gets the generic sentence in %s', (locale) => {
    const t = translatorFor(locale);
    const text = alertText(t, alert({ kind: 'NOVO_TIPO_FUTURO' }));
    expect(text).toBe(translatorFor(locale)('kinds.UNKNOWN', {}));
  });

  it('a date and a price are written for the reader, not as stored', () => {
    const t = translatorFor('pt-PT');
    const text = alertText(t, alert({ kind: 'PRICE_DROP', params: { name: 'Auscultadores', amount: '19.90', currency: 'EUR' } }));
    expect(text).toContain('Auscultadores');
    expect(text).toMatch(/19/);
    expect(text).not.toContain('19.90 EUR');
  });

  it('a review item shows its own title', () => {
    const text = alertText(translatorFor('pt-PT'), alert({ kind: 'REVIEW_ITEM', params: { title: 'Cobrança acima do contrato' } }));
    expect(text).toBe('Cobrança acima do contrato');
  });

  it.each(LOCALES)('a card statement names the card in %s, and money to pay shows how much', (locale) => {
    const t = translatorFor(locale);
    for (const kind of ['BILL_DUE', 'PAYMENT_NOT_RECORDED']) {
      const text = alertText(t, alert({ kind, params: { card: 'Visa sintético', date: '2027-01-20', amount: '40.00', currency: 'EUR' } }));
      expect(text, `${locale} ${kind}`).toContain('Visa sintético');
      expect(text, `${locale} ${kind}`).toMatch(/40/);
      expect(text, `${locale} ${kind} is not the sentence of a named bill`).not.toBe(
        alertText(t, alert({ kind, params: { name: 'Visa sintético', date: '2027-01-20', amount: '40.00', currency: 'EUR' } })),
      );
    }
  });

  it('a bill without a known amount has no empty brackets', () => {
    const text = alertText(translatorFor('pt-PT'), alert({ kind: 'BILL_DUE', params: { name: 'Luz', date: '2027-01-20' } }));
    expect(text).toMatch(/^Luz: vence a /);
    expect(text).not.toMatch(/[()]/);
  });
});
