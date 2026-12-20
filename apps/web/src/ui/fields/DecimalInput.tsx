import { useEffect, useId, useRef, type InputHTMLAttributes } from 'react';
import { amountRule, readField, type DecimalRule } from '../../lib/amount';
import { Input } from '../primitives/Input';
import { Field, joinIds } from '../primitives/Field';

type DecimalInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value' | 'pattern' | 'type'> & {
  value: string;
  onChange: (value: string) => void;
  rule: DecimalRule;
  /** What the field was filled with from a stored value; see `readField`. */
  prefilled?: string;
  'data-testid'?: string;
};

/**
 * The one decimal input of the application. The browser blocks the form while
 * the text cannot be read exactly, and the reason is shown. When thousands
 * separators were read, the number understood is shown too: never silently.
 * The value stays the typed text. Without a label: use `MoneyField` for a labelled one.
 */
export function DecimalInput({ value, onChange, rule, prefilled, ...rest }: DecimalInputProps) {
  const ref = useRef<HTMLInputElement>(null);
  const noteId = useId();
  const reading = value.trim() === '' ? null : readField(value, rule, prefilled);
  const error = reading && !reading.ok ? reading.error : '';
  const understood = reading?.ok && reading.grouped ? `Lido como ${reading.value.replace('.', ',')}${rule.unit ? ` ${rule.unit}` : ''}.` : '';
  useEffect(() => {
    ref.current?.setCustomValidity(error);
  }, [error]);
  const note = error || understood;
  return (
    <>
      <Input
        {...rest}
        ref={ref}
        value={value}
        inputMode="decimal"
        invalid={Boolean(error)}
        aria-describedby={joinIds(rest['aria-describedby'], note ? noteId : undefined)}
        onChange={onChange}
      />
      {note && (
        <span id={noteId} className={error ? 'small negative' : 'small muted'} aria-live="polite">
          {note}
        </span>
      )}
    </>
  );
}

export function MoneyField({
  label,
  hint,
  currency,
  signed,
  prefilled,
  placeholder = '0,00',
  ...rest
}: Omit<DecimalInputProps, 'rule' | 'id'> & { label: string; hint?: string; currency: string; signed?: boolean }) {
  return (
    <Field label={label} hint={hint}>
      {(id, describedBy) => (
        <DecimalInput
          {...rest}
          id={id}
          aria-describedby={joinIds(rest['aria-describedby'], describedBy)}
          placeholder={placeholder}
          prefilled={prefilled}
          rule={amountRule(currency, signed)}
        />
      )}
    </Field>
  );
}
