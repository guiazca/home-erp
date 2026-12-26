// @vitest-environment jsdom
// Financial audit FIN-048: a write that got no answer is never silent.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { AccountsPage } from './AccountsPage';
import { UtilitiesPage } from './UtilitiesPage';
import { ME, renderWithClient } from '../../../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** Reads answer with empty lists; every write is lost on the way. */
const offlineWrites = () =>
  vi.stubGlobal(
    'fetch',
    vi.fn((_url: string, init?: { method?: string }) => {
      if (init?.method && init.method !== 'GET') return Promise.reject(new TypeError('Failed to fetch'));
      return Promise.resolve(new Response('[]', { status: 200 }));
    }),
  );

describe('a lost connection on creation shows a message', () => {
  it('new account', async () => {
    offlineWrites();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    renderWithClient(<AccountsPage me={ME} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Nova conta' }));
    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'Conta Fictícia' } });
    fireEvent.submit(screen.getByLabelText('Nome').closest('form')!);

    expect((await screen.findByRole('alert')).textContent).toBe('Não foi possível contactar o servidor.');
  });

  it('new provider', async () => {
    offlineWrites();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    renderWithClient(<UtilitiesPage me={ME} />);
    fireEvent.click((await screen.findAllByRole('button', { name: 'Novo fornecedor' }))[0]!);
    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'Fornecedor Fictício' } });
    fireEvent.submit(screen.getByLabelText('Nome').closest('form')!);

    expect((await screen.findByRole('alert')).textContent).toBe('Não foi possível contactar o servidor.');
  });
});
