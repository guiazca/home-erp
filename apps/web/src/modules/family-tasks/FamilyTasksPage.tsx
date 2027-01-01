import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type { Me } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import { canWrite } from '../../lib/permissions';
import { queryKeys } from '../../lib/query-keys';
import { Button, ConfirmDialog, EmptyState, ErrorAlert, QueryState, TextField } from '../../ui';
import { createTask, listTasks, removeTask, renameTask, setTaskStatus, type TaskView } from './api';

/** Tarefas pequenas da família, em dois estados. A IA usa a mesma lista; corrigir e apagar é só aqui. */
export function FamilyTasksPage({ me }: { me: Me }) {
  const { t } = useTranslation('familyTasks');
  const [allDone, setAllDone] = useState(false);
  const tasks = useQuery({ queryKey: queryKeys.familyTasks.list(allDone), queryFn: () => listTasks(allDone) });
  const writable = canWrite(me);

  return (
    <>
      <div className="page-header">
        <h1>{t('title')}</h1>
      </div>
      <p className="muted small flush">{t('intro')}</p>
      {writable && <AddTaskForm />}
      <QueryState query={tasks}>
        {({ planned, done, olderDone }) => (
          <>
            <TaskSection title={t('planned.title')} empty={t('planned.empty')} tasks={planned} writable={writable} />
            <TaskSection title={t('done.title')} empty={t('done.empty')} tasks={done} writable={writable} />
            {olderDone && !allDone && (
              <Button variant="secondary" onClick={() => setAllDone(true)}>
                {t('done.showAll')}
              </Button>
            )}
            {olderDone && allDone && <p className="muted small">{t('done.limited')}</p>}
          </>
        )}
      </QueryState>
    </>
  );
}

/** Also on failure: a lost answer may have changed the list, and someone else may have changed it too. */
function useRefresh() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: queryKeys.familyTasks.all });
}

function AddTaskForm() {
  const { t } = useTranslation('familyTasks');
  const [title, setTitle] = useState('');
  const add = useMutation({ mutationFn: createTask, onSuccess: () => setTitle(''), onSettled: useRefresh() });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    add.mutate(title);
  };

  return (
    <form className="card section-gap-sm" onSubmit={submit}>
      <TextField label={t('add.label')} required maxLength={200} value={title} onChange={setTitle} />
      <Button type="submit" busy={add.isPending} busyLabel={t('add.submitting')}>
        {t('add.submit')}
      </Button>
      {add.data?.status === 'existing' && <p role="status">{t('add.existing')}</p>}
      <ErrorAlert error={add.error} />
    </form>
  );
}

function TaskSection({ title, empty, tasks, writable }: { title: string; empty: string; tasks: TaskView[]; writable: boolean }) {
  return (
    <section className="section-gap-sm" aria-label={title}>
      <h2>{title}</h2>
      {tasks.length === 0 ? (
        <EmptyState title={empty} />
      ) : (
        <ul className="card-list">
          {tasks.map((task) => (
            <TaskRow key={task.id} task={task} writable={writable} />
          ))}
        </ul>
      )}
    </section>
  );
}

function TaskRow({ task, writable }: { task: TaskView; writable: boolean }) {
  const { t } = useTranslation('familyTasks');
  const [editing, setEditing] = useState(false);
  const person = (name: string | null) => name ?? t('unknownPerson');

  return (
    <li className="card section-gap-sm">
      {editing ? (
        <EditTask task={task} onDone={() => setEditing(false)} />
      ) : (
        <>
          <strong>{task.title}</strong>
          <div className="muted small">
            {task.doneAt
              ? t('doneBy', { name: person(task.doneBy), when: formatDateTime(task.doneAt) })
              : t(task.createdByAi ? 'createdByAi' : 'createdBy', { name: person(task.createdBy), when: formatDateTime(task.createdAt) })}
          </div>
          {writable && <TaskActions task={task} onEdit={() => setEditing(true)} />}
        </>
      )}
    </li>
  );
}

function TaskActions({ task, onEdit }: { task: TaskView; onEdit: () => void }) {
  const { t } = useTranslation('familyTasks');
  const refresh = useRefresh();
  const [removing, setRemoving] = useState(false);
  const planned = task.status === 'PLANNED';
  const { title } = task;
  const status = useMutation({ mutationFn: () => setTaskStatus(task.id, planned ? 'DONE' : 'PLANNED'), onSettled: refresh });
  const remove = useMutation({
    mutationFn: () => removeTask(task.id),
    onSettled: () => {
      setRemoving(false);
      return refresh();
    },
  });
  const busy = status.isPending || remove.isPending;

  return (
    <>
      <Button
        variant={planned ? undefined : 'secondary'}
        disabled={busy}
        onClick={() => status.mutate()}
        aria-label={t(planned ? 'actions.completeFor' : 'actions.reopenFor', { title })}
      >
        {t(planned ? 'actions.complete' : 'actions.reopen')}
      </Button>{' '}
      <Button variant="secondary" disabled={busy} onClick={onEdit} aria-label={t('actions.editFor', { title })}>
        {t('actions.edit')}
      </Button>{' '}
      <Button variant="secondary" disabled={busy} onClick={() => setRemoving(true)} aria-label={t('actions.removeFor', { title })}>
        {t('actions.remove')}
      </Button>
      <ErrorAlert error={status.error ?? remove.error} />
      {removing && (
        <ConfirmDialog
          title={t('remove.title', { title })}
          confirmLabel={t('remove.confirm')}
          danger
          busy={remove.isPending}
          onCancel={() => setRemoving(false)}
          onConfirm={() => remove.mutate()}
        >
          <p>{t('remove.body')}</p>
        </ConfirmDialog>
      )}
    </>
  );
}

function EditTask({ task, onDone }: { task: TaskView; onDone: () => void }) {
  const { t } = useTranslation('familyTasks');
  const [title, setTitle] = useState(task.title);
  const save = useMutation({ mutationFn: () => renameTask(task.id, title), onSuccess: onDone, onSettled: useRefresh() });

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate();
      }}
    >
      <TextField label={t('edit.label')} required maxLength={200} value={title} onChange={setTitle} />
      <Button type="submit" busy={save.isPending} busyLabel={t('edit.saving')}>
        {t('edit.save')}
      </Button>{' '}
      <Button variant="secondary" disabled={save.isPending} onClick={onDone}>
        {t('edit.cancel')}
      </Button>
      <ErrorAlert error={save.error} />
    </form>
  );
}
