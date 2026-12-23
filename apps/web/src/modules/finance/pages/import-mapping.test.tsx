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

const ACCOUNT = { id: 'a1', name: 'Conta Teste', kind: 'ASSET', type: 'CHECKING', currency: 'EUR', status: 'ACTIVE' };

const MILLENNIUM = 'Extrato sintético\nData lançamento;Data valor;Descrição;Montante;Referência\n15/08/2026;15/08/2026;Compra A;-1.00;R1\n';
const GENERIC = 'data;descricao;valor;debito;credito\n15/08/2026;Compra B;-15,79;15,79;\n';
const WITH_ID = 'data;descricao;debito;credito;idbanco\n15/08/2026;Compra C;2,00;;X1\n';
const BRAZIL = 'Data;Histórico;Docto.;Crédito (R$);Débito (R$);Saldo (R$)\n15/08/2026;Compra D;1;;-1,00;10,00\n';

const openPage = () => {
  const calls = mockApi({
    'GET /finance/accounts': { body: [ACCOUNT] },
    'GET /finance/categories/flat': { body: [] },
    'GET /finance/imports': { body: { items: [], nextCursor: null } },
    'GET /finance/cards': { body: [] },
    // The analysis is refused on purpose: the screen stays on the mapping step.
    'POST /finance/imports': { status: 400, body: { title: 'Recusado', status: 400 } },
  });
  renderWithClient(<ImportPage me={ME} />);
  return calls;
};

const choose = async (name: string, content: string) => {
  await screen.findByRole('option', { name: 'Conta Teste (EUR)' });
  fireEvent.change(screen.getByLabelText('Conta'), { target: { value: 'a1' } });
  fireEvent.change(screen.getByLabelText('Ficheiro CSV'), { target: { files: [new File([content], name)] } });
  await screen.findByRole('button', { name: 'Analisar ficheiro' });
};

const restart = () => fireEvent.click(screen.getByRole('button', { name: 'Recomeçar' }));
const set = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const value = (label: string | RegExp) => screen.getByLabelText<HTMLSelectElement>(label).value;
const posts = (calls: FetchCall[]) => calls.filter((c) => c.method === 'POST' && c.path === '/finance/imports');

const sentMapping = async (calls: FetchCall[]) => {
  const before = posts(calls).length;
  fireEvent.submit(screen.getByRole('button', { name: 'Analisar ficheiro' }).closest('form')!);
  await waitFor(() => expect(posts(calls).length).toBe(before + 1));
  return (posts(calls)[before]!.body as { mapping: Record<string, string> }).mapping;
};

describe('statement import: the column mapping belongs to one file', () => {
  it('does not carry the decimal separator or the single amount column of a Millennium file', async () => {
    const calls = openPage();
    await choose('millennium.csv', MILLENNIUM);
    expect(value('Separador decimal')).toBe('.');
    restart();
    await choose('generic.csv', GENERIC);

    expect(value('Separador decimal')).toBe(',');
    expect(screen.getByLabelText<HTMLInputElement>('Colunas separadas de débito e crédito').checked).toBe(true);
    const mapping = await sentMapping(calls);
    expect(mapping).toEqual({
      date: 'data',
      description: 'descricao',
      debit: 'debito',
      credit: 'credito',
      dateFormat: 'DMY',
      decimalSeparator: ',',
    });
  });

  it('does not carry a chosen date format or decimal separator', async () => {
    const calls = openPage();
    await choose('one.csv', GENERIC);
    set('Formato da data', 'MDY');
    set('Separador decimal', '.');
    restart();
    await choose('two.csv', GENERIC);

    expect(value('Formato da data')).toBe('DMY');
    expect(value('Separador decimal')).toBe(',');
    expect(await sentMapping(calls)).toMatchObject({ dateFormat: 'DMY', decimalSeparator: ',' });
  });

  it('does not keep sending the identifier column of the previous file', async () => {
    const calls = openPage();
    await choose('with-id.csv', WITH_ID);
    set(/Identificador do banco/, 'idbanco');
    restart();
    await choose('without-id.csv', GENERIC);

    expect(value(/Identificador do banco/)).toBe('');
    expect(await sentMapping(calls)).not.toHaveProperty('externalId');
  });

  it('does not send the previous mapping with a recognised Brazilian statement', async () => {
    const calls = openPage();
    await choose('with-id.csv', WITH_ID);
    set(/Identificador do banco/, 'idbanco');
    set('Formato da data', 'MDY');
    restart();
    await choose('bradesco.csv', BRAZIL);

    const mapping = await sentMapping(calls);
    expect(mapping).not.toHaveProperty('externalId');
    expect(mapping).toMatchObject({ dateFormat: 'DMY', decimalSeparator: ',' });
  });
});

describe('benefit card import: the column mapping belongs to one file', () => {
  it('does not carry the date format or decimal separator to the next file', async () => {
    mockApi({ 'GET /finance/categories/flat': { body: [] } });
    const card = { id: 'b1', name: 'Refeição Teste', currency: 'EUR' } as BenefitCard;
    renderWithClient(<BenefitImport me={ME} card={card} movements={[]} onClose={() => {}} />);
    const pick = (name: string, header: string) =>
      fireEvent.change(screen.getByLabelText('Ficheiro CSV'), { target: { files: [new File([`${header}\n`], name)] } });

    pick('one.csv', 'data;descricao;valor');
    await screen.findByLabelText('Formato da data');
    set('Formato da data', 'MDY');
    set('Separador decimal', '.');
    pick('two.csv', 'data;lancamento;montante');
    await screen.findAllByRole('option', { name: 'montante' });

    expect(value('Formato da data')).toBe('DMY');
    expect(value('Separador decimal')).toBe(',');
  });
});
