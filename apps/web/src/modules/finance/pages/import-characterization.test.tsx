// @vitest-environment jsdom
// Characterisation tests: they pin what the import screen does today, so that
// splitting ImportPage into smaller components cannot change it unnoticed.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { ImportPage } from './ImportPage';
import { ME, mockApi, renderWithClient, type FetchCall } from '../../../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ACCOUNT = { id: 'a1', name: 'Conta Teste', kind: 'ASSET', type: 'CHECKING', currency: 'EUR', status: 'ACTIVE' };
const BRL_ACCOUNT = { ...ACCOUNT, id: 'a2', name: 'Conta BRL', currency: 'BRL' };
const CATEGORY = { id: 'c1', parentId: 'root', name: 'Compras', path: 'Casa › Compras', type: 'EXPENSE' };
const GENERIC = 'data;descricao;valor;debito;credito\n15/08/2026;Compra B;-15,79;15,79;\n';
const BRADESCO = 'Data;Histórico;Docto.;Crédito (R$);Débito (R$);Saldo (R$)\n15/08/2026;Compra D;1;;-1,00;10,00\n';

const record = (n: number, verdict: string, extra: Record<string, unknown> = {}) => ({
  id: `r${n}`,
  lineNumber: n,
  date: '2026-08-15',
  amount: '-700.000000',
  currency: 'EUR',
  description: `Renda ${n}`,
  externalId: null,
  verdict,
  duplicateReason: verdict === 'NEW' ? null : { code: 'IMPORT_REASON_SAME_AMOUNT_NEARBY' },
  duplicateOfId: null,
  errors: [],
  suggestedCategoryId: 'c1',
  ...extra,
});

const preview = (overrides: Record<string, unknown> = {}) => ({
  batchId: 'b-1',
  headers: [],
  warnings: [],
  records: [record(2, 'EXACT'), record(3, 'PROBABLE')],
  summary: { total: 2, exactDuplicates: 1, probableDuplicates: 1, withErrors: 0, importable: 0 },
  ...overrides,
});

const BATCH = {
  id: 'h1',
  account: 'Conta Teste',
  format: 'CSV',
  adapter: 'generic',
  status: 'CONFIRMED',
  totalRecords: 5,
  duplicateRecords: 1,
  importedRecords: 4,
  createdAt: '2026-08-15T10:00:00.000Z',
  confirmedAt: '2026-08-15T10:01:00.000Z',
};

const openPage = (routes: Record<string, unknown> = {}) => {
  const calls = mockApi({
    'GET /finance/accounts': { body: [ACCOUNT, BRL_ACCOUNT] },
    'GET /finance/categories/flat': { body: [CATEGORY] },
    'GET /finance/imports': { body: { items: [], nextCursor: null } },
    'GET /finance/cards': { body: [] },
    'POST /finance/imports': { status: 400, body: { title: 'Recusado', status: 400 } },
    ...routes,
  });
  renderWithClient(<ImportPage me={ME} />);
  return calls;
};

const pickAccount = async (id = 'a1', name = 'Conta Teste (EUR)') => {
  await screen.findByRole('option', { name });
  fireEvent.change(screen.getByLabelText('Conta'), { target: { value: id } });
};

const pickFile = (content: string, name = 'extrato.csv') =>
  fireEvent.change(screen.getByLabelText('Ficheiro CSV'), { target: { files: [new File([content], name)] } });

const set = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const posts = (calls: FetchCall[]) => calls.filter((c) => c.method === 'POST' && c.path === '/finance/imports');
const analyse = () => fireEvent.submit(screen.getByRole('button', { name: 'Analisar ficheiro' }).closest('form')!);

describe('import screen: upload step', () => {
  it('shows the heading, the intro that nothing is written before confirming, and the file hint', async () => {
    openPage();
    await screen.findByRole('option', { name: 'Conta Teste (EUR)' });

    expect(screen.getByRole('heading', { name: '1. Escolher conta e ficheiro' })).toBeTruthy();
    expect(screen.getByText('Nada é gravado antes de confirmar.')).toBeTruthy();
    expect(screen.getByText('Até 750 KB. O ficheiro é lido no seu browser antes de ser enviado.')).toBeTruthy();
  });

  it('keeps the file input disabled until an account is chosen', async () => {
    openPage();
    await screen.findByRole('option', { name: 'Conta Teste (EUR)' });
    expect(screen.getByLabelText<HTMLInputElement>('Ficheiro CSV').disabled).toBe(true);

    await pickAccount();
    expect(screen.getByLabelText<HTMLInputElement>('Ficheiro CSV').disabled).toBe(false);
  });

  it('offers only cash and credit card accounts as import targets, with their currency', async () => {
    openPage({
      'GET /finance/accounts': {
        body: [
          ACCOUNT,
          { id: 'x1', name: 'Refeição', kind: 'ASSET', type: 'MEAL_BENEFIT', currency: 'EUR', status: 'ACTIVE' },
          { id: 'x2', name: 'Cartão Teste', kind: 'LIABILITY', type: 'CREDIT_CARD', currency: 'EUR', status: 'ACTIVE' },
          { id: 'x3', name: 'Arquivada', kind: 'ASSET', type: 'CHECKING', currency: 'EUR', status: 'ARCHIVED' },
        ],
      },
    });
    await screen.findByRole('option', { name: 'Conta Teste (EUR)' });
    const names = within(screen.getByLabelText('Conta'))
      .getAllByRole('option')
      .map((o) => o.textContent);
    expect(names).toEqual(['Escolher…', 'Conta Teste (EUR)', 'Cartão Teste (EUR)']);
  });

  it('refuses a file above 750 KB without sending anything', async () => {
    const calls = openPage();
    await pickAccount();
    const big = 'a'.repeat(750_001);
    pickFile(big, 'grande.csv');

    expect(await screen.findByText('Ficheiro demasiado grande. O limite é 750 KB.')).toBeTruthy();
    expect(screen.getByRole('heading', { name: '1. Escolher conta e ficheiro' })).toBeTruthy();
    expect(posts(calls)).toHaveLength(0);
  });
});

describe('import screen: recognised Brazilian statement', () => {
  it('shows the bank, the file name and the destination account, and warns when the account is not BRL', async () => {
    openPage();
    await pickAccount();
    pickFile(BRADESCO, 'bradesco.csv');

    expect(await screen.findByRole('heading', { name: '2. Extrato reconhecido: Bradesco' })).toBeTruthy();
    expect(screen.getByText('bradesco.csv')).toBeTruthy();
    expect(screen.getByLabelText('Conta de destino')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('Este extrato está em BRL e a conta escolhida não.');
  });

  it('sends the server the bank layout (no column mapping of its own) and the original bytes', async () => {
    const calls = openPage();
    await pickAccount();
    pickFile(BRADESCO, 'bradesco.csv');
    await screen.findByRole('heading', { name: '2. Extrato reconhecido: Bradesco' });
    analyse();

    await waitFor(() => expect(posts(calls)).toHaveLength(1));
    const body = posts(calls)[0]!.body as Record<string, unknown>;
    expect(body).toMatchObject({
      accountId: 'a1',
      filename: 'bradesco.csv',
      encoding: 'utf-8',
      mapping: { date: 'Data', description: 'Descrição', dateFormat: 'DMY', decimalSeparator: ',' },
    });
    expect(typeof body.contentBase64).toBe('string');
    expect(body).not.toHaveProperty('content');
  });

  it('switches to the BRL account warning only after the destination account is changed', async () => {
    openPage();
    await pickAccount();
    pickFile(BRADESCO, 'bradesco.csv');
    await screen.findByRole('heading', { name: '2. Extrato reconhecido: Bradesco' });
    expect(screen.getByRole('alert').textContent).toContain('BRL');

    set('Conta de destino', 'a2');
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  });
});

describe('import screen: generic mapping', () => {
  it('sends only the amount column in single-amount mode, and drops the debit and credit it had guessed', async () => {
    const calls = openPage();
    await pickAccount();
    pickFile(GENERIC);
    await screen.findByRole('heading', { name: '2. Indicar o que é cada coluna' });
    fireEvent.click(screen.getByLabelText('Uma coluna com sinal'));
    expect(screen.getByLabelText<HTMLSelectElement>('Valor').value).toBe('valor');

    analyse();
    await waitFor(() => expect(posts(calls)).toHaveLength(1));
    expect(posts(calls)[0]!.body).toMatchObject({
      mapping: { date: 'data', description: 'descricao', amount: 'valor', dateFormat: 'DMY', decimalSeparator: ',' },
    });
    expect((posts(calls)[0]!.body as { mapping: object }).mapping).not.toHaveProperty('debit');
    expect((posts(calls)[0]!.body as { mapping: object }).mapping).not.toHaveProperty('credit');
  });

  it('sends debit and credit, not amount, in split mode, and leaves an empty optional column out', async () => {
    const calls = openPage();
    await pickAccount();
    pickFile(GENERIC);
    await screen.findByRole('heading', { name: '2. Indicar o que é cada coluna' });
    expect(screen.getByLabelText<HTMLInputElement>('Colunas separadas de débito e crédito').checked).toBe(true);
    set('Identificador do banco (opcional)', '');

    analyse();
    await waitFor(() => expect(posts(calls)).toHaveLength(1));
    const mapping = (posts(calls)[0]!.body as { mapping: Record<string, string> }).mapping;
    expect(mapping).toEqual({
      date: 'data',
      description: 'descricao',
      debit: 'debito',
      credit: 'credito',
      dateFormat: 'DMY',
      decimalSeparator: ',',
    });
  });
});

describe('import screen: preview step', () => {
  const openPreviewWith = async (body: Record<string, unknown>) => {
    const calls = openPage({
      'POST /finance/imports': { body },
      'POST /finance/imports/b-1/confirm': { body: { imported: 0, skipped: 0, errors: [], skippedLines: [] } },
    });
    await pickAccount();
    pickFile(GENERIC);
    await screen.findByRole('heading', { name: '2. Indicar o que é cada coluna' });
    analyse();
    await screen.findByRole('heading', { name: '3. Rever antes de gravar' });
    return calls;
  };

  it('shows the four counters with the summary numbers', async () => {
    await openPreviewWith(preview());
    const stat = (label: string) => screen.getByText(label).nextElementSibling!.textContent;

    expect(stat('Linhas lidas')).toBe('2');
    expect(stat('Novas')).toBe('0');
    expect(stat('Duplicados ou possíveis')).toBe('2');
    expect(stat('Com erro')).toBe('0');
  });

  it('shows the recognised bank and the warnings, and says that totals are not movements', async () => {
    await openPreviewWith(
      preview({ detectedBank: { code: 'BB', label: 'Banco do Brasil' }, warnings: [{ code: 'IMPORT_WARNING_BALANCE_SKIPPED' }] }),
    );
    const bankLine = screen.getByText((_, el) => el?.tagName === 'P' && (el.textContent ?? '').startsWith('Banco reconhecido:'));
    expect(bankLine.textContent).toBe(
      'Banco reconhecido: Banco do Brasil. Linhas de saldo, totais e rodapés não são movimentos e ficam de fora.',
    );
    expect(screen.getByText('A conferência de saldos não foi feita porque há linhas recusadas.')).toBeTruthy();
  });

  it('counts the lines that are ticked and says none is selected yet', async () => {
    await openPreviewWith(preview());
    expect(screen.getByRole('status').textContent).toContain('0 de 2 linhas selecionadas.');
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Importar 0 lançamentos' }).disabled).toBe(true);
  });

  it('shows the verdict of each line as Portuguese text in the state column, never a catalog key', async () => {
    await openPreviewWith(preview({ records: [record(1, 'NEW'), record(2, 'EXACT'), record(3, 'PROBABLE')] }));

    expect(screen.getByText('Novo')).toBeTruthy();
    expect(screen.getByText('Duplicado')).toBeTruthy();
    expect(screen.getByText('Talvez duplicado')).toBeTruthy();
    expect(document.body.textContent).not.toContain('verdict.');
  });

  it('pre-selects a new line with a suggested category and confirms it with that category', async () => {
    const calls = await openPreviewWith(
      preview({
        records: [record(2, 'NEW', { duplicateReason: null })],
        summary: { total: 1, exactDuplicates: 0, probableDuplicates: 0, withErrors: 0, importable: 1 },
      }),
    );

    expect(screen.getByRole('status').textContent).toContain('1 de 1 linhas selecionadas.');
    const button = screen.getByRole<HTMLButtonElement>('button', { name: 'Importar 1 lançamentos' });
    expect(button.disabled).toBe(false);
    fireEvent.click(button);

    await waitFor(() => expect(calls.some((c) => c.path === '/finance/imports/b-1/confirm')).toBe(true));
    const confirm = calls.find((c) => c.path === '/finance/imports/b-1/confirm')!;
    expect(confirm.body).toEqual({ selections: [{ recordId: 'r2', categoryId: 'c1' }] });
  });

  it('lists the record errors next to the line', async () => {
    await openPreviewWith(
      preview({
        records: [
          record(2, 'NEW', { errors: [{ code: 'IMPORT_REASON_DATE_INVALID_COLUMN', params: { column: 'data' } }], duplicateReason: null }),
        ],
        summary: { total: 1, exactDuplicates: 0, probableDuplicates: 0, withErrors: 1, importable: 0 },
      }),
    );
    expect(screen.getByText('Data inválida na coluna "data".')).toBeTruthy();
    expect(screen.getByLabelText<HTMLInputElement>('Importar linha 2').disabled).toBe(true);
  });
});

describe('import screen: history', () => {
  it('shows the previous imports with their status and the line button, under its heading', async () => {
    openPage({ 'GET /finance/imports': { body: { items: [BATCH, { ...BATCH, id: 'h2', status: 'DRAFT' }], nextCursor: null } } });
    await screen.findByRole('heading', { name: 'Importações anteriores' });

    expect(screen.getByText('Confirmada')).toBeTruthy();
    expect(screen.getByText('Por confirmar')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /^Ver linhas da importação de / })).toHaveLength(2);
  });

  it('does not show the history section when there are no previous imports', async () => {
    openPage();
    await screen.findByRole('option', { name: 'Conta Teste (EUR)' });
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Importações anteriores' })).toBeNull());
  });

  it('shows the next page button only when the server gives a cursor', async () => {
    openPage({ 'GET /finance/imports': { body: { items: [BATCH], nextCursor: 'c-2' } } });
    expect(await screen.findByRole('button', { name: 'Próxima página →' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: '← Primeira página' })).toBeNull();
  });
});
