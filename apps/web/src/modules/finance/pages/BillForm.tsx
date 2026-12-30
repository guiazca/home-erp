import { useRef, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, ApiError, type BillDetail, type Provider } from '../../../lib/api';
import { todayIso } from '../../../lib/format';
import { amountFieldText, amountRule, quantityRule, toApiDecimal, toFieldText } from '../../../lib/amount';
import type { ContractItem } from '../../../lib/contracts';
import { Button, DecimalInput, ErrorAlert, UnsavedChangesGuard, useFocusOnOpen, useIsDirty } from '../../../ui';
import { queryKeys } from '../../../lib/query-keys';

/**
 * Descrição guardada em cada linha de fatura. Dados, não texto de interface:
 * não se traduzem sem uma decisão sobre os dados já gravados.
 */
const BILL_LINE_DESCRIPTIONS = {
  ENERGY: 'Consumo',
  TAX: 'Impostos',
  FIXED_FEE: 'Taxa fixa',
  OTHER: 'Outros encargos',
} as const;
type BillLineType = keyof typeof BILL_LINE_DESCRIPTIONS;

/** Linhas com valor preenchido. Só se convertem ao enviar, como os outros montantes. */
function billLines(amounts: Record<BillLineType, string>, currency: string) {
  const lines = (Object.keys(BILL_LINE_DESCRIPTIONS) as BillLineType[])
    .filter((type) => amounts[type].trim() !== '')
    .map((type) => ({
      description: BILL_LINE_DESCRIPTIONS[type],
      lineType: type,
      amount: toApiDecimal(amounts[type], amountRule(currency, true)),
    }));
  return lines.length > 0 ? lines : undefined;
}

/** Registers a bill, or corrects `bill`: provider, contract and currency stay as they are. */
export function BillForm({
  provider,
  defaultCurrency,
  bill,
  onDone,
}: {
  provider: Provider;
  defaultCurrency: string;
  bill?: BillDetail;
  onDone: () => void;
}) {
  const { t } = useTranslation('utilities');
  const quantity = (stored: string | null | undefined) => toFieldText(stored, 0);
  const lineText = (type: string) =>
    amountFieldText(bill?.lines.find((l) => l.lineType === type)?.amount, bill?.currency ?? defaultCurrency);
  const [periodStart, setStart] = useState(bill?.periodStart ?? '');
  const [periodEnd, setEnd] = useState(bill?.periodEnd ?? '');
  const [issueDate, setIssue] = useState(bill?.issueDate ?? todayIso());
  const [dueDate, setDue] = useState(bill?.dueDate ?? todayIso());
  const [totalAmount, setTotal] = useState(amountFieldText(bill?.totalAmount, bill?.currency ?? defaultCurrency));
  const [currency, setCurrency] = useState(defaultCurrency);
  const [billNumber, setNumber] = useState(bill?.billNumber ?? '');
  const [contractId, setContractId] = useState('');
  const contracts = useQuery<ContractItem[]>({
    queryKey: queryKeys.contracts.all,
    queryFn: () => api.get<ContractItem[]>('/finance/contracts'),
  });
  const ownContracts = (contracts.data ?? []).filter((c) => c.provider.id === provider.id);
  const [consumption, setConsumption] = useState(quantity(bill?.consumption));
  const [unit, setUnit] = useState(
    bill?.consumptionUnit ?? (provider.serviceType === 'water' ? 'm³' : provider.serviceType === 'gas' ? 'm³' : 'kWh'),
  );
  const [previousReading, setPrev] = useState(quantity(bill?.previousReading));
  const [currentReading, setCur] = useState(quantity(bill?.currentReading));
  const [readingKind, setReadingKind] = useState<string>(bill?.readingKind ?? '');
  // Valores por tipo de linha: sem eles, a separação entre consumo, impostos e taxas não existe.
  const initialLines: Record<BillLineType, string> = {
    ENERGY: lineText('ENERGY'),
    TAX: lineText('TAX'),
    FIXED_FEE: lineText('FIXED_FEE'),
    OTHER: lineText('OTHER'),
  };
  const [lineAmounts, setLineAmounts] = useState(initialLines);
  const linesTouched = (Object.keys(initialLines) as BillLineType[]).some((type) => lineAmounts[type] !== initialLines[type]);

  const create = useMutation({
    mutationFn: (allowDuplicate: boolean | void) => {
      const fields = {
        billNumber: billNumber || undefined,
        periodStart,
        periodEnd,
        issueDate,
        dueDate,
        totalAmount: toApiDecimal(totalAmount, amountRule(currency, true)),
        consumption: consumption ? toApiDecimal(consumption, quantityRule(true)) : undefined,
        consumptionUnit: consumption || previousReading || currentReading ? unit : undefined,
        previousReading: previousReading ? toApiDecimal(previousReading, quantityRule(true)) : undefined,
        currentReading: currentReading ? toApiDecimal(currentReading, quantityRule(true)) : undefined,
        readingKind: consumption && readingKind ? readingKind : undefined,
      };
      // Untouched lines are not sent: what the API holds about each one stays.
      return bill
        ? api.patch(`/finance/bills/${bill.id}`, { ...fields, lines: linesTouched ? (billLines(lineAmounts, currency) ?? []) : undefined })
        : api.post('/finance/bills', {
            ...fields,
            providerId: provider.id,
            contractId: contractId || undefined,
            currency,
            lines: billLines(lineAmounts, currency),
            allowDuplicate: allowDuplicate || undefined,
          });
    },
    onSuccess: onDone,
  });
  const duplicate = create.error instanceof ApiError && create.error.problem.messageCode === 'BILL_POSSIBLE_DUPLICATE';

  const dirty = useIsDirty([
    periodStart,
    periodEnd,
    issueDate,
    dueDate,
    totalAmount,
    currency,
    billNumber,
    contractId,
    consumption,
    unit,
    previousReading,
    currentReading,
  ]);
  const heading = useRef<HTMLHeadingElement>(null);
  useFocusOnOpen(heading);
  return (
    <>
      <UnsavedChangesGuard dirty={dirty} />
      <form
        className="card stack"
        style={{ marginBottom: 'var(--space-4)' }}
        onSubmit={(e) => {
          e.preventDefault();
          if (!create.isPending) create.mutate(false);
        }}
      >
        <h2 ref={heading} tabIndex={-1} style={{ margin: 0 }}>
          {t(bill ? 'billForm.editTitle' : 'billForm.title', { provider: provider.name })}
        </h2>
        <ErrorAlert error={contracts.error} />
        <ErrorAlert error={create.error} />
        {duplicate && (
          <div className="row">
            <Button variant="secondary" onClick={() => create.mutate(true)}>
              {t('billForm.registerAnyway')}
            </Button>
          </div>
        )}
        <div className="form-row">
          <div className="field">
            <label htmlFor="b-start">{t('billForm.periodStart')}</label>
            <input id="b-start" type="date" value={periodStart} onChange={(e) => setStart(e.target.value)} required />
          </div>
          <div className="field">
            <label htmlFor="b-end">{t('billForm.periodEnd')}</label>
            <input id="b-end" type="date" value={periodEnd} onChange={(e) => setEnd(e.target.value)} required />
          </div>
          <div className="field">
            <label htmlFor="b-issue">{t('billForm.issueDate')}</label>
            <input id="b-issue" type="date" value={issueDate} onChange={(e) => setIssue(e.target.value)} required />
          </div>
          <div className="field">
            <label htmlFor="b-due">{t('billForm.dueDate')}</label>
            <input id="b-due" type="date" value={dueDate} onChange={(e) => setDue(e.target.value)} required />
          </div>
        </div>
        <div className="form-row">
          {(Object.keys(BILL_LINE_DESCRIPTIONS) as BillLineType[]).map((type) => (
            <div className="field" key={type}>
              <label htmlFor={`b-line-${type}`}>{t('billForm.lineLabel', { label: t(`lineTypes.${type}`), currency })}</label>
              <DecimalInput
                id={`b-line-${type}`}
                value={lineAmounts[type]}
                onChange={(value) => setLineAmounts((prev) => ({ ...prev, [type]: value }))}
                rule={amountRule(currency, true)}
              />
            </div>
          ))}
        </div>
        <div className="form-row">
          {!bill && ownContracts.length > 0 && (
            <div className="field">
              <label htmlFor="b-contract">{t('billForm.contract')}</label>
              <select
                id="b-contract"
                value={contractId}
                onChange={(e) => {
                  setContractId(e.target.value);
                  const chosen = ownContracts.find((c) => c.id === e.target.value);
                  if (chosen) setCurrency(chosen.currency);
                }}
              >
                <option value="">{t('billForm.noContract')}</option>
                {ownContracts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.currency})
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="field">
            <label htmlFor="b-total">{t('billForm.total')}</label>
            <DecimalInput id="b-total" value={totalAmount} onChange={setTotal} rule={amountRule(currency, true)} required />
          </div>
          <div className="field">
            <label htmlFor="b-cur">{t('billForm.currency')}</label>
            <input
              id="b-cur"
              value={currency}
              maxLength={3}
              onChange={(e) => setCurrency(e.target.value.toUpperCase())}
              disabled={Boolean(bill)}
              required
            />
          </div>
          <div className="field">
            <label htmlFor="b-num">{t('billForm.billNumber')}</label>
            <input id="b-num" value={billNumber} maxLength={60} onChange={(e) => setNumber(e.target.value)} />
          </div>
        </div>
        <div className="form-row">
          <div className="field">
            <label htmlFor="b-cons">{t('billForm.consumption')}</label>
            <DecimalInput id="b-cons" value={consumption} onChange={setConsumption} rule={quantityRule(true)} />
          </div>
          <div className="field">
            <label htmlFor="b-unit">{t('billForm.unit')}</label>
            <input id="b-unit" value={unit} maxLength={20} onChange={(e) => setUnit(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="b-reading">{t('billForm.readingKind')}</label>
            <select id="b-reading" value={readingKind} onChange={(e) => setReadingKind(e.target.value)}>
              <option value="">{t('billForm.notIndicated')}</option>
              <option value="ACTUAL">{t('billForm.actual')}</option>
              <option value="ESTIMATED">{t('billForm.estimated')}</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="b-prev">{t('billForm.previousReading')}</label>
            <DecimalInput id="b-prev" value={previousReading} onChange={setPrev} rule={quantityRule(true)} />
          </div>
          <div className="field">
            <label htmlFor="b-curr">{t('billForm.currentReading')}</label>
            <DecimalInput id="b-curr" value={currentReading} onChange={setCur} rule={quantityRule(true)} />
          </div>
        </div>
        <p className="small muted" style={{ margin: 0 }}>
          {t('billForm.note')}
        </p>
        <div className="row">
          <Button type="submit" busy={create.isPending} busyLabel={t(bill ? 'billForm.saving' : 'billForm.submitting')}>
            {t(bill ? 'billForm.save' : 'billForm.submit')}
          </Button>
        </div>
      </form>
    </>
  );
}
