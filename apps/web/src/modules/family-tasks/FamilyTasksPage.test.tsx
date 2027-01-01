// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { FamilyTasksPage } from './FamilyTasksPage';
import { ME, mockApi, renderWithClient } from '../../test-utils';
import type { TaskList, TaskView } from './api';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const task = (over: Partial<TaskView> = {}): TaskView => ({
  id: 't1',
  title: 'Tarefa sintética',
  status: 'PLANNED',
  createdAt: '2027-01-01T10:00:00.000Z',
  createdBy: 'Pessoa A',
  createdByAi: false,
  doneAt: null,
  doneBy: null,
  ...over,
});
const done = task({ id: 't2', title: 'Tarefa acabada', status: 'DONE', doneAt: '2027-01-02T10:00:00.000Z', doneBy: 'Pessoa B' });
const list = (over: Partial<TaskList> = {}): { body: TaskList } => ({ body: { planned: [], done: [], olderDone: false, ...over } });
const writes = (calls: ReturnType<typeof mockApi>) => calls.filter((c) => c.method !== 'GET');

describe('FamilyTasksPage', () => {
  it('separates planned from done, and says who did it and what the AI wrote', async () => {
    mockApi({ 'GET /family-tasks': list({ planned: [task({ createdByAi: true })], done: [done] }) });
    renderWithClient(<FamilyTasksPage me={ME} />);

    const planned = await screen.findByRole('region', { name: 'Planeadas' });
    expect(within(planned).getByText('Tarefa sintética')).toBeTruthy();
    expect(within(planned).getByText(/Criada pela IA, com a conta de Pessoa A/)).toBeTruthy();
    expect(within(screen.getByRole('region', { name: 'Feitas' })).getByText(/por Pessoa B/)).toBeTruthy();
  });

  it('adds a task and says when it was already planned', async () => {
    const calls = mockApi({ 'GET /family-tasks': list(), 'POST /family-tasks': { body: { status: 'existing', task: task() } } });
    renderWithClient(<FamilyTasksPage me={ME} />);

    fireEvent.change(screen.getByLabelText(/Nova tarefa/), { target: { value: 'Tarefa sintética' } });
    fireEvent.click(screen.getByRole('button', { name: 'Acrescentar' }));
    expect(await screen.findByText('Esta tarefa já está planeada.')).toBeTruthy();
    expect(writes(calls)).toEqual([{ method: 'POST', path: '/family-tasks', body: { title: 'Tarefa sintética' } }]);
  });

  it('marks as done, plans again and corrects the text', async () => {
    const calls = mockApi({
      'GET /family-tasks': list({ planned: [task()], done: [done] }),
      'POST /family-tasks/t1/status': { body: { task: task() } },
      'POST /family-tasks/t2/status': { body: { task: task() } },
      'PATCH /family-tasks/t1': { body: { task: task() } },
    });
    renderWithClient(<FamilyTasksPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Marcar «Tarefa sintética» como feita' }));
    fireEvent.click(screen.getByRole('button', { name: 'Voltar a planear «Tarefa acabada»' }));
    await waitFor(() => expect(writes(calls).map((c) => c.body)).toEqual([{ status: 'DONE' }, { status: 'PLANNED' }]));

    const edit = screen.getByRole('button', { name: 'Corrigir «Tarefa sintética»' });
    await waitFor(() => expect(edit).toHaveProperty('disabled', false));
    fireEvent.click(edit);
    fireEvent.change(screen.getByLabelText(/Texto da tarefa/), { target: { value: 'Texto novo' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(writes(calls).at(-1)).toMatchObject({ method: 'PATCH', body: { title: 'Texto novo' } }));
  });

  it('deletes only after the confirmation', async () => {
    const calls = mockApi({ 'GET /family-tasks': list({ planned: [task()] }), 'DELETE /family-tasks/t1': { status: 204 } });
    renderWithClient(<FamilyTasksPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Apagar «Tarefa sintética»' }));
    expect(writes(calls)).toEqual([]);
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Apagar' }));
    await waitFor(() => expect(writes(calls)).toMatchObject([{ method: 'DELETE', path: '/family-tasks/t1' }]));
  });

  it('asks for the older done tasks only when wanted', async () => {
    const calls = mockApi({ 'GET /family-tasks': list({ olderDone: true }) });
    renderWithClient(<FamilyTasksPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Ver as mais antigas' }));
    expect(await screen.findByText(/200 tarefas feitas mais recentes/)).toBeTruthy();
    expect(calls.map((c) => c.path)).toEqual(['/family-tasks?done=recent', '/family-tasks?done=all']);
  });

  it('shows a failed read as an error, not as an empty list', async () => {
    mockApi({ 'GET /family-tasks': { status: 500, body: { title: 'Erro', status: 500 } } });
    renderWithClient(<FamilyTasksPage me={ME} />);

    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.queryByText('Não há tarefas planeadas.')).toBeNull();
  });

  it('a read-only person sees the list without any way to change it', async () => {
    mockApi({ 'GET /family-tasks': list({ planned: [task()] }) });
    renderWithClient(<FamilyTasksPage me={{ ...ME, role: 'VIEWER', readOnly: true }} />);

    expect(await screen.findByText('Tarefa sintética')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });
});
