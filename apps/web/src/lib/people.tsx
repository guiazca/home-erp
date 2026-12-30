import i18next from '../i18n';
import { useQuery } from '@tanstack/react-query';
import { api } from './api';
import { Alert, SelectField, problemMessage } from '../ui';
import { queryKeys } from './query-keys';

export interface Person {
  id: string;
  displayName: string;
  relationship: string | null;
  isActive: boolean;
  hasLogin: boolean;
  accessRevoked?: boolean;
  isMe: boolean;
  role: string | null;
  heldAccounts: number;
  contracts: number;
}

export const usePeople = () => useQuery<Person[]>({ queryKey: queryKeys.people.all, queryFn: () => api.get<Person[]>('/people') });

export function personName(people: Person[] | undefined, id: string | null, none = i18next.t('people.shared', { ns: 'labels' })): string {
  if (!id) return none;
  return people?.find((p) => p.id === id)?.displayName ?? '…';
}

/** Archived people are only offered when already selected, so old links stay visible. */
export function PersonSelect({
  label,
  value,
  onChange,
  emptyLabel = i18next.t('people.sharedOrNone', { ns: 'labels' }),
  hint,
}: {
  label: string;
  value: string;
  onChange: (id: string) => void;
  emptyLabel?: string;
  hint?: string;
}) {
  const people = usePeople();
  return (
    <>
      <SelectField label={label} hint={hint} value={value} onChange={onChange}>
        <option value="">{emptyLabel}</option>
        {(people.data ?? [])
          .filter((p) => p.isActive || p.id === value)
          .map((p) => (
            <option key={p.id} value={p.id}>
              {p.displayName}
            </option>
          ))}
      </SelectField>
      {people.isError && (
        <Alert>
          {/* One sentence from the catalog, with the server's reason as a parameter: never phrases joined in code. */}
          {problemMessage(people.error)
            ? i18next.t('people.loadFailedWithReason', { ns: 'labels', reason: problemMessage(people.error) })
            : i18next.t('people.loadFailed', { ns: 'labels' })}
        </Alert>
      )}
    </>
  );
}
