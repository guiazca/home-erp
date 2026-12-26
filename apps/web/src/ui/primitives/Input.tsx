import { forwardRef, type InputHTMLAttributes, type SelectHTMLAttributes } from 'react';

// The text input and the select every field is built on. Neither has a label or a
// business rule; whoever renders them joins its own `aria-describedby` with the notes.

type InputElementProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange'> & {
  value: string;
  onChange: (value: string) => void;
  /** The value cannot be used as typed: sets aria-invalid. */
  invalid?: boolean;
};

export const Input = forwardRef<HTMLInputElement, InputElementProps>(function Input({ onChange, invalid, ...rest }, ref) {
  return <input {...rest} ref={ref} aria-invalid={invalid || undefined} onChange={(e) => onChange(e.target.value)} />;
});

type SelectElementProps = Omit<SelectHTMLAttributes<HTMLSelectElement>, 'onChange'> & {
  value: string;
  onChange: (value: string) => void;
  invalid?: boolean;
};

export const Select = forwardRef<HTMLSelectElement, SelectElementProps>(function Select({ onChange, invalid, children, ...rest }, ref) {
  return (
    <select {...rest} ref={ref} aria-invalid={invalid || undefined} onChange={(e) => onChange(e.target.value)}>
      {children}
    </select>
  );
});
