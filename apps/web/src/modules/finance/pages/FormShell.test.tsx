// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { withDataRouter } from '../../../test-utils';
import { FormShell } from './FormShell';
import { ApiError, NetworkError } from '../../../lib/api';
import { problemMessage } from '../../../ui';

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

  const show = (error: unknown) =>
    render(
      withDataRouter(
        <FormShell title="Despesa" onSubmit={() => {}} pending={false} error={error}>
          <input aria-label="Descrição" />
        </FormShell>,
      ),
    );

  it('says what the server code says, not a guess from the status (FIN-047)', () => {
    cleanup();
    show(new ApiError({ type: 'x', title: 'Indisponível', status: 503, messageCode: 'TRANSACTION_TIMEOUT' }, 503));

    expect(screen.getByRole('alert').textContent).not.toContain('manutenção');
    expect(screen.getByRole('alert').textContent).toContain(
      problemMessage(new ApiError({ type: 'x', title: 'x', status: 503, messageCode: 'TRANSACTION_TIMEOUT' }, 503))!,
    );
  });

  it('says that the request got no answer (FIN-048)', () => {
    cleanup();
    show(new NetworkError('Ligação perdida.'));

    expect(screen.getByRole('alert').textContent).toContain('Ligação perdida.');
  });
});
