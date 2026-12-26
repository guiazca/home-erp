// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { MonthlyTrendChart } from './MonthlyTrendChart';

afterEach(cleanup);

describe('monthly trend chart scale', () => {
  it('leaves room for the whole label of the top value', () => {
    const months = [{ month: '2026-12', byCurrency: [{ currency: 'EUR', income: '9000.00', expense: '0' }] }];
    const { container } = render(<MonthlyTrendChart months={months} locale="pt-PT" />);
    const ticks = [...container.querySelectorAll('text.trend__tick[text-anchor="end"]')];
    const longest = Math.max(...ticks.map((t) => t.textContent.length));

    // The label ends at x and grows to the left; an 11px figure is about 6.5 units wide.
    for (const tick of ticks) expect(Number(tick.getAttribute('x'))).toBeGreaterThanOrEqual(longest * 6.5);
  });
});
