import { useId, type InputHTMLAttributes, type ReactNode } from 'react';
import { joinIds } from '../primitives/Field';

/** A yes/no choice with its label beside the box. The label is the text the user reads. */
export function Checkbox({
  label,
  hint,
  checked,
  onChange,
  'data-testid': testId,
  ...rest
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'type' | 'checked' | 'id'> & {
  label: ReactNode;
  hint?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  'data-testid'?: string;
}) {
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;
  return (
    <div className="checkbox">
      <input
        {...rest}
        id={id}
        type="checkbox"
        checked={checked}
        data-testid={testId}
        aria-describedby={joinIds(rest['aria-describedby'], hintId)}
        onChange={(e) => onChange(e.target.checked)}
      />
      <div>
        <label htmlFor={id}>{label}</label>
        {hint && (
          <span id={hintId} className="small muted">
            {hint}
          </span>
        )}
      </div>
    </div>
  );
}
