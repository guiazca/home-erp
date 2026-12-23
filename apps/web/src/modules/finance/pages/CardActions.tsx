import { ConfirmDialog, DecimalInput, UnsavedChangesGuard, useIsDirty } from '../../../ui';
import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, ApiError, type Account, type CardSummary } from '../../../lib/api';
import { PersonSelect } from '../../../lib/people';
import { amountFieldText, amountRule, toApiDecimal } from '../../../lib/amount';

export function CardActions({ card, accounts, writable }: { card: CardSummary; accounts: Account[]; writable: boolean }) {
  const { t } = useTranslation('cards');
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(card.name);
  const [storedLimit] = useState(() => amountFieldText(card.creditLimit, card.currency));
  const [limit, setLimit] = useState(storedLimit);
  const [holder, setHolder] = useState(card.holderPersonId ?? '');
  const [paymentAccountId, setPaymentAccountId] = useState(card.paymentAccount?.id ?? '');
  const archived = card.status !== 'ACTIVE';

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['cards'] });
    void queryClient.invalidateQueries({ queryKey: ['accounts'] });
    void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
  };

  const save = useMutation({
    mutationFn: () =>
      api.patch(`/finance/cards/${card.id}`, {
        name: name.trim(),
        creditLimit: limit.trim() ? toApiDecimal(limit, amountRule(card.currency), storedLimit) : null,
        paymentAccountId: paymentAccountId || null,
        ...(holder !== (card.holderPersonId ?? '') ? { holderPersonId: holder || null } : {}),
      }),
    onSuccess: () => {
      refresh();
      setEditing(false);
    },
  });
  const toggle = useMutation({
    mutationFn: () => api.post(`/finance/cards/${card.id}/${archived ? 'reactivate' : 'archive'}`),
    onSuccess: refresh,
  });

  const [asking, setAsking] = useState(false);
  const onToggle = () => setAsking(true);
  const confirmation = asking && (
    <ConfirmDialog
      title={archived ? t('actions.reactivateTitle', { name: card.name }) : t('actions.archiveTitle', { name: card.name })}
      confirmLabel={archived ? t('actions.reactivate') : t('actions.archive')}
      onCancel={() => setAsking(false)}
      onConfirm={() => {
        setAsking(false);
        toggle.mutate();
      }}
    >
      <p>{archived ? t('actions.reactivateBody') : t('actions.archiveBody')}</p>
    </ConfirmDialog>
  );

  const err = save.error ?? toggle.error;
  const problem = err instanceof ApiError ? err.problem : null;

  const dirty = useIsDirty([name, limit, holder, paymentAccountId]);
  if (!writable) return null;

  return (
    <div style={{ marginTop: 'var(--space-3)' }}>
      {confirmation}
      {problem && (
        <div className="alert alert--error" role="alert">
          {problem.detail ?? problem.title}
        </div>
      )}
      <button className="secondary" onClick={() => setEditing(!editing)} aria-expanded={editing}>
        {editing ? t('actions.cancelEdit') : t('actions.edit')}
      </button>{' '}
      <button className="secondary" onClick={onToggle} disabled={toggle.isPending}>
        {archived ? t('actions.reactivate') : t('actions.archive')}
      </button>
      {editing && (
        <>
          <UnsavedChangesGuard dirty={dirty} />
          <form
            style={{ marginTop: 'var(--space-3)' }}
            onSubmit={(e) => {
              e.preventDefault();
              save.mutate();
            }}
          >
            <div className="form-row">
              <div className="field">
                <label htmlFor={`cn-${card.id}`}>{t('form.name')}</label>
                <input id={`cn-${card.id}`} value={name} onChange={(e) => setName(e.target.value)} required maxLength={100} autoFocus />
              </div>
              <div className="field">
                <label htmlFor={`cl-${card.id}`}>{t('form.limit')}</label>
                <DecimalInput
                  id={`cl-${card.id}`}
                  value={limit}
                  onChange={setLimit}
                  rule={amountRule(card.currency)}
                  prefilled={storedLimit}
                  placeholder={t('actions.noLimit')}
                />
              </div>
              <div className="field">
                <label htmlFor={`cp-${card.id}`}>{t('form.paymentAccount')}</label>
                <select id={`cp-${card.id}`} value={paymentAccountId} onChange={(e) => setPaymentAccountId(e.target.value)}>
                  <option value="">{t('form.noPaymentAccount')}</option>
                  {card.paymentAccount && !accounts.some((a) => a.id === card.paymentAccount?.id) && (
                    <option value={card.paymentAccount.id}>{t('actions.archivedAccount', { name: card.paymentAccount.name })}</option>
                  )}
                  {accounts
                    .filter((a) => a.kind === 'ASSET' && a.type !== 'MEAL_BENEFIT')
                    .map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                </select>
              </div>
              <PersonSelect label={t('form.holder')} value={holder} onChange={setHolder} />
            </div>
            <p className="small muted">{t('actions.fieldsNote')}</p>
            <button type="submit" disabled={save.isPending || !name.trim()}>
              {save.isPending ? t('actions.saving') : t('actions.save')}
            </button>
          </form>
        </>
      )}
    </div>
  );
}
