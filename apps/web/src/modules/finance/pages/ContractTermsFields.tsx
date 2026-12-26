import { useTranslation } from 'react-i18next';
import { type ContractItem } from '../../../lib/contracts';
import { amountRule } from '../../../lib/amount';
import { DecimalInput } from '../../../ui';
import type { Dispatch, SetStateAction } from 'react';
import type { ContractDraft, LockPreset } from './contract-draft';

/** Longest notice period accepted, in days (WEB-05-17: the API's limit, named here). */
const NOTICE_MAX_DAYS = 730;

type ContractTermsFieldsProps = {
  f: ContractDraft;
  set: (key: keyof ContractDraft) => (e: { target: { value: string } }) => void;
  setF: Dispatch<SetStateAction<ContractDraft>>;
  stored: { contractedAmount: string; discountAmount: string; toleranceAmount: string };
  contract: ContractItem | null;
  lockPreset: LockPreset;
  setLockPreset: Dispatch<SetStateAction<LockPreset>>;
  lockInUntil: string;
};

/** Dates, lock-in, notice, renewal, document, reference and state of the contract. */
export function ContractTermsFields({ f, set, setF, stored, contract, lockPreset, setLockPreset, lockInUntil }: ContractTermsFieldsProps) {
  const { t } = useTranslation('contractsTerms');
  return (
    <>
      <div className="field">
        <label htmlFor="ct-tolerance">{t('toleranceLabel')}</label>
        <DecimalInput
          id="ct-tolerance"
          value={f.toleranceAmount}
          onChange={(v) => setF({ ...f, toleranceAmount: v })}
          rule={amountRule(f.currency)}
          prefilled={stored.toleranceAmount}
        />
      </div>
      <div className="field">
        <label htmlFor="ct-start">{t('startLabel')}</label>
        <input id="ct-start" type="date" value={f.startDate} onChange={set('startDate')} required />
      </div>
      <div className="field">
        <label htmlFor="ct-end">{t('endLabel')}</label>
        <input id="ct-end" type="date" value={f.endDate} onChange={set('endDate')} />
      </div>
      <div className="field">
        <label htmlFor="ct-lock-preset">{t('lockPresetLabel')}</label>
        <select
          id="ct-lock-preset"
          value={lockPreset}
          onChange={(e) => {
            const next = e.target.value as LockPreset;
            // Switching to a typed date keeps the date the fixed duration gave.
            if (next === 'CUSTOM') setF({ ...f, lockInUntil });
            setLockPreset(next);
          }}
        >
          <option value="NONE">{t('lockPresetNone')}</option>
          <option value="6">{t('lockPreset6')}</option>
          <option value="12">{t('lockPreset12')}</option>
          <option value="24">{t('lockPreset24')}</option>
          <option value="CUSTOM">{t('lockPresetCustom')}</option>
        </select>
      </div>
      <div className="field">
        <label htmlFor="ct-lockin">{t('lockInLabel')}</label>
        <input
          id="ct-lockin"
          type="date"
          value={lockInUntil}
          disabled={lockPreset !== 'CUSTOM'}
          aria-describedby={lockPreset !== 'CUSTOM' && lockPreset !== 'NONE' && lockInUntil === '' ? 'ct-lockin-hint' : undefined}
          onChange={(e) => {
            setLockPreset('CUSTOM');
            setF({ ...f, lockInUntil: e.target.value });
          }}
        />
        {lockPreset !== 'CUSTOM' && lockPreset !== 'NONE' && lockInUntil === '' && (
          <span id="ct-lockin-hint" className="small muted">
            {t('lockInComputed')}
          </span>
        )}
      </div>
      <div className="field">
        <label htmlFor="ct-notice">{t('noticeLabel')}</label>
        <input
          id="ct-notice"
          type="number"
          inputMode="numeric"
          min={0}
          max={NOTICE_MAX_DAYS}
          step={1}
          value={f.noticePeriodDays}
          onChange={set('noticePeriodDays')}
          placeholder={t('noticePlaceholder')}
        />
      </div>
      <div className="field">
        <label htmlFor="ct-autorenew">
          <input id="ct-autorenew" type="checkbox" checked={f.autoRenew} onChange={(e) => setF({ ...f, autoRenew: e.target.checked })} />{' '}
          {t('autoRenewLabel')}
        </label>
      </div>
      <div className="field">
        <label htmlFor="ct-doc">{t('documentLabel')}</label>
        <input
          id="ct-doc"
          type="url"
          value={f.documentUrl}
          aria-describedby="ct-doc-hint"
          onChange={set('documentUrl')}
          maxLength={2048}
          placeholder={t('documentPlaceholder')}
        />
        <p id="ct-doc-hint" className="small muted">
          {t('documentHint')}
        </p>
      </div>
      <div className="field">
        <label htmlFor="ct-ref">{t('customerRefLabel')}</label>
        <input
          id="ct-ref"
          value={f.customerRef}
          onChange={set('customerRef')}
          maxLength={80}
          placeholder={contract?.customerRef ?? t('customerRefPlaceholder')}
        />
      </div>
      {contract && (
        <div className="field">
          <label htmlFor="ct-active">{t('stateLabel')}</label>
          <select id="ct-active" value={f.isActive ? '1' : '0'} onChange={(e) => setF({ ...f, isActive: e.target.value === '1' })}>
            <option value="1">{t('stateActive')}</option>
            <option value="0">{t('stateTerminated')}</option>
          </select>
        </div>
      )}
    </>
  );
}
