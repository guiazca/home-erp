import { Input } from '../primitives/Input';
import { Field, joinIds } from '../primitives/Field';
import type { ComponentProps } from 'react';

export type InputProps = Omit<ComponentProps<typeof Input>, 'id'> & {
  label: string;
  hint?: string;
  /** Validation message of this field, from the server (#153). */
  error?: string;
  'data-testid'?: string;
};

export function TextField({ label, hint, error, invalid, ...rest }: InputProps) {
  return (
    <Field label={label} hint={hint} error={error}>
      {(id, describedBy, errorInvalid) => (
        <Input {...rest} id={id} invalid={invalid || errorInvalid} aria-describedby={joinIds(rest['aria-describedby'], describedBy)} />
      )}
    </Field>
  );
}
