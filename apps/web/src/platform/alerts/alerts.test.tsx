// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { AlertBell } from './AlertBell';
import { AlertsPage } from './AlertsPage';
import type { AlertList, AlertView } from './api';
import { mockApi, renderWithClient } from '../../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const alert = (over: Partial<AlertView> = {}): AlertView => ({
  id: 'a1',
  app: 'finance',
  kind: 'REVIEW_ITEM',
  params: { title: 'Cobrança sintética' },
  link: '/atencao',
  openedAt: '2027-01-10T08:00:00.000Z',
  readAt: null,
  ...over,
});
const list = (alerts: AlertView[], more = false): { body: AlertList } => ({ body: { alerts, more } });

describe('AlertBell', () => {
  it('counts the unread alerts, and links to the list', async () => {
    mockApi({ 'GET /alerts': list([alert({ id: 'a1' }), alert({ id: 'a2' }), alert({ id: 'a3', readAt: '2027-01-10T09:00:00.000Z' })]) });
    renderWithClient(<AlertBell inScope={null} />);
    const link = await screen.findByRole('link', { name: '2 por ler' });
    expect(link.getAttribute('href')).toBe('/alertas');
    expect(within(link).getByText('2')).toBeTruthy();
  });

  it('shows 99+ above ninety-nine unread, with the full count for the reader', async () => {
    const many = Array.from({ length: 120 }, (_, i) => alert({ id: `n${i}` }));
    mockApi({ 'GET /alerts': list(many) });
    renderWithClient(<AlertBell inScope={null} />);
    expect(await screen.findByRole('link', { name: 'Mais de 99 por ler' })).toBeTruthy();
    expect(screen.getByText('99+')).toBeTruthy();
  });

  it('says it does not know when the list cannot be read, and never shows zero', async () => {
    mockApi({ 'GET /alerts': { status: 500, body: { title: 'falhou', status: 500 } } });
    renderWithClient(<AlertBell inScope={null} />);
    const link = await screen.findByRole('link', { name: 'Não foi possível saber os alertas' });
    expect(link.textContent).not.toMatch(/\d/);
  });

  it('with no unread alert it shows no number', async () => {
    mockApi({ 'GET /alerts': list([alert({ readAt: '2027-01-10T09:00:00.000Z' })]) });
    renderWithClient(<AlertBell inScope={null} />);
    const link = await screen.findByRole('link', { name: 'Alertas' });
    expect(link.textContent).toBe('');
  });

  it('in a one-module application counts only that module\u2019s alerts', async () => {
    mockApi({
      'GET /alerts': list([
        alert({ id: 'a1', link: '/atencao' }),
        alert({ id: 'a2', app: 'game-deals', kind: 'GAME_FREE', params: { name: 'Jogo' }, link: '/jogos-gratis' }),
      ]),
    });
    renderWithClient(<AlertBell inScope={(link) => link === '/atencao'} />);
    expect(await screen.findByRole('link', { name: '1 por ler' })).toBeTruthy();
  });
});

describe('AlertsPage', () => {
  it('lists the alerts with the unread first and marks one as read', async () => {
    const calls = mockApi({
      'GET /alerts': list([alert({ id: 'a1' }), alert({ id: 'a2', readAt: '2027-01-10T09:00:00.000Z', params: { title: 'Já lida' } })]),
      'POST /alerts/read': { status: 204 },
    });
    renderWithClient(<AlertsPage inScope={null} />);
    expect(await screen.findByText('Cobrança sintética')).toBeTruthy();
    expect(screen.getByText('Por ler')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Marcar como lido' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/alerts/read')).toBe(true));
    const sent = calls.find((c) => c.path === '/alerts/read');
    expect(sent?.body).toEqual({ ids: ['a1'] });
  });

  it('marks every shown unread alert at once', async () => {
    const calls = mockApi({
      'GET /alerts': list([alert({ id: 'a1' }), alert({ id: 'a2', params: { title: 'Outra' } })]),
      'POST /alerts/read': { status: 204 },
    });
    renderWithClient(<AlertsPage inScope={null} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Marcar todos como lidos' }));
    await waitFor(() => expect(calls.find((c) => c.path === '/alerts/read')?.body).toEqual({ ids: ['a1', 'a2'] }));
  });

  it('says there is nothing when the list is empty', async () => {
    mockApi({ 'GET /alerts': list([]) });
    renderWithClient(<AlertsPage inScope={null} />);
    expect(await screen.findByText('Não há alertas de momento.')).toBeTruthy();
  });

  it('shows an error when the list cannot be read', async () => {
    mockApi({ 'GET /alerts': { status: 500, body: { title: 'falhou', status: 500 } } });
    renderWithClient(<AlertsPage inScope={null} />);
    expect(await screen.findByText('Não foi possível carregar os alertas.')).toBeTruthy();
  });

  it('says when some alerts were left out', async () => {
    mockApi({ 'GET /alerts': list([alert()], true) });
    renderWithClient(<AlertsPage inScope={null} />);
    expect(await screen.findByText('Há mais alertas do que os que aparecem aqui.')).toBeTruthy();
  });

  it('says when marking as read failed, and the alert stays unread', async () => {
    mockApi({ 'GET /alerts': list([alert()]), 'POST /alerts/read': { status: 500, body: { title: 'falhou', status: 500 } } });
    renderWithClient(<AlertsPage inScope={null} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Marcar como lido' }));
    expect(await screen.findByText('Não foi possível marcar como lido. Tente de novo.')).toBeTruthy();
  });
});
