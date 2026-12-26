// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider, createMemoryRouter } from 'react-router-dom';
import { render } from '@testing-library/react';
import { OAuthConsentPage } from './OAuthConsentPage';
import { mockApi } from '../../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const QUERY = 'client_id=c1&redirect_uri=https%3A%2F%2Fclaude.ai%2Fapi%2Fmcp%2Fauth_callback&response_type=code';

function renderAt(search = `?${QUERY}`) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const router = createMemoryRouter([{ path: '/oauth/consent', element: <OAuthConsentPage /> }], {
    initialEntries: [`/oauth/consent${search}`],
  });
  return render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

describe('OAuthConsentPage (ADR-0051)', () => {
  it('shows the client and the read-only scope, and sends the owner decision with the request parameters', async () => {
    const calls = mockApi({
      [`GET /oauth/authorization-request?${QUERY}`]: {
        body: { clientName: 'Cliente sintético', scope: 'home-erp:read', householdName: 'Casa Sintética' },
      },
      'POST /oauth/authorization-request/decision': { body: { redirectTo: 'https://claude.ai/cb?code=x' } },
    });
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign });

    renderAt();
    expect(await screen.findByText(/Cliente sintético/)).toBeTruthy();
    expect(screen.getByText(/Casa Sintética/)).toBeTruthy();
    expect(screen.getByText(/Não cria, altera nem apaga nada/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Autorizar' }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://claude.ai/cb?code=x'));
    const post = calls.find((c) => c.method === 'POST');
    expect(post?.body).toMatchObject({ client_id: 'c1', decision: 'approve' });
  });

  it('a denial is sent as a decision and never shows a scope it does not grant', async () => {
    const calls = mockApi({
      [`GET /oauth/authorization-request?${QUERY}`]: { body: { clientName: 'Cliente sintético', scope: 'home-erp:read' } },
      'POST /oauth/authorization-request/decision': { body: { redirectTo: 'https://claude.ai/cb?error=access_denied' } },
    });
    vi.stubGlobal('location', { ...window.location, assign: vi.fn() });
    renderAt();
    fireEvent.click(await screen.findByRole('button', { name: 'Recusar' }));
    await waitFor(() =>
      expect(calls.some((c) => c.method === 'POST' && (c.body as { decision?: string })?.decision === 'deny')).toBe(true),
    );
  });

  it('asks for a session when the owner is not signed in, and offers no decision', async () => {
    mockApi({ [`GET /oauth/authorization-request?${QUERY}`]: { status: 401, body: { title: 'Sessão necessária', status: 401 } } });
    renderAt();
    expect(await screen.findByText(/Inicie sessão no Home ERP/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Autorizar' })).toBeNull();
  });

  it('WEB-13-04: a scope the screen does not describe is refused, never shown as read-only', async () => {
    mockApi({
      [`GET /oauth/authorization-request?${QUERY}`]: {
        body: { clientName: 'Cliente sintético', scope: 'home-erp:write', householdName: 'Casa Sintética' },
      },
    });
    renderAt();
    expect(await screen.findByText(/Este pedido de autorização não é válido/)).toBeTruthy();
    expect(screen.queryByText(/Não cria, altera nem apaga nada/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Autorizar' })).toBeNull();
  });

  it('WEB-13-04: the scope shown is the one the server sent', async () => {
    mockApi({
      [`GET /oauth/authorization-request?${QUERY}`]: {
        body: { clientName: 'Cliente sintético', scope: 'home-erp:read', householdName: 'Casa Sintética' },
      },
    });
    renderAt();
    expect(await screen.findByText(/home-erp:read/)).toBeTruthy();
  });
});
