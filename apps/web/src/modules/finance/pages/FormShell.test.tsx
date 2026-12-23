// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { withDataRouter } from '../../../test-utils';
import { FormShell } from './FormShell';

describe('FormShell', () => {
  it('moves focus to the error alert when a submit fails (UI-013)', () => {
    const { rerender } = render(
      withDataRouter(
        <FormShell title="Despesa" onSubmit={() => {}} pending={false} error={null}>
          <input aria-label="Descrição" />
        </FormShell>,
      ),
    );
    const submit = screen.getByRole('button', { name: 'Guardar' });
    submit.focus();
    rerender(
      withDataRouter(
        <FormShell title="Despesa" onSubmit={() => {}} pending={false} error={{ title: 'Pedido inválido', status: 400 }}>
          <input aria-label="Descrição" />
        </FormShell>,
      ),
    );
    expect(document.activeElement).toBe(screen.getByRole('alert'));
  });
});
