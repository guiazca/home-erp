import { api } from '../../lib/api';

/** Contrato da API das tarefas da família (ver `apps/api/src/modules/family-tasks`). Datas em ISO. */

export type TaskStatus = 'PLANNED' | 'DONE';

export interface TaskView {
  id: string;
  title: string;
  status: TaskStatus;
  createdAt: string;
  createdBy: string | null;
  createdByAi: boolean;
  doneAt: string | null;
  doneBy: string | null;
}

export interface TaskList {
  planned: TaskView[];
  done: TaskView[];
  /** Há tarefas feitas que não vieram nesta resposta. */
  olderDone: boolean;
}

export const listTasks = (allDone: boolean) => api.get<TaskList>(`/family-tasks?done=${allDone ? 'all' : 'recent'}`);
export const createTask = (title: string) => api.post<{ status: 'created' | 'existing'; task: TaskView }>('/family-tasks', { title });
export const setTaskStatus = (id: string, status: TaskStatus) => api.post<{ task: TaskView }>(`/family-tasks/${id}/status`, { status });
export const renameTask = (id: string, title: string) => api.patch<{ task: TaskView }>(`/family-tasks/${id}`, { title });
export const removeTask = (id: string) => api.del<void>(`/family-tasks/${id}`);
