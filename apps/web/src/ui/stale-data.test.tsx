// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { QueryState } from './index';

afterEach(() => cleanup());

describe('cached data after a failed refresh (#249)', () => {
  it('says the data may be out of date when a refresh failed', () => {
    render(
      <QueryState query={{ data: ['Saldo 100,00'], isError: true, error: new Error('rede') }}>
        {(rows) => <p>{rows[0]}</p>}
      </QueryState>,
    );
    expect(screen.getByText('Saldo 100,00')).toBeTruthy();
    expect(screen.getByText(/Os dados mostrados podem estar desatualizados/)).toBeTruthy();
  });

  it('shows no warning when the data is current', () => {
    render(
      <QueryState query={{ data: ['Saldo 100,00'], isError: false, error: null }}>
        {(rows) => <p>{rows[0]}</p>}
      </QueryState>,
    );
    expect(screen.getByText('Saldo 100,00')).toBeTruthy();
    expect(screen.queryByText(/desatualizados/)).toBeNull();
  });
});
