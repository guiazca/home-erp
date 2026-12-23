// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { mockApi, renderWithClient } from '../test-utils';
import { PersonSelect, personName, type Person } from './people';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const person = (over: Partial<Person>): Person => ({
  id: 'p1',
  displayName: 'Ana',
  relationship: null,
  isActive: true,
  hasLogin: false,
  isMe: false,
  role: null,
  heldAccounts: 0,
  contracts: 0,
  ...over,
});

const PEOPLE = [person({ id: 'p1', displayName: 'Ana' }), person({ id: 'p2', displayName: 'Bruno', isActive: false })];

describe('personName', () => {
  it('names a missing holder as shared', () => {
    expect(personName(PEOPLE, null)).toBe('Partilhado');
  });

  it('shows the display name of the person it finds', () => {
    expect(personName(PEOPLE, 'p2')).toBe('Bruno');
  });

  it('shows a placeholder, not a blank, while the list is loading or the id is unknown', () => {
    expect(personName(undefined, 'p1')).toBe('…');
    expect(personName(PEOPLE, 'desconhecido')).toBe('…');
  });

  it('uses the caller’s wording for an empty holder when it gives one', () => {
    expect(personName(PEOPLE, null, 'Sem titular')).toBe('Sem titular');
  });
});

describe('PersonSelect', () => {
  it('offers active people, and an archived one only when it is already selected', async () => {
    mockApi({ 'GET /people': { body: PEOPLE } });
    renderWithClient(<PersonSelect label="Titular" value="" onChange={() => undefined} />);

    await screen.findByLabelText('Titular');
    await waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(2));
    const names = screen.getAllByRole('option').map((o) => o.textContent);
    expect(names).toEqual(['Partilhado / sem titular', 'Ana']);
  });

  it('keeps an archived person visible when the link to it is already selected', async () => {
    mockApi({ 'GET /people': { body: PEOPLE } });
    renderWithClient(<PersonSelect label="Titular" value="p2" onChange={() => undefined} />);

    await waitFor(() => expect(screen.getAllByRole('option').map((o) => o.textContent)).toContain('Bruno'));
  });

  it('reports the chosen person id to the caller', async () => {
    mockApi({ 'GET /people': { body: PEOPLE } });
    const onChange = vi.fn();
    renderWithClient(<PersonSelect label="Titular" value="" onChange={onChange} />);

    await waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(2));
    fireEvent.change(screen.getByLabelText('Titular'), { target: { value: 'p1' } });
    expect(onChange).toHaveBeenCalledWith('p1');
  });

  it('says when the people cannot be loaded, with the server reason, instead of an empty list', async () => {
    mockApi({
      'GET /people': { status: 500, body: { title: 'Erro', status: 500, detail: 'Falha fictícia do servidor.' } },
    });
    renderWithClient(<PersonSelect label="Titular" value="" onChange={() => undefined} />);

    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Não foi possível carregar as pessoas.'));
    expect(screen.getByRole('alert').textContent).toContain('Falha fictícia do servidor.');
  });
});
