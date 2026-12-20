import type { ReactNode, SelectHTMLAttributes } from 'react';
import { Select } from '../primitives/Input';
import { Field, joinIds } from '../primitives/Field';

export function SelectField({
  label,
  hint,
  value,
  onChange,
  children,
  ...rest
}: Omit<SelectHTMLAttributes<HTMLSelectElement>, 'onChange' | 'id'> & {
  label: string;
  hint?: string;
  value: string;
  onChange: (value: string) => void;
  children: ReactNode;
  'data-testid'?: string;
}) {
  return (
    <Field label={label} hint={hint}>
      {(id, describedBy) => (
        <Select {...rest} id={id} aria-describedby={joinIds(rest['aria-describedby'], describedBy)} value={value} onChange={onChange}>
          {children}
        </Select>
      )}
    </Field>
  );
}
