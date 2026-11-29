// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, cleanup } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, type Me } from '../lib/api';
import { TransferPairingPage } from './TransferPairingPage';

const me = { household: { locale: 'pt-PT' } } as Me;

function show(response: object) {
  vi.spyOn(api, 'get').mockResolvedValue(response);
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <TransferPairingPage me={me} />
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('transfer pairing cut at the limit (IMP-020)', () => {
  it('says so even when there is no candidate', async () => {
    show({ candidates: [], crossCurrencyNote: 'nota', truncated: true, limit: 2000 });
    expect(await screen.findByText(/Só foram analisados os 2000 movimentos mais recentes/)).toBeTruthy();
    expect(screen.queryByText('Não há transferências por emparelhar.')).toBeNull();
    expect(screen.getByText('Nenhum par encontrado nos movimentos analisados.')).toBeTruthy();
  });

  it('stays quiet when nothing was cut', async () => {
    show({ candidates: [], crossCurrencyNote: 'nota', truncated: false, limit: 2000 });
    await screen.findByText('Não há transferências por emparelhar.');
    expect(screen.queryByText(/Só foram analisados/)).toBeNull();
  });
});
