// @vitest-environment jsdom
/**
 * WEB-04-21: the «confirm a past date» checkbox only makes sense for a chosen date. An empty
 * date is «less than today» as a string, so without a guard the box showed with no date.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { ContractPriceChange } from './ContractPriceChange';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const renderWith = (priceFrom: string) =>
  render(
    <ContractPriceChange
      priceFrom={priceFrom}
      setPriceFrom={() => undefined}
      confirmPast={false}
      setConfirmPast={() => undefined}
      lastPrice={undefined}
    />,
  );

describe('ContractPriceChange', () => {
  it('does not ask to confirm a past date while no date is chosen', () => {
    renderWith('');
    expect(screen.queryByRole('checkbox')).toBeNull();
  });

  it('asks to confirm when the chosen date is before today', () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-06-15T12:00:00Z') });
    renderWith('2026-01-01');
    expect(screen.getByRole('checkbox')).toBeTruthy();
  });

  it('does not ask to confirm a date today or later', () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-06-15T12:00:00Z') });
    renderWith('2026-06-15');
    expect(screen.queryByRole('checkbox')).toBeNull();
  });
});
