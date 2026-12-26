// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, screen, within } from '@testing-library/react';
import { BalanceTrendChart } from './BalanceTrendChart';
import { renderWithClient } from '../../../test-utils';

afterEach(() => {
  cleanup();
});

const months = [
  { month: '2026-10', byCurrency: [{ currency: 'EUR', balance: '960.000000' }] },
  {
    month: '2026-11',
    byCurrency: [
      { currency: 'BRL', balance: '-150.000000' },
      { currency: 'EUR', balance: '1060.000000' },
    ],
  },
];

describe('BalanceTrendChart', () => {
  it('draws one figure per currency, never one shared scale', () => {
    renderWithClient(<BalanceTrendChart months={months} locale="pt-PT" />);

    const figures = document.querySelectorAll('figure.trend__figure');
    expect(figures).toHaveLength(2);
    expect(screen.getByRole('img', { name: /Saldo de BRL/ })).toBeTruthy();
    expect(screen.getByRole('img', { name: /Saldo de EUR/ })).toBeTruthy();
  });

  it('keeps a negative balance visible below zero on the scale', () => {
    renderWithClient(<BalanceTrendChart months={months} locale="pt-PT" />);

    const brl = screen.getByRole('img', { name: /Saldo de BRL/ });
    // The scale has a tick below zero, so a negative balance is drawn, not clipped.
    const ticks = Array.from(brl.querySelectorAll('text.trend__tick')).map((n) => n.textContent ?? '');
    expect(ticks.some((text) => text.includes('-'))).toBe(true);
  });

  it('gives every month value in the table, as text', () => {
    renderWithClient(<BalanceTrendChart months={months} locale="pt-PT" />);

    const figure = document.querySelectorAll('figure.trend__figure')[1] as HTMLElement;
    const rows = within(figure).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(2);
    // pt-PT groups thousands with a space (or no-break space): the digits and the cents are what matter here.
    expect(rows[1]!.textContent).toMatch(/1\s?060,00/);
  });

  it('shows a month without a balance in that currency as a gap, not as zero', () => {
    renderWithClient(<BalanceTrendChart months={months} locale="pt-PT" />);

    // BRL has no balance in 2026-10 (the account did not exist yet): the table says so instead of 0,00.
    const figure = document.querySelectorAll('figure.trend__figure')[0] as HTMLElement;
    const rows = within(figure).getAllByRole('row').slice(1);
    expect(rows[0]!.textContent).toContain('—');
    expect(rows[0]!.textContent).not.toMatch(/0,00/);
    // A month without a value gets no point on the chart.
    expect(figure.querySelectorAll('circle.balance__point')).toHaveLength(1);
  });

  it('names each point as "month · Saldo: amount" for the tooltip', () => {
    renderWithClient(<BalanceTrendChart months={months} locale="pt-PT" />);

    const figure = document.querySelectorAll('figure.trend__figure')[1] as HTMLElement;
    const titles = Array.from(figure.querySelectorAll('circle.balance__point > title')).map((n) => n.textContent ?? '');
    expect(titles).toHaveLength(2);
    expect(titles[1]).toMatch(/^\S+ · Saldo: 1\s?060,00/);
  });

  it('says so when there is nothing to show', () => {
    renderWithClient(<BalanceTrendChart months={[]} locale="pt-PT" />);
    expect(screen.getByText('Ainda não há saldos para mostrar.')).toBeTruthy();
  });
});

describe('balance chart scale', () => {
  it('leaves room for the whole label of the largest value', () => {
    const large = [{ month: '2026-12', byCurrency: [{ currency: 'BRL', balance: '18400.00' }] }];
    renderWithClient(<BalanceTrendChart months={large} locale="pt-PT" />);
    const ticks = [...document.querySelectorAll('text.trend__tick[text-anchor="end"]')];
    const longest = Math.max(...ticks.map((t) => t.textContent.length));

    // The label ends at x and grows to the left; an 11px figure is about 6.5 units wide.
    for (const tick of ticks) expect(Number(tick.getAttribute('x'))).toBeGreaterThanOrEqual(longest * 6.5);
  });
});
