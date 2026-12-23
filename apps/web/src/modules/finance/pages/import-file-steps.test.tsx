// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { ImportPage } from './ImportPage';
import { ME, mockApi, renderWithClient } from '../../../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ACCOUNT = { id: 'a1', name: 'Conta Teste', kind: 'ASSET', type: 'CHECKING', currency: 'EUR', status: 'ACTIVE' };
const CSV_HEADER = 'data;descricao;valor\n15/08/2026;';

const openPage = (routes: Record<string, unknown> = {}) => {
  mockApi({
    'GET /finance/accounts': { body: [ACCOUNT] },
    'GET /finance/categories/flat': { body: [] },
    'GET /finance/imports': { body: { items: [], nextCursor: null } },
    'GET /finance/cards': { body: [] },
    ...routes,
  });
  renderWithClient(<ImportPage me={ME} />);
};

const chooseAccountAndFile = async (bytes: Uint8Array<ArrayBuffer>) => {
  await screen.findByRole('option', { name: 'Conta Teste (EUR)' });
  fireEvent.change(screen.getByLabelText('Conta'), { target: { value: 'a1' } });
  fireEvent.change(screen.getByLabelText('Ficheiro CSV'), { target: { files: [new File([bytes], 'extrato.csv')] } });
};

describe('import file: a file that is not UTF-8 is read as Windows-1252 and says so', () => {
  it('warns that the accents were read as Windows-1252', async () => {
    openPage();
    // «Café» with é as the single Windows-1252 byte 0xE9, which is not valid UTF-8.
    const bytes = Uint8Array.from([...`${CSV_HEADER}Caf`].map((c) => c.charCodeAt(0)).concat(0xe9, 0x3b, 0x2d, 0x31, 0x0a));

    await chooseAccountAndFile(bytes);

    expect(await screen.findByText(/Este ficheiro não é UTF-8/)).toBeTruthy();
  });

  it('does not warn about a UTF-8 file', async () => {
    openPage();

    await chooseAccountAndFile(new TextEncoder().encode(`${CSV_HEADER}Café;-1\n`));

    await screen.findByRole('button', { name: 'Analisar ficheiro' });
    expect(screen.queryByText(/Este ficheiro não é UTF-8/)).toBeNull();
  });
});

describe('import file: the analyse button says it is working', () => {
  it('shows «A analisar…» while the file is being analysed, and the button is disabled', async () => {
    openPage({ 'POST /finance/imports': () => new Promise(() => {}) });
    await chooseAccountAndFile(new TextEncoder().encode(`${CSV_HEADER}Café;-1\n`));

    fireEvent.submit((await screen.findByRole('button', { name: 'Analisar ficheiro' })).closest('form')!);

    const pending = await screen.findByRole('button', { name: 'A analisar…' });
    expect((pending as HTMLButtonElement).disabled).toBe(true);
  });
});
