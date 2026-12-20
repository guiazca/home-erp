import { type Category } from '../lib/api';
import { FREQUENCY_LABELS, type ProviderFull } from '../lib/contracts';
import { amountRule } from '../lib/amount';
import { PersonSelect } from '../lib/people';
import { DecimalInput } from '../ui';
import type { Dispatch, SetStateAction } from 'react';
import type { UseQueryResult } from '@tanstack/react-query';
import type { ContractDraft } from './contract-draft';


type ContractPartiesAndPriceProps = {
  f: ContractDraft;
  set: (key: keyof ContractDraft) => (e: { target: { value: string } }) => void;
  setF: Dispatch<SetStateAction<ContractDraft>>;
  providers: ProviderFull[];
  categories: UseQueryResult<Category[], Error>;
  fixed: boolean;
  stored: { contractedAmount: string; discountAmount: string; toleranceAmount: string };
};

/** The parties, the category and the price of the contract. */
export function ContractPartiesAndPrice({ f, set, setF, providers, categories, fixed, stored }: ContractPartiesAndPriceProps) {
  return (
    <>
      <div className="field">
        <label htmlFor="ct-provider">Fornecedor</label>
        <select id="ct-provider" value={f.providerId} onChange={set('providerId')} required>
          {providers
            .filter((p) => p.isActive || p.id === f.providerId)
            .map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
        </select>
      </div>
      <div className="field">
        <label htmlFor="ct-name">Nome do contrato</label>
        <input id="ct-name" value={f.name} onChange={set('name')} required maxLength={120} />
      </div>
      <div className="field">
        <label htmlFor="ct-category">Categoria</label>
        <select id="ct-category" value={f.categoryId} onChange={set('categoryId')}>
          <option value="">Sem categoria</option>
          {(categories.data ?? [])
            .filter((c) => c.type === 'EXPENSE' && c.parentId)
            .map((c) => (
              <option key={c.id} value={c.id}>
                {c.path}
              </option>
            ))}
        </select>
      </div>
      <PersonSelect label="Titular do contrato" value={f.holderPersonId} onChange={(v) => setF({ ...f, holderPersonId: v })} emptyLabel="Não indicado" />
      <PersonSelect label="Responsável pela despesa" value={f.responsiblePersonId} onChange={(v) => setF({ ...f, responsiblePersonId: v })} emptyLabel="Despesa partilhada" />
      <div className="field">
        <label htmlFor="ct-pricetype">Natureza</label>
        <select id="ct-pricetype" value={f.priceType} onChange={set('priceType')}>
          <option value="FIXED">Valor fixo</option>
          <option value="VARIABLE">Valor variável</option>
        </select>
      </div>
      <div className="field">
        <label htmlFor="ct-currency">Moeda</label>
        <input id="ct-currency" value={f.currency} onChange={set('currency')} required pattern="[A-Za-z]{3}" maxLength={3} />
      </div>
      <div className="field">
        <label htmlFor="ct-frequency">Periodicidade</label>
        <select id="ct-frequency" value={f.frequency} onChange={set('frequency')}>
          {Object.entries(FREQUENCY_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </div>
      {fixed && (
        <>
          <div className="field">
            <label htmlFor="ct-amount">Valor por período, sem desconto</label>
            <DecimalInput id="ct-amount" value={f.contractedAmount} onChange={(v) => setF({ ...f, contractedAmount: v })} rule={amountRule(f.currency)} prefilled={stored.contractedAmount} />
          </div>
          <div className="field">
            <label htmlFor="ct-discount">Desconto por período</label>
            <DecimalInput id="ct-discount" value={f.discountAmount} onChange={(v) => setF({ ...f, discountAmount: v })} rule={amountRule(f.currency)} prefilled={stored.discountAmount} placeholder="Opcional" />
          </div>
          <div className="field">
            <label htmlFor="ct-promo">Desconto válido até</label>
            <input id="ct-promo" type="date" value={f.promoEndsOn} onChange={set('promoEndsOn')} />
          </div>
        </>
      )}
    </>
  );
}
