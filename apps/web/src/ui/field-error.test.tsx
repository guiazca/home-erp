// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { Field } from './index';

describe('Field with a validation message (#153)', () => {
  it('shows the message next to the field and links it to the input', () => {
    render(
      <Field label="Montante" error="Montante inválido.">
        {(id, describedBy, invalid) => <input id={id} aria-describedby={describedBy} aria-invalid={invalid} />}
      </Field>,
    );
    const input = screen.getByLabelText('Montante');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    const described = document.getElementById(input.getAttribute('aria-describedby')!.split(' ').at(-1)!);
    expect(described?.textContent).toBe('Montante inválido.');
    cleanup();
  });

  it('keeps the hint and marks nothing invalid when there is no message', () => {
    render(
      <Field label="Nota" hint="Opcional">
        {(id, describedBy, invalid) => <input id={id} aria-describedby={describedBy} aria-invalid={invalid} />}
      </Field>,
    );
    const input = screen.getByLabelText('Nota');
    expect(input.getAttribute('aria-invalid')).toBeNull();
    expect(screen.getByText('Opcional')).toBeTruthy();
    cleanup();
  });
});
