// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { SessionsSection } from './SessionsSection';
import { mockApi, renderWithDataRouter } from '../../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const LIST = [
  {
    id: 'sessao-atual',
    device: { browser: 'chrome', os: 'macos' },
    createdAt: '2026-12-01T10:00:00.000Z',
    lastSeenAt: '2026-12-25T11:00:00.000Z',
    current: true,
  },
  {
    id: 'sessao-telemovel',
    device: { browser: 'safari', os: 'ios' },
    createdAt: '2026-12-10T10:00:00.000Z',
    lastSeenAt: '2026-12-24T08:00:00.000Z',
    current: false,
  },
];

describe('SessionsSection (D-10)', () => {
  it('lists one row per device, names the current one, and shows no address or user agent', async () => {
    mockApi({ 'GET /auth/sessions': { body: LIST } });
    renderWithDataRouter(<SessionsSection />);

    expect(await screen.findByText(/Chrome/)).toBeTruthy();
    expect(screen.getByText(/Safari/)).toBeTruthy();
    expect(screen.getByText('Esta sessão')).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/Mozilla|ipAddress|tokenHash/);
  });

  it('shows when each session started and was last used as a date and time a person reads', async () => {
    mockApi({ 'GET /auth/sessions': { body: LIST } });
    renderWithDataRouter(<SessionsSection />);

    expect(await screen.findByText(/^Iniciada em 01\/12\/26, \d{2}:\d{2}$/)).toBeTruthy();
    expect(screen.getByText(/^Último uso: 25\/12\/26, \d{2}:\d{2}$/)).toBeTruthy();
  });

  it('ends another device at once, sending the explicit "not current" flag', async () => {
    const calls = mockApi({
      'GET /auth/sessions': { body: LIST },
      'POST /auth/sessions/sessao-telemovel/revoke': { status: 204, body: undefined },
    });
    renderWithDataRouter(<SessionsSection />);

    fireEvent.click(await screen.findByRole('button', { name: 'Terminar sessão' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    const post = calls.find((c) => c.method === 'POST');
    expect(post?.path).toBe('/auth/sessions/sessao-telemovel/revoke');
    expect(post?.body).toEqual({ confirmCurrent: false });
  });

  it('does not end the current session until the person confirms it', async () => {
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign });
    const calls = mockApi({
      'GET /auth/sessions': { body: LIST },
      'POST /auth/sessions/sessao-atual/revoke': { status: 204, body: undefined },
    });
    renderWithDataRouter(<SessionsSection />);

    fireEvent.click(await screen.findByRole('button', { name: 'Terminar esta sessão' }));
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
    expect(screen.getByText(/Vai sair deste dispositivo/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('/'));
    const post = calls.find((c) => c.method === 'POST');
    expect(post?.body).toEqual({ confirmCurrent: true });
  });

  it('a cancelled confirmation sends nothing', async () => {
    const calls = mockApi({ 'GET /auth/sessions': { body: LIST } });
    renderWithDataRouter(<SessionsSection />);

    fireEvent.click(await screen.findByRole('button', { name: 'Terminar esta sessão' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByText(/Vai sair deste dispositivo/)).toBeNull();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });
});
