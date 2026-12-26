// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { InvestmentsPage } from './InvestmentsPage';
import { ME, mockApi, renderWithClient } from '../../../test-utils';
import type { InvestmentAsset, InvestmentPortfolio } from '../../../lib/api';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const institutions = [{ id: 'i1', name: 'Corretora Fictícia', country: 'BR' }];
const people = [{ id: 'p1', displayName: 'Pessoa Fictícia', relationship: null, isActive: true, hasLogin: false, isMe: true, role: null }];

const portfolioActive: InvestmentPortfolio = {
  id: 'pf1',
  name: 'Carteira Principal',
  currency: 'BRL',
  status: 'ACTIVE',
  holderPersonId: null,
  institution: { id: 'i1', name: 'Corretora Fictícia' },
};
const portfolioArchived: InvestmentPortfolio = {
  id: 'pf2',
  name: 'Carteira Antiga',
  currency: 'BRL',
  status: 'ARCHIVED',
  holderPersonId: null,
  institution: null,
};

const assetAcao: InvestmentAsset = {
  id: 'a1',
  assetClass: 'ACAO',
  code: 'PETR4',
  name: 'Petrobras Fictícia',
  currency: 'BRL',
  issuer: null,
  maturityDate: null,
  indexer: null,
  rateNote: null,
  status: 'ACTIVE',
};
const assetCdb: InvestmentAsset = {
  id: 'a2',
  assetClass: 'CDB',
  code: null,
  name: 'CDB Fictício',
  currency: 'BRL',
  issuer: 'Banco Fictício',
  maturityDate: '2030-01-15T00:00:00.000Z',
  indexer: 'CDI',
  rateNote: '102% do CDI',
  status: 'ACTIVE',
};
const assetFundoArquivado: InvestmentAsset = {
  id: 'a3',
  assetClass: 'FUNDO',
  code: null,
  name: 'Fundo Antigo',
  currency: 'BRL',
  issuer: null,
  maturityDate: null,
  indexer: null,
  rateNote: null,
  status: 'ARCHIVED',
};

function routes(over: Record<string, unknown> = {}) {
  return {
    'GET /finance/investments/portfolios': { body: [portfolioActive] },
    'GET /finance/investments/institutions': { body: institutions },
    'GET /finance/investments/assets': { body: [assetAcao, assetCdb] },
    'GET /people': { body: people },
    ...over,
  };
}

function renderPage() {
  return renderWithClient(<InvestmentsPage me={ME} />);
}

/** O seletor de classe do formulário (não o filtro da lista, que também se chama «Classe»). */
function assetClassField() {
  const form = screen.getByRole('heading', { level: 3, name: /Novo ativo|Editar ativo/ }).closest('form');
  if (!form) throw new Error('formulário de ativo não encontrado');
  return within(form).getByLabelText<HTMLSelectElement>('Classe', { exact: true });
}

describe('carteiras', () => {
  it('sem carteiras, diz isso e sugere uma por corretora ou banco', async () => {
    mockApi(routes({ 'GET /finance/investments/portfolios': { body: [] }, 'GET /finance/investments/assets': { body: [] } }));
    renderPage();

    expect(await screen.findByText('Ainda não há carteiras.')).toBeTruthy();
    expect(screen.getByText(/Crie uma carteira para cada corretora/)).toBeTruthy();
  });

  it('carteiras em cache continuam visíveis, mas avisam quando a atualização falha (#135)', async () => {
    let fail = false;
    mockApi({
      ...routes(),
      'GET /finance/investments/portfolios': () =>
        fail ? { status: 500, body: { title: 'Erro interno', status: 500 } } : { body: [portfolioActive] },
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <InvestmentsPage me={ME} />
      </QueryClientProvider>,
    );

    expect(await screen.findByText('Carteira Principal')).toBeTruthy();
    expect(screen.queryByText(/não foi possível atualizá-los/)).toBeNull();

    fail = true;
    await act(() => client.refetchQueries({ queryKey: ['investments', 'portfolios'] }));

    expect(await screen.findByText(/não foi possível atualizá-los/)).toBeTruthy();
    expect(screen.getByText('Carteira Principal')).toBeTruthy();
  });

  it('ativos em cache avisam quando a atualização falha (#135)', async () => {
    let fail = false;
    mockApi({
      ...routes(),
      'GET /finance/investments/assets': () =>
        fail ? { status: 500, body: { title: 'Erro interno', status: 500 } } : { body: [assetAcao] },
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <InvestmentsPage me={ME} />
      </QueryClientProvider>,
    );

    expect(await screen.findByText('Petrobras Fictícia')).toBeTruthy();
    expect(screen.queryByText(/não foi possível atualizá-los/)).toBeNull();

    fail = true;
    await act(() => client.refetchQueries({ queryKey: ['investments', 'assets'] }));

    expect(await screen.findByText(/não foi possível atualizá-los/)).toBeTruthy();
    expect(screen.getByText('Petrobras Fictícia')).toBeTruthy();
  });

  it('as arquivadas ficam escondidas até marcar «Mostrar arquivadas», e o rótulo concorda com o género (feminino)', async () => {
    mockApi(routes({ 'GET /finance/investments/portfolios': { body: [portfolioActive, portfolioArchived] } }));
    renderPage();

    expect(await screen.findByText('Carteira Principal')).toBeTruthy();
    expect(screen.queryByText('Carteira Antiga')).toBeNull();

    fireEvent.click(screen.getByLabelText(/Mostrar arquivadas/));
    expect(await screen.findByText('Carteira Antiga')).toBeTruthy();
    expect(screen.getByText('Arquivada')).toBeTruthy();
  });

  it('o nome é obrigatório, e o formulário só envia o que foi preenchido', async () => {
    const calls = mockApi({ ...routes(), 'POST /finance/investments/portfolios': { status: 201, body: portfolioActive } });
    renderPage();

    await screen.findByText('Carteira Principal');
    fireEvent.click(screen.getByRole('button', { name: 'Nova carteira' }));
    const submit = screen.getByRole<HTMLButtonElement>('button', { name: 'Guardar' });
    expect(submit.disabled).toBe(true);

    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: '   ' } });
    expect(submit.disabled).toBe(true);

    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: '  Reserva Fictícia ' } });
    fireEvent.click(submit);

    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ name: 'Reserva Fictícia' });
  });

  it('com instituição e titular escolhidos, envia-os; a moeda não é enviada (é sempre BRL)', async () => {
    const calls = mockApi({ ...routes(), 'POST /finance/investments/portfolios': { status: 201, body: portfolioActive } });
    renderPage();

    await screen.findByText('Carteira Principal');
    fireEvent.click(screen.getByRole('button', { name: 'Nova carteira' }));
    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'Carteira Nova' } });
    fireEvent.change(screen.getByLabelText('Instituição (opcional)'), { target: { value: 'i1' } });
    await screen.findByRole('option', { name: 'Pessoa Fictícia' });
    fireEvent.change(screen.getByLabelText('Titular'), { target: { value: 'p1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    const body = calls.find((c) => c.method === 'POST')?.body as Record<string, unknown>;
    expect(body).toEqual({ name: 'Carteira Nova', institutionId: 'i1', holderPersonId: 'p1' });
    expect(body).not.toHaveProperty('currency');
  });

  it('editar: limpar a instituição envia null; sem mexer no titular, não o envia', async () => {
    const calls = mockApi({ ...routes(), 'PATCH /finance/investments/portfolios/pf1': { body: portfolioActive } });
    renderPage();

    const portfolioRow = (await screen.findByText('Carteira Principal')).closest('tr') as HTMLElement;
    fireEvent.click(within(portfolioRow).getByRole('button', { name: 'Editar' }));
    expect(screen.getByRole('heading', { name: 'Editar carteira' })).toBeTruthy();
    expect(screen.getByLabelText<HTMLInputElement | HTMLSelectElement>('Nome').value).toBe('Carteira Principal');

    fireEvent.change(screen.getByLabelText('Instituição (opcional)'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH')).toBe(true));
    expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ name: 'Carteira Principal', institutionId: null });
  });

  it('arquivar pede confirmação; «Voltar» não arquiva', async () => {
    const calls = mockApi({ ...routes(), 'POST /finance/investments/portfolios/pf1/archive': { body: {} } });
    renderPage();

    const portfolioRow = (await screen.findByText('Carteira Principal')).closest('tr') as HTMLElement;
    fireEvent.click(within(portfolioRow).getByRole('button', { name: 'Arquivar' }));
    expect(screen.getByText(/O histórico mantém-se/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Voltar' }));
    expect(calls.some((c) => c.method === 'POST')).toBe(false);

    fireEvent.click(within(portfolioRow).getByRole('button', { name: 'Arquivar' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Arquivar' }));
    await waitFor(() => expect(calls.some((c) => c.path === '/finance/investments/portfolios/pf1/archive')).toBe(true));
  });

  // WEB-07-01: only refusals of the server were shown.
  it('sem ligação, criar e arquivar dizem que falharam', async () => {
    mockApi({
      ...routes(),
      'POST /finance/investments/portfolios': () => Promise.reject(new TypeError('Failed to fetch')),
      'POST /finance/investments/portfolios/pf1/archive': () => Promise.reject(new TypeError('Failed to fetch')),
    });
    renderPage();

    const portfolioRow = (await screen.findByText('Carteira Principal')).closest('tr') as HTMLElement;
    fireEvent.click(within(portfolioRow).getByRole('button', { name: 'Arquivar' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Arquivar' }));
    expect((await within(portfolioRow).findByRole('alert')).textContent).toMatch(/contactar o servidor/);

    fireEvent.click(screen.getByRole('button', { name: 'Nova carteira' }));
    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'Carteira nova' } });
    const form = screen.getByLabelText('Nome').closest('form') as HTMLElement;
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    expect((await within(form).findByRole('alert')).textContent).toMatch(/contactar o servidor/);
  });

  it('a recusa da API ao criar aparece no formulário', async () => {
    mockApi({
      ...routes(),
      'POST /finance/investments/portfolios': {
        status: 409,
        body: { type: 'x', title: 'Duplicada', status: 409, detail: 'Já existe uma carteira com este nome' },
      },
    });
    renderPage();

    await screen.findByText('Carteira Principal');
    fireEvent.click(screen.getByRole('button', { name: 'Nova carteira' }));
    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'Carteira Principal' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

    expect(await screen.findByText('Já existe uma carteira com este nome')).toBeTruthy();
  });
});

describe('ativos', () => {
  it('com todas as carteiras arquivadas, diz isso e não que ainda não há carteiras', async () => {
    mockApi(
      routes({ 'GET /finance/investments/portfolios': { body: [portfolioArchived] }, 'GET /finance/investments/assets': { body: [] } }),
    );
    renderPage();

    expect(await screen.findByText('Todas as carteiras estão arquivadas.')).toBeTruthy();
    expect(screen.queryByText('Ainda não há carteiras.')).toBeNull();
  });

  it('com todos os ativos arquivados, diz isso e não que ainda não há ativos', async () => {
    mockApi(routes({ 'GET /finance/investments/assets': { body: [{ ...assetAcao, status: 'ARCHIVED' }] } }));
    renderPage();

    expect(await screen.findByText('Todos os ativos estão arquivados.')).toBeTruthy();
    expect(screen.queryByText('Ainda não há ativos.')).toBeNull();
  });

  it('o formulário de carteira espera pela lista de instituições, para não oferecer uma escolha vazia', async () => {
    let answer: (value: { body: unknown }) => void = () => undefined;
    mockApi(routes({ 'GET /finance/investments/institutions': () => new Promise<{ body: unknown }>((resolve) => (answer = resolve)) }));
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Nova carteira' }));
    expect(screen.queryByLabelText('Nome')).toBeNull();
    expect(screen.getAllByText('A carregar…').length).toBeGreaterThan(0);

    answer({ body: institutions });
    expect(await screen.findByLabelText('Nome')).toBeTruthy();
  });

  it('sem ativos, sugere as classes que se podem cadastrar', async () => {
    mockApi(routes({ 'GET /finance/investments/assets': { body: [] } }));
    renderPage();

    expect(await screen.findByText('Ainda não há ativos.')).toBeTruthy();
    expect(screen.getByText(/Cadastre ações, FIIs, ETFs, Tesouro Direto/)).toBeTruthy();
  });

  it('o filtro por classe mostra só essa classe', async () => {
    mockApi(routes());
    renderPage();

    await screen.findByText('Petrobras Fictícia');
    fireEvent.change(screen.getByLabelText('Classe'), { target: { value: 'CDB' } });
    expect(screen.queryByText('Petrobras Fictícia')).toBeNull();
    expect(screen.getByText('CDB Fictício')).toBeTruthy();
  });

  it('a data de vencimento aparece em formato local e a taxa é só texto', async () => {
    mockApi(routes());
    renderPage();

    expect(await screen.findByText('15/01/2030')).toBeTruthy();
    expect(screen.getByText('CDI · 102% do CDI')).toBeTruthy();
  });

  it('um ativo de bolsa exige o código (ticker) e não mostra campos de renda fixa', async () => {
    mockApi(routes({ 'POST /finance/investments/assets': { status: 201, body: assetAcao } }));
    renderPage();

    await screen.findByText('Petrobras Fictícia');
    fireEvent.click(screen.getByRole('button', { name: 'Novo ativo' }));
    expect(screen.getByLabelText('Código (ticker)')).toBeTruthy();
    expect(screen.getByLabelText<HTMLInputElement | HTMLSelectElement>('Código (ticker)').required).toBe(true);
    expect(screen.queryByLabelText('Emissor')).toBeNull();
    expect(screen.queryByLabelText('Vencimento')).toBeNull();
  });

  it('criar ação envia classe, código e nome, sem campos de renda fixa', async () => {
    const calls = mockApi(routes({ 'POST /finance/investments/assets': { status: 201, body: assetAcao } }));
    renderPage();

    await screen.findByText('Petrobras Fictícia');
    fireEvent.click(screen.getByRole('button', { name: 'Novo ativo' }));
    fireEvent.change(screen.getByLabelText('Código (ticker)'), { target: { value: 'VALE3' } });
    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'Vale Fictícia' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ assetClass: 'ACAO', name: 'Vale Fictícia', code: 'VALE3' });
  });

  it('renda fixa: mostra emissor, vencimento, indexador e taxa, e envia-os; o código é opcional', async () => {
    const calls = mockApi(routes({ 'POST /finance/investments/assets': { status: 201, body: assetCdb } }));
    renderPage();

    await screen.findByText('Petrobras Fictícia');
    fireEvent.click(screen.getByRole('button', { name: 'Novo ativo' }));
    fireEvent.change(assetClassField(), { target: { value: 'CDB' } });
    expect(screen.getByLabelText('Código (opcional)')).toBeTruthy();
    expect(screen.getByLabelText<HTMLInputElement | HTMLSelectElement>('Código (opcional)').required).toBe(false);

    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'CDB Novo' } });
    fireEvent.change(screen.getByLabelText('Emissor'), { target: { value: 'Banco Fictício' } });
    fireEvent.change(screen.getByLabelText('Vencimento'), { target: { value: '2031-06-30' } });
    fireEvent.change(screen.getByLabelText('Indexador (texto)'), { target: { value: 'CDI' } });
    fireEvent.change(screen.getByLabelText('Nota sobre a taxa (texto)'), { target: { value: '100% do CDI' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({
      assetClass: 'CDB',
      name: 'CDB Novo',
      issuer: 'Banco Fictício',
      maturityDate: '2031-06-30',
      indexer: 'CDI',
      rateNote: '100% do CDI',
    });
  });

  it('editar: classe e código ficam bloqueados; limpar um campo de renda fixa envia null', async () => {
    const calls = mockApi(routes({ 'PATCH /finance/investments/assets/a2': { body: assetCdb } }));
    renderPage();

    await screen.findByText('CDB Fictício');
    const row = screen.getByText('CDB Fictício').closest('tr') as HTMLElement;
    fireEvent.click(within(row).getByRole('button', { name: 'Editar' }));

    expect(assetClassField().disabled).toBe(true);
    expect(screen.getByLabelText<HTMLInputElement | HTMLSelectElement>('Código (opcional)').disabled).toBe(true);

    fireEvent.change(screen.getByLabelText('Indexador (texto)'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH')).toBe(true));
    expect(calls.find((c) => c.method === 'PATCH')?.body).toMatchObject({
      name: 'CDB Fictício',
      issuer: 'Banco Fictício',
      maturityDate: '2030-01-15',
      indexer: null,
      rateNote: '102% do CDI',
    });
  });

  it('arquivado concorda com o género masculino e pode ser reativado', async () => {
    const calls = mockApi(
      routes({
        'GET /finance/investments/assets': { body: [assetAcao, assetFundoArquivado] },
        'POST /finance/investments/assets/a3/reactivate': { body: {} },
      }),
    );
    renderPage();

    await screen.findByText('Petrobras Fictícia');
    fireEvent.click(screen.getByLabelText(/Mostrar arquivados/));
    expect(await screen.findByText('Arquivado')).toBeTruthy();

    const row = screen.getByText('Fundo Antigo').closest('tr') as HTMLElement;
    fireEvent.click(within(row).getByRole('button', { name: 'Reativar' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Reativar' }));
    await waitFor(() => expect(calls.some((c) => c.path === '/finance/investments/assets/a3/reactivate')).toBe(true));
  });
});
