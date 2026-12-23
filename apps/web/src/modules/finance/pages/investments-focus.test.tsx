// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { InvestmentsPage } from './InvestmentsPage';
import { ME, mockApi, renderWithClient } from '../../../test-utils';
import type { InvestmentAsset, InvestmentPortfolio } from '../../../lib/api';

// Keyboard users open these forms from a button: focus must move into the form (UI-013).
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const institutions = [{ id: 'i1', name: 'Corretora Fictícia', country: 'BR' }];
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

function renderPage() {
  mockApi({
    'GET /finance/investments/portfolios': { body: [portfolio] },
    'GET /finance/investments/institutions': { body: institutions },
    'GET /finance/investments/assets': { body: [asset] },
    'GET /people': { body: [] },
  });
  return renderWithClient(<InvestmentsPage me={ME} />);
}

/** The section of one list, found by its heading id (the page has two «Editar» buttons). */
function section(headingId: string): HTMLElement {
  const section = document.getElementById(headingId)?.closest('section');
  if (!section) throw new Error(`secção ${headingId} não encontrada`);
  return section;
}

describe('investment forms take the focus when opened (UI-013)', () => {
  it('moves the focus to the form title after «Nova carteira»', async () => {
    renderPage();
    const trigger = await screen.findByRole('button', { name: 'Nova carteira' });
    trigger.focus();
    fireEvent.click(trigger);
    const heading = await screen.findByRole('heading', { name: 'Nova carteira', level: 3 });
    await waitFor(() => expect(document.activeElement).toBe(heading));
  });

  it('moves the focus to the form title after «Editar» on a portfolio', async () => {
    renderPage();
    const trigger = await within(await waitForSection('portfolios-title')).findByRole('button', { name: 'Editar' });
    trigger.focus();
    fireEvent.click(trigger);
    const heading = await screen.findByRole('heading', { name: 'Editar carteira', level: 3 });
    await waitFor(() => expect(document.activeElement).toBe(heading));
  });

  it('moves the focus to the form title after «Novo ativo»', async () => {
    renderPage();
    const trigger = await screen.findByRole('button', { name: 'Novo ativo' });
    trigger.focus();
    fireEvent.click(trigger);
    const heading = await screen.findByRole('heading', { name: 'Novo ativo', level: 3 });
    await waitFor(() => expect(document.activeElement).toBe(heading));
  });

  it('moves the focus to the form title after «Editar» on an asset', async () => {
    renderPage();
    const trigger = await within(await waitForSection('assets-title')).findByRole('button', { name: 'Editar' });
    trigger.focus();
    fireEvent.click(trigger);
    const heading = await screen.findByRole('heading', { name: 'Editar ativo', level: 3 });
    await waitFor(() => expect(document.activeElement).toBe(heading));
  });
});

/** Waits until the list section has rendered its rows (the section exists before the data). */
async function waitForSection(headingId: string): Promise<HTMLElement> {
  await waitFor(() => {
    const found = document.getElementById(headingId)?.closest('section');
    if (!found || !within(found).queryByRole('button', { name: 'Editar' })) throw new Error('ainda não carregado');
  });
  return section(headingId);
}
