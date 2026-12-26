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
const CSV = 'data;descricao;debito;credito;idbanco\n15/08/2026;Compra;2,00;;X1\n';
const PREVIEW = {
  batchId: 'b-1',
  headers: [],
  warnings: [],
  records: [],
  summary: { total: 0, exactDuplicates: 0, probableDuplicates: 0, withErrors: 0, importable: 0 },
};
const ROUTES = {
  'GET /finance/accounts': { body: [ACCOUNT] },
  'GET /finance/categories/flat': { body: [] },
  'GET /finance/imports': { body: { items: [], nextCursor: null } },
  'GET /finance/cards': { body: [] },
  'POST /finance/imports': { status: 400, body: { title: 'Recusado', status: 400, detail: 'Ficheiro recusado.' } },
};

const openPage = () => {
  const calls = mockApi(ROUTES);
  renderWithClient(<ImportPage me={ME} />);
  return calls;
};
const pick = (content: string, name = 'a.csv') =>
  fireEvent.change(screen.getByLabelText('Ficheiro CSV'), { target: { files: [new File([content], name)] } });
const choose = async (content = CSV) => {
  await screen.findByRole('option', { name: 'Conta Teste (EUR)' });
  fireEvent.change(screen.getByLabelText('Conta'), { target: { value: 'a1' } });
  pick(content);
  await screen.findByRole('button', { name: 'Analisar ficheiro' });
};
const submit = (name = 'Analisar ficheiro') => fireEvent.submit(screen.getByRole('button', { name }).closest('form')!);
const set = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const restart = () => fireEvent.click(screen.getByRole('button', { name: 'Recomeçar' }));
const posts = (calls: FetchCall[]) => calls.filter((c) => c.method === 'POST');

/** Holds back the analysis response until the test lets it through. */
const holdAnalysis = () => {
  const answered = globalThis.fetch;
  let release = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  let delivered = false;
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (init?.method !== 'POST') return answered(url, init);
    await gate;
    delivered = true;
    return new Response(JSON.stringify(PREVIEW));
  });
  return async () => {
    release();
    await waitFor(() => expect(delivered).toBe(true));
    await new Promise((resolve) => setTimeout(resolve, 20));
  };
};

describe('statement import: restarting and refused files (IMP-022)', () => {
  it('never sends an empty optional column after "Nenhuma" is chosen again', async () => {
    const calls = openPage();
    await choose();
    for (const label of [/Identificador do banco/, 'Débito (saídas)', 'Crédito (entradas)']) set(label, 'idbanco');
    set(/Identificador do banco/, '');
    set('Crédito (entradas)', '');
    submit();
    await waitFor(() => expect(posts(calls).length).toBe(1));
    const { mapping } = posts(calls)[0]!.body as { mapping: Record<string, string> };
    expect(Object.values(mapping)).not.toContain('');
    expect(mapping).not.toHaveProperty('externalId');
    expect(mapping).not.toHaveProperty('credit');
    expect(mapping.debit).toBe('idbanco');
  });

  it('clears the previous refusal on restart, and the next file can be analysed', async () => {
    const calls = openPage();
    await choose();
    submit();
    await screen.findByText('Ficheiro recusado.');
    restart();
    await waitFor(() => expect(screen.queryByText('Ficheiro recusado.')).toBeNull());
    await choose();
    expect(screen.queryByText('Ficheiro recusado.')).toBeNull();
    submit();
    await waitFor(() => expect(posts(calls).length).toBe(2));
  });

  it('empties the file field of a file it cannot use, so the same name can be chosen again', async () => {
    openPage();
    await screen.findByRole('option', { name: 'Conta Teste (EUR)' });
    set('Conta', 'a1');
    const input = screen.getByLabelText<HTMLInputElement>('Ficheiro CSV');
    const cleared = vi.fn();
    Object.defineProperty(input, 'value', { configurable: true, get: () => '', set: cleared });
    pick('uma-coluna\n1\n');
    await screen.findByText('Não foi possível reconhecer colunas neste ficheiro.');
    expect(cleared).toHaveBeenCalledWith('');
  });

  it('says so when the file cannot be read, and clears the chosen file', async () => {
    openPage();
    await screen.findByRole('option', { name: 'Conta Teste (EUR)' });
    set('Conta', 'a1');
    const input = screen.getByLabelText<HTMLInputElement>('Ficheiro CSV');
    const cleared = vi.fn();
    Object.defineProperty(input, 'value', { configurable: true, get: () => '', set: cleared });
    vi.stubGlobal(
      'FileReader',
      class {
        onerror: (() => void) | null = null;
        readAsArrayBuffer() {
          queueMicrotask(() => this.onerror?.());
        }
      },
    );
    pick(CSV);
    await screen.findByText('Não foi possível ler o ficheiro.');
    expect(cleared).toHaveBeenCalledWith('');
  });

  it('ignores an analysis that answers after "Recomeçar"', async () => {
    openPage();
    await choose();
    const release = holdAnalysis();
    submit();
    await screen.findByRole('button', { name: 'A analisar…' });
    restart();
    await release();
    expect(screen.queryByText('3. Rever antes de gravar')).toBeNull();
    expect(screen.getByLabelText('Ficheiro CSV')).toBeTruthy();
  });
});

describe('benefit card import: new and unreadable files (IMP-022)', () => {
  const open = () => {
    mockApi(ROUTES);
    const card = { id: 'b1', name: 'Refeição Teste', currency: 'EUR' } as BenefitCard;
    renderWithClient(<BenefitImport me={ME} card={card} movements={[]} onClose={() => {}} />);
  };
  const HEADER = 'data;descricao;valor\n';
  const chooseBenefit = async () => {
    pick(HEADER);
    await screen.findByLabelText('Formato da data');
  };

  it('clears the previous refusal when another file is chosen', async () => {
    open();
    await chooseBenefit();
    submit('Pré-visualizar');
    await screen.findByText('Ficheiro recusado.');
    pick(HEADER, 'b.csv');
    await waitFor(() => expect(screen.queryByText('Ficheiro recusado.')).toBeNull());
  });

  it('ignores the analysis of a file that was replaced meanwhile', async () => {
    open();
    await chooseBenefit();
    const release = holdAnalysis();
    submit('Pré-visualizar');
    // The button keeps its own text while busy; it is the disabled state that shows the analysis runs.
    await waitFor(() => expect(screen.getByRole('button', { name: 'Pré-visualizar' }).hasAttribute('disabled')).toBe(true));
    pick(HEADER, 'b.csv');
    await new Promise((resolve) => setTimeout(resolve, 20));
    await release();
    expect(screen.queryByText('Confirmar importação')).toBeNull();
  });

  it('clears the chosen file and says so when a file cannot be read', async () => {
    open();
    await chooseBenefit();
    const broken = new File([HEADER], 'c.csv');
    broken.arrayBuffer = () => Promise.reject(new Error('unreadable'));
    fireEvent.change(screen.getByLabelText('Ficheiro CSV'), { target: { files: [broken] } });
    await screen.findByText('Não foi possível ler o ficheiro.');
    expect(screen.queryByLabelText('Formato da data')).toBeNull();
  });
});
