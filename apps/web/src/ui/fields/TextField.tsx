import { Input } from '../primitives/Input';
import { Field, joinIds } from '../primitives/Field';
import type { ComponentProps } from 'react';

type InputProps = Omit<ComponentProps<typeof Input>, 'id'> & {
  label: string;
  hint?: string;
};

export function TextField({ label, hint, ...rest }: InputProps) {
  return (
    <Field label={label} hint={hint}>
      {(id, describedBy) => <Input {...rest} id={id} aria-describedby={joinIds(rest['aria-describedby'], describedBy)} />}
    </Field>
  );
}
