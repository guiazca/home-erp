import { useRef, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, type Category, type Me } from '../../../lib/api';
import { type ContractItem, type ProviderFull } from '../../../lib/contracts';
import { formatDate, civilDateOf, formatMoney, todayIso } from '../../../lib/format';
import { amountFieldText, amountRule, toApiDecimal } from '../../../lib/amount';
import { Button, ErrorAlert, UnsavedChangesGuard, useFocusOnOpen, useIsDirty } from '../../../ui';
import { ContractPartiesAndPrice } from './ContractPartiesAndPrice';
import { ContractPriceChange } from './ContractPriceChange';
import { ContractTermsFields } from './ContractTermsFields';
import type { ContractDraft, LockPreset } from './contract-draft';
import { useContractRefresh } from './contract-refresh';
import { usePagedHistory } from './use-paged-history';
import { queryKeys } from '../../../lib/query-keys';

function lockPresetOf(contract: ContractItem | null): LockPreset {
  if (!contract?.lockInUntil) return 'NONE';
  const months = contract.lockInMonths;
  return months === 6 || months === 12 || months === 24 ? (String(months) as LockPreset) : 'CUSTOM';
}

/** The date the field shows. A fixed duration shows the end the API stored, while it is unchanged. */
function lockInShownFor(preset: LockPreset, contract: ContractItem | null, typed: string, startDate: string): string {
  if (preset === 'CUSTOM') return typed;
  if (preset === 'NONE' || !contract?.lockInUntil || lockPresetOf(contract) !== preset) return '';
  // The stored end belongs to the stored start date: once the start changes, the API counts a new end on save.
  return startDate === contract.startDate ? contract.lockInUntil : '';
}

/** What the request says about the lock-in. A fixed duration is sent as months: the API counts the end. */
function lockInFieldsFor(preset: LockPreset, typed: string, empty: null | undefined) {
  if (preset === 'NONE') return { lockInUntil: empty };
  if (preset === 'CUSTOM') return { lockInUntil: typed || empty };
  // eslint-disable-next-line no-restricted-syntax -- meses de fidelização, não é montante
  return { lockInMonths: Number(preset) };
}

export function ContractForm({
  me,
  contract,
  providers,
  onDone,
}: {
  me: Me;
  contract: ContractItem | null;
  providers: ProviderFull[];
  onDone: () => void;
}) {
  const { t } = useTranslation('contracts');
  const refresh = useContractRefresh();
  const categories = useQuery<Category[]>({
    queryKey: queryKeys.categories.all,
    queryFn: () => api.get<Category[]>('/finance/categories/flat'),
  });
  const [stored] = useState(() => ({
    contractedAmount: contract ? amountFieldText(contract.contractedAmount, contract.currency) : '',
    discountAmount: contract ? amountFieldText(contract.discountAmount, contract.currency) : '',
    toleranceAmount: contract ? amountFieldText(contract.toleranceAmount, contract.currency) : '0',
  }));
  const [f, setF] = useState<ContractDraft>({
    providerId: contract?.provider.id ?? providers.find((p) => p.isActive)?.id ?? '',
    name: contract?.name ?? '',
    categoryId: contract?.category?.id ?? '',
    holderPersonId: contract?.holderPersonId ?? '',
    responsiblePersonId: contract?.responsiblePersonId ?? '',
    priceType: contract?.priceType ?? 'FIXED',
    contractedAmount: stored.contractedAmount,
    currency: contract?.currency ?? me.household.baseCurrency,
    frequency: contract?.frequency ?? 'MONTHLY',
    startDate: contract?.startDate ?? todayIso(),
    endDate: contract?.endDate ?? '',
    lockInUntil: contract?.lockInUntil ?? '',
    noticePeriodDays: contract?.noticePeriodDays == null ? '' : String(contract.noticePeriodDays),
    autoRenew: contract?.autoRenew ?? false,
    documentUrl: contract?.documentUrl ?? '',
    discountAmount: stored.discountAmount,
    promoEndsOn: contract?.promoEndsOn ?? '',
    toleranceAmount: stored.toleranceAmount,
    customerRef: '',
    isActive: contract?.isActive ?? true,
  });
  const set = (key: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [key]: e.target.value });
  // Lock-in: a fixed duration follows the start date; «custom» keeps a typed date.
  const [lockPreset, setLockPreset] = useState<LockPreset>(() => lockPresetOf(contract));
  const lockInShown = lockInShownFor(lockPreset, contract, f.lockInUntil, f.startDate);
  const fixed = f.priceType === 'FIXED';
  // A change of price starts on a date (D13): earlier periods keep their price.
  const [initialPrice] = useState(() => [f.priceType, f.contractedAmount, f.discountAmount, f.promoEndsOn, f.toleranceAmount].join('|'));
  const priceChanged =
    Boolean(contract) && [f.priceType, f.contractedAmount, f.discountAmount, f.promoEndsOn, f.toleranceAmount].join('|') !== initialPrice;
  const [priceFrom, setPriceFrom] = useState(todayIso());
  const [confirmPast, setConfirmPast] = useState(false);
  const lastPrice = contract?.priceHistory?.filter((v) => !v.superseded).at(-1)?.effectiveFrom;

  const save = useMutation({
    mutationFn: () => {
      // Empty optional fields clear the value on edit and are omitted on create.
      const empty = contract ? null : undefined;
      const common = {
        providerId: f.providerId,
        name: f.name,
        categoryId: f.categoryId || empty,
        holderPersonId: f.holderPersonId || empty,
        responsiblePersonId: f.responsiblePersonId || empty,
        priceType: f.priceType,
        contractedAmount:
          fixed && f.contractedAmount ? toApiDecimal(f.contractedAmount, amountRule(f.currency), stored.contractedAmount) : empty,
        discountAmount: fixed && f.discountAmount ? toApiDecimal(f.discountAmount, amountRule(f.currency), stored.discountAmount) : empty,
        promoEndsOn: f.promoEndsOn || empty,
        toleranceAmount: toApiDecimal(f.toleranceAmount || '0', amountRule(f.currency), stored.toleranceAmount),
        currency: f.currency.toUpperCase(),
        frequency: f.frequency,
        startDate: f.startDate,
        endDate: f.endDate || empty,
        ...lockInFieldsFor(lockPreset, f.lockInUntil, empty),
        // Notice period in days: empty clears it on edit. Range checked by the API.
        // eslint-disable-next-line no-restricted-syntax -- dias de aviso, não é montante
        noticePeriodDays: f.noticePeriodDays === '' ? empty : Number(f.noticePeriodDays),
        autoRenew: f.autoRenew,
        documentUrl: f.documentUrl.trim() || empty,
        // The API only returns a masked reference: send it only when typed again.
        customerRef: f.customerRef || undefined,
      };
      return contract
        ? api.patch(`/finance/contracts/${contract.id}`, {
            ...common,
            isActive: f.isActive,
            ...(priceChanged ? { priceEffectiveFrom: priceFrom, confirmPastPrice: confirmPast || undefined } : {}),
          })
        : api.post('/finance/contracts', common);
    },
    onSuccess: () => {
      refresh();
      onDone();
    },
  });

  // WEB-05-02: the lock-in preset is part of the form too; choosing a fixed duration alone is a change.
  const dirty = useIsDirty([JSON.stringify(f), priceFrom, confirmPast, lockPreset]);
  const heading = useRef<HTMLHeadingElement>(null);
  useFocusOnOpen(heading);
  return (
    <>
      <UnsavedChangesGuard dirty={dirty} />
      <form
        className="card"
        style={{ marginBottom: 'var(--space-4)' }}
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <h2 ref={heading} tabIndex={-1}>
          {contract ? t('form.editTitle') : t('form.createTitle')}
        </h2>
        <ErrorAlert error={save.error} />
        <ErrorAlert error={categories.error} />
        <div className="form-row">
          <ContractPartiesAndPrice
            f={f}
            set={set}
            setF={setF}
            providers={providers}
            categories={categories}
            fixed={fixed}
            stored={stored}
          />
          <ContractTermsFields
            f={f}
            set={set}
            setF={setF}
            stored={stored}
            contract={contract}
            lockPreset={lockPreset}
            setLockPreset={setLockPreset}
            lockInUntil={lockInShown}
          />
        </div>
        {priceChanged && (
          <ContractPriceChange
            priceFrom={priceFrom}
            setPriceFrom={setPriceFrom}
            confirmPast={confirmPast}
            setConfirmPast={setConfirmPast}
            lastPrice={lastPrice}
          />
        )}
        <div className="row">
          <Button type="submit" busy={save.isPending} busyLabel={t('saving')}>
            {contract ? t('save') : t('form.create')}
          </Button>
          <Button type="button" variant="secondary" onClick={onDone}>
            {t('cancel')}
          </Button>
        </div>
        {contract && Boolean(contract.priceHistory?.length) && <PriceHistory contract={contract} locale={me.household.locale} />}
        {contract && <History contractId={contract.id} locale={me.household.locale} />}
      </form>
    </>
  );
}

function PriceHistory({ contract, locale }: { contract: ContractItem; locale: string }) {
  const { t } = useTranslation('contracts');
  const prices = contract.priceHistory ?? [];
  return (
    <details style={{ marginTop: 'var(--space-3)' }}>
      <summary>{t('priceHistory.summary', { count: prices.length })}</summary>
      <ul className="small muted">
        {prices.map((v, index) => (
          <li key={index}>
            {t('priceHistory.entry', {
              date: formatDate(v.effectiveFrom, locale),
              price:
                v.priceType === 'VARIABLE'
                  ? t('priceHistory.variable')
                  : v.contractedAmount
                    ? formatMoney(v.contractedAmount, contract.currency, locale)
                    : t('priceHistory.noValue'),
              discount: v.discountAmount
                ? t('priceHistory.discount', {
                    amount: formatMoney(v.discountAmount, contract.currency, locale),
                    until: v.discountEndsOn ? t('priceHistory.discountUntil', { date: formatDate(v.discountEndsOn, locale) }) : '',
                  })
                : '',
              tolerance: formatMoney(v.toleranceAmount, contract.currency, locale),
              superseded: v.superseded ? t('priceHistory.superseded') : '',
            })}
          </li>
        ))}
      </ul>
    </details>
  );
}

interface HistoryEvent {
  action: string;
  occurredAt: string;
  changes: string | null;
}

/** Audit trail of the contract, page by page (DE-12): «Mostrar mais» reads the next page. */
function History({ contractId, locale }: { contractId: string; locale: string }) {
  const { t } = useTranslation('contracts');
  const history = usePagedHistory<HistoryEvent>(
    queryKeys.contractHistory.ofContract(contractId),
    `/finance/contracts/${contractId}/history`,
  );
  const changes = (history.data?.pages.flatMap((p) => p.items) ?? []).filter((h) => h.changes);
  if (history.isLoading) return <div className="small muted">{t('loading')}</div>;
  // A page may hold only untracked events: the next page can still hold a price change, so the
  // button stays whenever there is a next page, and the error alert is only for a real error.
  if (changes.length === 0 && !history.hasNextPage) {
    return history.isError ? <ErrorAlert error={history.error} /> : <div className="small muted">{t('history.empty')}</div>;
  }
  return (
    <details style={{ marginTop: 'var(--space-3)' }}>
      <summary>{t('history.summary', { count: changes.length })}</summary>
      <ul className="small muted">
        {changes.map((h, index) => (
          // The list only grows at the end; an occurredAt can repeat when one save writes two events (WEB-05-11).
          <li key={index}>
            {formatDate(civilDateOf(h.occurredAt), locale)} — {h.changes}
          </li>
        ))}
      </ul>
      {history.hasNextPage && (
        <Button variant="secondary" className="small" disabled={history.isFetchingNextPage} onClick={() => void history.fetchNextPage()}>
          {t('history.more')}
        </Button>
      )}
      <ErrorAlert error={history.error} />
    </details>
  );
}
