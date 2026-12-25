// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { FamilyPage } from './FamilyPage';
import { ME, mockApi, renderWithClient, type FetchCall } from '../../test-utils';
import { formatDate, setHouseholdTimeZone } from '../../lib/format';

type Routes = Parameters<typeof mockApi>[0];

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ana = {
  id: 'p1',
  displayName: 'Ana Sintética',
  relationship: 'Cônjuge',
  isActive: true,
  hasLogin: false,
  isMe: false,
  role: null,
  heldAccounts: 2,
  contracts: 1,
};
const bruno = {
  id: 'p2',
  displayName: 'Bruno Fictício',
  relationship: null,
  isActive: false,
  hasLogin: true,
  isMe: false,
  role: 'MEMBER',
  heldAccounts: 0,
  contracts: 0,
  accessRevoked: false,
};
const carla = {
  id: 'p3',
  displayName: 'Carla Exemplo',
  relationship: null,
  isActive: true,
  hasLogin: false,
  isMe: true,
  role: null,
  heldAccounts: 0,
  contracts: 0,
  accessRevoked: true,
};

const ADMIN = { 'GET /instance': { body: { mode: 'LOCAL', isInstanceAdmin: true } } };
const EMPTY_INVITES = { 'GET /invites': { body: { items: [], nextCursor: null } } };

const find = (calls: FetchCall[], method: string, path: string) => calls.find((c) => c.method === method && c.path === path);

function open({ people = [ana], readOnly = false, routes = {} }: { people?: unknown[]; readOnly?: boolean; routes?: Routes } = {}) {
  const calls = mockApi({
    'GET /people': { body: people },
    'GET /instance': { body: { mode: 'LOCAL', isInstanceAdmin: false } },
    'GET /members': { body: [] },
    ...routes,
  });
  renderWithClient(<FamilyPage me={{ ...ME, readOnly }} />);
  return calls;
}

describe('people table', () => {
  it('shows the relationship, the holdings and the access state of each person', async () => {
    open({ people: [ana, bruno, carla] });
    const row = (name: string) => screen.getByText(name).closest('tr')!;

    await screen.findByText('Ana Sintética');
    expect(within(row('Ana Sintética')).getByText('Cônjuge')).toBeTruthy();
    expect(within(row('Ana Sintética')).getByText('2 conta(s) · 1 contrato(s)')).toBeTruthy();
    expect(within(row('Ana Sintética')).getByText('Sem acesso')).toBeTruthy();
    expect(within(row('Bruno Fictício')).getByText('Com acesso')).toBeTruthy();
    expect(within(row('Carla Exemplo')).getByText('Acesso retirado')).toBeTruthy();
  });

  it('marks the signed-in person as «Eu» and an archived person as archived', async () => {
    open({ people: [carla, bruno] });
    await screen.findByText('Carla Exemplo');
    expect(within(screen.getByText('Carla Exemplo').closest('tr')!).getByText('Eu')).toBeTruthy();
    expect(within(screen.getByText('Bruno Fictício').closest('tr')!).getByText('Arquivada')).toBeTruthy();
  });

  it('offers archive or reactivate only for people without a login and without revoked access', async () => {
    open({ people: [ana, bruno, carla] });
    await screen.findByText('Ana Sintética');
    expect(within(screen.getByText('Ana Sintética').closest('tr')!).getByRole('button', { name: 'Arquivar' })).toBeTruthy();
    expect(within(screen.getByText('Bruno Fictício').closest('tr')!).queryByRole('button', { name: /Arquivar|Reativar/ })).toBeNull();
    expect(within(screen.getByText('Carla Exemplo').closest('tr')!).queryByRole('button', { name: /Arquivar|Reativar/ })).toBeNull();
  });

  it('archives an active person with a PATCH that sets isActive to false', async () => {
    const calls = open({ people: [ana], routes: { 'PATCH /people/p1': { body: {} } } });
    fireEvent.click(await screen.findByRole('button', { name: 'Arquivar' }));

    await waitFor(() => expect(find(calls, 'PATCH', '/people/p1')).toBeDefined());
    expect(find(calls, 'PATCH', '/people/p1')!.body).toEqual({ isActive: false });
  });

  it('reactivates an archived person with a PATCH that sets isActive to true', async () => {
    const calls = open({ people: [{ ...ana, isActive: false }], routes: { 'PATCH /people/p1': { body: {} } } });
    fireEvent.click(await screen.findByRole('button', { name: 'Reativar' }));

    await waitFor(() => expect(find(calls, 'PATCH', '/people/p1')).toBeDefined());
    expect(find(calls, 'PATCH', '/people/p1')!.body).toEqual({ isActive: true });
  });

  it('shows the server reason when an archive is refused, instead of changing nothing silently', async () => {
    open({
      people: [ana],
      routes: { 'PATCH /people/p1': { status: 409, body: { type: 'x', title: 'Conflito', status: 409, detail: 'Tem contratos ativos.' } } },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Arquivar' }));

    expect((await screen.findByRole('alert')).textContent).toContain('Tem contratos ativos.');
  });

  it('a read-only member sees no edit or archive action', async () => {
    open({ people: [ana], readOnly: true });
    await screen.findByText('Ana Sintética');
    expect(screen.queryByRole('button', { name: 'Editar Ana Sintética' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Arquivar' })).toBeNull();
  });
});

describe('person form: what the button and the table say about the open form', () => {
  it('reports aria-expanded on «Nova pessoa» while the new-person form is open', async () => {
    open();
    const button = await screen.findByRole('button', { name: 'Nova pessoa' });
    expect(button.getAttribute('aria-expanded')).toBe('false');

    fireEvent.click(button);
    expect(screen.getByRole('button', { name: 'Nova pessoa' }).getAttribute('aria-expanded')).toBe('true');
  });

  it('shows the person being edited, not the previous one, when another person is opened for editing', async () => {
    open({ people: [ana, bruno], routes: { 'PATCH /people/p1': { body: {} }, 'PATCH /people/p2': { body: {} } } });
    fireEvent.click(await screen.findByRole('button', { name: 'Editar Ana Sintética' }));
    expect(screen.getByLabelText<HTMLInputElement>('Nome').value).toBe('Ana Sintética');

    fireEvent.click(screen.getByRole('button', { name: 'Editar Bruno Fictício' }));
    expect(screen.getByLabelText<HTMLInputElement>('Nome').value).toBe('Bruno Fictício');
  });

  it('shows the relationship under the name only when the person has one', async () => {
    open({ people: [ana, bruno] });
    await screen.findByText('Ana Sintética');

    const nameCell = (name: string) => screen.getByText(name).closest('td')!;
    expect(nameCell('Ana Sintética').querySelector('.small.muted')!.textContent).toBe('Cônjuge');
    expect(nameCell('Bruno Fictício').querySelector('.small.muted')).toBeNull();
  });
});

describe('person form', () => {
  it('creates a person with a name, and leaves the relationship out when blank', async () => {
    const calls = open({ routes: { 'POST /people': { body: {} } } });
    fireEvent.click(await screen.findByRole('button', { name: 'Nova pessoa' }));

    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'Diana Teste' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

    await waitFor(() => expect(find(calls, 'POST', '/people')).toBeDefined());
    expect(find(calls, 'POST', '/people')!.body).toEqual({ displayName: 'Diana Teste' });
  });

  it('edits a person without a login: the name and the relationship are both sent', async () => {
    const calls = open({ routes: { 'PATCH /people/p1': { body: {} } } });
    fireEvent.click(await screen.findByRole('button', { name: 'Editar Ana Sintética' }));

    expect(screen.getByLabelText<HTMLInputElement>('Nome').value).toBe('Ana Sintética');
    expect(screen.getByLabelText<HTMLInputElement>('Relação (opcional)').value).toBe('Cônjuge');
    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'Ana S.' } });
    fireEvent.change(screen.getByLabelText('Relação (opcional)'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

    await waitFor(() => expect(find(calls, 'PATCH', '/people/p1')).toBeDefined());
    expect(find(calls, 'PATCH', '/people/p1')!.body).toEqual({ displayName: 'Ana S.', relationship: null });
  });

  it('locks the name of a person who has a login, and says who may change it', async () => {
    const calls = open({ people: [bruno], routes: { 'PATCH /people/p2': { body: {} } } });
    fireEvent.click(await screen.findByRole('button', { name: 'Editar Bruno Fictício' }));

    const name = screen.getByLabelText<HTMLInputElement>('Nome');
    expect(name.disabled).toBe(true);
    expect(screen.getByText('Quem tem acesso altera o seu nome no próprio perfil.')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(find(calls, 'PATCH', '/people/p2')).toBeDefined());
    expect(find(calls, 'PATCH', '/people/p2')!.body).not.toHaveProperty('displayName');
  });

  it('closes after saving, and the list shows the saved result', async () => {
    const calls = open({ routes: { 'POST /people': { body: {} } } });
    fireEvent.click(await screen.findByRole('button', { name: 'Nova pessoa' }));
    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'Diana Teste' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

    await waitFor(() => expect(screen.queryByLabelText('Nome')).toBeNull());
    expect(calls.filter((c) => c.path === '/people').length).toBeGreaterThanOrEqual(2);
  });

  it('closes without sending anything when cancelled', async () => {
    const calls = open();
    fireEvent.click(await screen.findByRole('button', { name: 'Nova pessoa' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));

    expect(screen.queryByLabelText('Nome')).toBeNull();
    expect(find(calls, 'POST', '/people')).toBeUndefined();
  });
});

describe('invites (instance administrator)', () => {
  it('hides the invitations entirely from a member who is not the administrator', async () => {
    open();
    await screen.findByText('Ana Sintética');
    expect(screen.queryByRole('heading', { name: 'Convites' })).toBeNull();
  });

  it('creates an invitation for a new person and shows its link once, with the token in the fragment', async () => {
    const calls = mockApi({
      'GET /people': { body: [ana] },
      ...ADMIN,
      'GET /members': { body: [] },
      ...EMPTY_INVITES,
      'POST /invites': { body: { token: 'TOKEN_CONVITE_FICTICIO_02' } },
    });
    renderWithClient(<FamilyPage me={ME} />);

    await screen.findByRole('heading', { name: 'Convites' });
    fireEvent.change(screen.getByLabelText('Só este email (opcional)'), { target: { value: 'diana@exemplo.local' } });
    fireEvent.click(screen.getByRole('button', { name: 'Criar convite' }));

    const link = await screen.findByLabelText<HTMLInputElement>('Link do convite');
    expect(link.value.endsWith('/#convite=TOKEN_CONVITE_FICTICIO_02')).toBe(true);
    expect(find(calls, 'POST', '/invites')!.body).toEqual({ email: 'diana@exemplo.local', role: 'MEMBER' });
    expect(screen.getByLabelText<HTMLInputElement>('Só este email (opcional)').value).toBe('');
  });

  it('sends the chosen existing person and the viewer permission', async () => {
    const calls = mockApi({
      'GET /people': { body: [ana] },
      ...ADMIN,
      'GET /members': { body: [] },
      ...EMPTY_INVITES,
      'POST /invites': { body: { token: 'TOKEN_CONVITE_FICTICIO_03' } },
    });
    renderWithClient(<FamilyPage me={ME} />);

    await screen.findByRole('heading', { name: 'Convites' });
    fireEvent.change(await screen.findByLabelText('Para a pessoa (opcional)'), { target: { value: 'p1' } });
    fireEvent.change(screen.getByLabelText('Permissão'), { target: { value: 'VIEWER' } });
    fireEvent.click(screen.getByRole('button', { name: 'Criar convite' }));

    await waitFor(() => expect(find(calls, 'POST', '/invites')).toBeDefined());
    expect(find(calls, 'POST', '/invites')!.body).toEqual({ personId: 'p1', role: 'VIEWER' });
  });

  it('warns when the chosen person already has access, so no second invitation is made by mistake', async () => {
    mockApi({
      'GET /people': { body: [{ ...bruno, isActive: true }] },
      ...ADMIN,
      'GET /members': { body: [] },
      ...EMPTY_INVITES,
    });
    renderWithClient(<FamilyPage me={ME} />);

    fireEvent.change(await screen.findByLabelText('Para a pessoa (opcional)'), { target: { value: 'p2' } });
    expect(screen.getByText('Essa pessoa já tem acesso.')).toBeTruthy();
  });

  it('lists invitations with their state, and only a pending one can be cancelled', async () => {
    const calls = mockApi({
      'GET /people': { body: [] },
      ...ADMIN,
      'GET /members': { body: [] },
      'GET /invites': {
        body: {
          items: [
            {
              id: 'i1',
              email: 'pendente@exemplo.local',
              person: null,
              expiresAt: '2026-12-30T10:00:00Z',
              role: 'MEMBER',
              status: 'PENDING',
            },
            {
              id: 'i2',
              email: null,
              person: { id: 'p9', displayName: 'Eva Fictícia' },
              expiresAt: '2026-01-02T00:00:00Z',
              role: 'VIEWER',
              status: 'ACCEPTED',
            },
          ],
          nextCursor: null,
        },
      },
      'POST /invites/i1/revoke': { body: {} },
    });
    renderWithClient(<FamilyPage me={ME} />);

    const pending = (await screen.findByText('pendente@exemplo.local')).closest('tr')!;
    expect(within(pending).getByText('Por usar')).toBeTruthy();
    expect(within(pending).getByText(formatDate('2026-12-30'))).toBeTruthy();
    expect(within(pending).getByText('Acesso total')).toBeTruthy();

    const used = screen.getByText('Eva Fictícia').closest('tr')!;
    expect(within(used).getByText('Usado')).toBeTruthy();
    expect(within(used).queryByRole('button', { name: 'Anular' })).toBeNull();

    fireEvent.click(within(pending).getByRole('button', { name: 'Anular' }));
    await waitFor(() => expect(find(calls, 'POST', '/invites/i1/revoke')).toBeDefined());
  });

  it('says when there are no invitations yet', async () => {
    open({ routes: { ...ADMIN, ...EMPTY_INVITES } });
    expect(await screen.findByText('Ainda não há convites.')).toBeTruthy();
  });

  it('offers to load the next page of invitations when the server gives a cursor', async () => {
    const calls = mockApi({
      'GET /people': { body: [] },
      ...ADMIN,
      'GET /members': { body: [] },
      'GET /invites': {
        body: {
          items: [
            { id: 'i1', email: 'a@exemplo.local', person: null, expiresAt: '2026-12-30T00:00:00Z', role: 'MEMBER', status: 'EXPIRED' },
          ],
          nextCursor: 'c2',
        },
      },
    });
    renderWithClient(<FamilyPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Mostrar mais convites' }));
    await waitFor(() => expect(calls.some((c) => c.path === '/invites?cursor=c2')).toBe(true));
  });

  it('a read-only member sees the list but cannot create or cancel an invitation', async () => {
    mockApi({
      'GET /people': { body: [] },
      ...ADMIN,
      'GET /members': { body: [] },
      'GET /invites': {
        body: {
          items: [
            { id: 'i1', email: 'a@exemplo.local', person: null, expiresAt: '2026-12-30T00:00:00Z', role: 'MEMBER', status: 'PENDING' },
          ],
          nextCursor: null,
        },
      },
    });
    renderWithClient(<FamilyPage me={{ ...ME, readOnly: true }} />);

    await screen.findByText('a@exemplo.local');
    expect(screen.queryByRole('button', { name: 'Criar convite' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Anular' })).toBeNull();
  });

  it('WEB-13-05: the validity date of an invite is the civil date in the household zone, not the UTC slice', async () => {
    mockApi({
      'GET /people': { body: [] },
      ...ADMIN,
      'GET /members': { body: [] },
      'GET /invites': {
        body: {
          items: [
            {
              id: 'i1',
              email: 'fuso@exemplo.local',
              person: null,
              expiresAt: '2026-01-02T00:30:00Z',
              role: 'MEMBER',
              status: 'PENDING',
            },
          ],
          nextCursor: null,
        },
      },
    });
    setHouseholdTimeZone('America/Sao_Paulo');
    try {
      renderWithClient(<FamilyPage me={ME} />);
      const row = (await screen.findByText('fuso@exemplo.local')).closest('tr')!;
      // 2026-01-02T00:30Z is 1 January, 21:30, in Sao Paulo.
      expect(within(row).getByText(formatDate('2026-01-01'))).toBeTruthy();
      expect(within(row).queryByText('2026-01-02')).toBeNull();
    } finally {
      setHouseholdTimeZone(undefined);
    }
  });
});
