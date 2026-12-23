// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { ImportPage } from './ImportPage';
import { BenefitImport } from './BenefitImport';
import type { BenefitCard } from '../../../lib/benefits';
import { ME, mockApi, renderWithClient, type FetchCall } from '../../../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const TEXT = 'data;descrição;montante\n15/08/2026;Café São João;-2,40\n';

// Every character of TEXT is in the range where Windows-1252 equals the code point.
const windows1252 = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0));
const utf16 = (text: string, { bigEndian = false, bom = true } = {}) => {
  const units = (bom ? '\uFEFF' : '') + text;
  const view = new DataView(new ArrayBuffer(units.length * 2));
  for (let i = 0; i < units.length; i++) view.setUint16(i * 2, units.charCodeAt(i), !bigEndian);
  return new Uint8Array(view.buffer);
};

const UNREADABLE: Array<[string, Uint8Array<ArrayBuffer>]> = [
  ['UTF-16 LE', utf16(TEXT)],
  ['UTF-16 BE', utf16(TEXT, { bigEndian: true })],
  // ASCII only and without a byte order mark: valid UTF-8, full of NULs.
  ['UTF-16 without byte order mark', utf16('data;descricao;montante\n15/08/2026;Cafe;-2,40\n', { bom: false })],
  ['a stray NUL', new TextEncoder().encode('data;descricao;montante\n15/08/2026;Ca\u0000fe;-2,40\n')],
];

const pick = (bytes: Uint8Array<ArrayBuffer>) =>
  fireEvent.change(screen.getByLabelText('Ficheiro CSV'), { target: { files: [new File([bytes], 'extrato.csv')] } });

const posts = (calls: FetchCall[]) => calls.filter((c) => c.method === 'POST');

const analyse = async (calls: FetchCall[], button: string) => {
  fireEvent.submit(screen.getByRole('button', { name: button }).closest('form')!);
  await waitFor(() => expect(posts(calls).length).toBe(1));
  return (posts(calls)[0]!.body as { content: string }).content;
};

describe('benefit card import: file encoding', () => {
  const open = () => {
    const calls = mockApi({
      'GET /finance/categories/flat': { body: [] },
      'POST /finance/imports': { status: 400, body: { title: 'Recusado', status: 400 } },
    });
    const card = { id: 'b1', name: 'Refeição Teste', currency: 'EUR' } as BenefitCard;
    renderWithClient(<BenefitImport me={ME} card={card} movements={[]} onClose={() => {}} />);
    return calls;
  };

  it.each([
    ['Windows-1252', windows1252(TEXT)],
    ['UTF-8', new TextEncoder().encode(TEXT)],
    ['UTF-8 with byte order mark', new TextEncoder().encode(`\uFEFF${TEXT}`)],
  ])('sends the accents of a %s file intact', async (_name, bytes) => {
    const calls = open();
    pick(bytes);
    await screen.findByLabelText('Coluna da descrição');
    expect(screen.getByLabelText<HTMLSelectElement>('Coluna da descrição').value).toBe('descrição');
    expect(await analyse(calls, 'Pré-visualizar')).toBe(TEXT);
  });

  it.each(UNREADABLE)('refuses %s with a reason and sends nothing', async (_name, bytes) => {
    const calls = open();
    pick(new TextEncoder().encode(TEXT));
    await screen.findByLabelText('Coluna da descrição');
    pick(bytes);

    expect((await screen.findByRole('alert')).textContent).toMatch(/UTF-16 ou contém caracteres nulos/);
    // The previously chosen file is dropped too: it is no longer the one on screen.
    expect(screen.queryByLabelText('Coluna da descrição')).toBeNull();
    fireEvent.submit(screen.getByRole('button', { name: 'Pré-visualizar' }).closest('form')!);
    expect(posts(calls)).toEqual([]);
  });

  it('clears the refusal when a readable file is chosen', async () => {
    open();
    pick(utf16(TEXT));
    await screen.findByRole('alert');
    pick(new TextEncoder().encode(TEXT));
    await screen.findByLabelText('Coluna da descrição');
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('statement import: file encoding', () => {
  const open = async () => {
    const calls = mockApi({
      'GET /finance/accounts': {
        body: [{ id: 'a1', name: 'Conta Teste', kind: 'ASSET', type: 'CHECKING', currency: 'EUR', status: 'ACTIVE' }],
      },
      'GET /finance/categories/flat': { body: [] },
      'GET /finance/imports': { body: { items: [], nextCursor: null } },
      'GET /finance/cards': { body: [] },
      'POST /finance/imports': { status: 400, body: { title: 'Recusado', status: 400 } },
    });
    renderWithClient(<ImportPage me={ME} />);
    await screen.findByRole('option', { name: 'Conta Teste (EUR)' });
    fireEvent.change(screen.getByLabelText('Conta'), { target: { value: 'a1' } });
    return calls;
  };

  it('sends the original bytes of a Windows-1252 file, marked as Windows-1252 (IMP-021)', async () => {
    const calls = await open();
    pick(windows1252(TEXT));
    await screen.findByRole('button', { name: 'Analisar ficheiro' });
    expect(screen.getByText(/foi lido como Windows-1252/)).toBeTruthy();
    fireEvent.submit(screen.getByRole('button', { name: 'Analisar ficheiro' }).closest('form')!);
    await waitFor(() => expect(posts(calls).length).toBe(1));
    const body = posts(calls)[0]!.body as { contentBase64: string; encoding: string; content?: string };
    expect(body.encoding).toBe('windows-1252');
    expect(body.content).toBeUndefined();
    const sent = Uint8Array.from(atob(body.contentBase64), (c) => c.charCodeAt(0));
    expect(sent).toEqual(windows1252(TEXT));
    expect(new TextDecoder('windows-1252').decode(sent)).toBe(TEXT);
  });

  it.each(UNREADABLE)('refuses %s with a reason and sends nothing', async (_name, bytes) => {
    const calls = await open();
    pick(bytes);
    expect((await screen.findByRole('alert')).textContent).toMatch(/UTF-16 ou contém caracteres nulos/);
    expect(screen.queryByRole('button', { name: 'Analisar ficheiro' })).toBeNull();
    expect(posts(calls)).toEqual([]);
  });
});
