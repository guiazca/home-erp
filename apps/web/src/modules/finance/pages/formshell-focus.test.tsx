// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { useState } from 'react';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { FormShell } from './FormShell';
import { renderWithClient } from '../../../test-utils';

afterEach(cleanup);

/** A trigger that shows a FormShell with focusOnMount, as the movement forms do. */
function Harness() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>Despesa</button>
      {open && (
        <FormShell title="Nova despesa" pending={false} error={null} onSubmit={() => {}} focusOnMount>
          <input aria-label="Valor" />
        </FormShell>
      )}
      <button onClick={() => setOpen(false)}>Fechar formulário</button>
    </>
  );
}

// UI-013: FormShell has no test for the return of the focus when it closes (the opening was tested).
describe('FormShell returns the focus to its trigger when it closes (UI-013)', () => {
  it('moves the focus back to the trigger after the form is closed', async () => {
    renderWithClient(<Harness />);
    const trigger = screen.getByRole('button', { name: 'Despesa' });
    trigger.focus();
    fireEvent.click(trigger);
    const heading = await screen.findByRole('heading', { name: 'Nova despesa', level: 2 });
    await waitFor(() => expect(document.activeElement).toBe(heading));

    fireEvent.click(screen.getByRole('button', { name: 'Fechar formulário' }));
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Nova despesa' })).toBeNull());
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Despesa' }));
  });
});
