import { type ContractItem } from '../lib/contracts';
import { amountRule } from '../lib/amount';
import { DecimalInput } from '../ui';
import type { Dispatch, SetStateAction } from 'react';
import type { ContractDraft, LockPreset } from './contract-draft';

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
  return (
    <>
      <div className="field">
        <label htmlFor="ct-tolerance">Diferença tolerada (sem alerta)</label>
        <DecimalInput id="ct-tolerance" value={f.toleranceAmount} onChange={(v) => setF({ ...f, toleranceAmount: v })} rule={amountRule(f.currency)} prefilled={stored.toleranceAmount} />
      </div>
      <div className="field">
        <label htmlFor="ct-start">Início</label>
        <input id="ct-start" type="date" value={f.startDate} onChange={set('startDate')} required />
      </div>
      <div className="field">
        <label htmlFor="ct-end">Fim</label>
        <input id="ct-end" type="date" value={f.endDate} onChange={set('endDate')} />
      </div>
      <div className="field">
        <label htmlFor="ct-lock-preset">Fidelização</label>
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
          <option value="NONE">Sem fidelização</option>
          <option value="6">6 meses</option>
          <option value="12">12 meses</option>
          <option value="24">24 meses</option>
          <option value="CUSTOM">Data personalizada</option>
        </select>
      </div>
      <div className="field">
        <label htmlFor="ct-lockin">Fim da fidelização</label>
        <input
          id="ct-lockin"
          type="date"
          value={lockInUntil}
          disabled={lockPreset !== 'CUSTOM'}
          onChange={(e) => {
            setLockPreset('CUSTOM');
            setF({ ...f, lockInUntil: e.target.value });
          }}
        />
        {lockPreset !== 'CUSTOM' && lockPreset !== 'NONE' && lockInUntil === '' && (
          <span className="small muted">Calculada a partir da data de início ao guardar.</span>
        )}
      </div>
      <div className="field">
        <label htmlFor="ct-notice">Pré-aviso (dias)</label>
        <input id="ct-notice" type="number" inputMode="numeric" min={0} max={730} step={1} value={f.noticePeriodDays} onChange={set('noticePeriodDays')} placeholder="Opcional" />
      </div>
      <div className="field">
        <label htmlFor="ct-autorenew">
          <input id="ct-autorenew" type="checkbox" checked={f.autoRenew} onChange={(e) => setF({ ...f, autoRenew: e.target.checked })} /> Renovação automática
        </label>
      </div>
      <div className="field">
        <label htmlFor="ct-doc">Ligação ao documento</label>
        <input id="ct-doc" type="url" value={f.documentUrl} onChange={set('documentUrl')} maxLength={2048} placeholder="https://… Opcional" />
        <p className="small muted">
          Link web para o documento onde está guardado (Paperless-ngx, NAS, etc.). O ficheiro não é copiado. Caminhos locais não abrem no browser.
        </p>
      </div>
      <div className="field">
        <label htmlFor="ct-ref">Referência de cliente</label>
        <input id="ct-ref" value={f.customerRef} onChange={set('customerRef')} maxLength={80} placeholder={contract?.customerRef ?? 'Opcional'} />
      </div>
      {contract && (
        <div className="field">
          <label htmlFor="ct-active">Estado</label>
          <select id="ct-active" value={f.isActive ? '1' : '0'} onChange={(e) => setF({ ...f, isActive: e.target.value === '1' })}>
            <option value="1">Ativo</option>
            <option value="0">Terminado</option>
          </select>
        </div>
      )}
    </>
  );
}
