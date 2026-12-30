import { useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, type Category } from '../../../lib/api';
import { ErrorAlert, UnsavedChangesGuard, useFocusOnOpen, useIsDirty } from '../../../ui';
import { queryKeys } from '../../../lib/query-keys';

const NEW_MAIN = '__nova_principal__';

/** Valor do seletor de categoria que abre a criação de uma nova categoria. */
export const NEW_CATEGORY = '__nova__';

/**
 * Cria uma subcategoria do tipo do movimento na linha em edição. Pode criar a
 * categoria principal primeiro (mesmo pedido, mesmo tipo). Usa o endpoint de
 * categorias existente; quem chama recebe a categoria criada.
 */
/** What creating a category answers: no `path`, which only the flat list carries (FIN-058). */
type CreatedCategory = Omit<Category, 'path'>;

export function ImportCategoryForm({
  type,
  mains,
  onCreated,
  onCancel,
}: {
  type: 'INCOME' | 'EXPENSE';
  mains: Category[];
  onCreated: (category: CreatedCategory) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation('imports');
  const queryClient = useQueryClient();
  // Closed form: a category created later is still saved, but is not selected for the line.
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);
  const [name, setName] = useState('');
  const [parentId, setParentId] = useState('');
  const [mainName, setMainName] = useState('');
  const creatingMain = parentId === NEW_MAIN;
  const canSubmit = name.trim() !== '' && (creatingMain ? mainName.trim() !== '' : parentId !== '');

  const create = useMutation({
    mutationFn: async () => {
      let parent = parentId;
      if (creatingMain) {
        const main = await api.post<CreatedCategory>('/finance/categories', { name: mainName.trim(), type });
        // Kept in the form: a retry after a failed subcategory does not create the main again.
        parent = main.id;
        setParentId(main.id);
      }
      return api.post<CreatedCategory>('/finance/categories', { name: name.trim(), type, parentId: parent });
    },
    onSuccess: (created) => {
      if (open.current) onCreated(created);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.categories.all }),
  });

  const dirty = useIsDirty([name, parentId, mainName]);
  // Opened from a line's selector: the focus goes to the first field, and back to the selector when the form closes.
  const parentField = useRef<HTMLSelectElement>(null);
  useFocusOnOpen(parentField);
  return (
    <>
      <UnsavedChangesGuard dirty={dirty} />
      <form
        aria-label={t('category.formLabel')}
        onSubmit={(e) => {
          e.preventDefault();
          if (canSubmit && !create.isPending) create.mutate();
        }}
      >
        <label htmlFor="import-category-parent">{t('category.parent')}</label>
        <select id="import-category-parent" ref={parentField} value={parentId} onChange={(e) => setParentId(e.target.value)}>
          <option value="">{t('choose')}</option>
          {mains.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
          <option value={NEW_MAIN}>{t('category.newMain')}</option>
        </select>
        {creatingMain && (
          <>
            <label htmlFor="import-category-main-name">{t('category.mainName')}</label>
            <input id="import-category-main-name" value={mainName} maxLength={100} onChange={(e) => setMainName(e.target.value)} />
          </>
        )}
        <label htmlFor="import-category-name">{t('category.name')}</label>
        <input id="import-category-name" value={name} maxLength={100} onChange={(e) => setName(e.target.value)} />
        <button type="submit" disabled={!canSubmit || create.isPending}>
          {t('category.create')}
        </button>
        <button type="button" onClick={onCancel} disabled={create.isPending}>
          {t('cancel', { ns: 'common' })}
        </button>
        <ErrorAlert error={create.error} />
      </form>
    </>
  );
}
