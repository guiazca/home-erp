// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen } from '@testing-library/react';
import { InvestmentsPage } from './InvestmentsPage';
import { ME, mockApi, renderWithClient } from '../../../test-utils';
import type { InvestmentAsset, InvestmentPortfolio, Me } from '../../../lib/api';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const READER: Me = { ...ME, role: 'VIEWER', readOnly: true };

const portfolio: InvestmentPortfolio = {
  id: 'pf1',
  name: 'Carteira Principal',
  currency: 'BRL',
  status: 'ACTIVE',
  holderPersonId: null,
  institution: { id: 'i1', name: 'Corretora Fictícia' },
};
const asset: InvestmentAsset = {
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

const open = (me: Me) => {
  mockApi({
    'GET /finance/investments/portfolios': { body: [portfolio] },
    'GET /finance/investments/institutions': { body: [{ id: 'i1', name: 'Corretora Fictícia' }] },
    'GET /finance/investments/assets': { body: [asset] },
    'GET /people': { body: [] },
  });
  renderWithClient(<InvestmentsPage me={me} />);
};

describe('investments screen for a read-only member (UI-RO-01, #152)', () => {
  it('shows portfolios and assets but no create, edit or archive actions', async () => {
    open(READER);
    expect(await screen.findByText(/Carteira Principal/)).toBeTruthy();
    expect(await screen.findByText(/Petrobras Fictícia/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Nova carteira' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Novo ativo' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Editar' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Arquivar' })).toBeNull();
  });

  it('a member with write access still sees the actions', async () => {
    open(ME);
    expect(await screen.findByText(/Carteira Principal/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Nova carteira' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Novo ativo' })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Editar' }).length).toBeGreaterThan(0);
  });
});
