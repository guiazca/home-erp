// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { useState } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ConfirmDialog } from './patterns/ConfirmDialog';

afterEach(cleanup);

/** A trigger that opens a ConfirmDialog, as the pages do (ConfirmDialog is mounted only while asked). */
function Harness() {
  const [asking, setAsking] = useState(false);
  return (
    <>
      <button onClick={() => setAsking(true)}>Remover</button>
      {asking && (
        <ConfirmDialog
          title="Remover?"
          confirmLabel="Remover"
          danger
          onConfirm={() => setAsking(false)}
          onCancel={() => setAsking(false)}
        />
      )}
    </>
  );
}

// UI-013: a dialog that closes must give the focus back to the element that opened it (the native
// focus trap and Escape are not verifiable in jsdom: they are checked in the browser).
describe('ConfirmDialog returns the focus to its opener (UI-013)', () => {
  it('returns the focus to the trigger when the dialog is closed', async () => {
    render(<Harness />);
    const trigger = screen.getByRole('button', { name: 'Remover' });
    trigger.focus();
    fireEvent.click(trigger);
    fireEvent.click(await screen.findByRole('button', { name: 'Voltar' }));
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Remover?' })).toBeNull());
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Remover' }));
  });
});

/** As after voiding a record: confirming removes the row that held the trigger, at once or on the next refetch. */
function VoidHarness({ later }: { later: boolean }) {
  const [asking, setAsking] = useState(false);
  const [voided, setVoided] = useState(false);
  return (
    <main>
      {!voided && <button onClick={() => setAsking(true)}>Anular</button>}
      {asking && (
        <ConfirmDialog
          title="Anular?"
          confirmLabel="Confirmar anulação"
          onConfirm={() => {
            setAsking(false);
            if (later) setTimeout(() => setVoided(true), 20);
            else setVoided(true);
          }}
          onCancel={() => setAsking(false)}
        />
      )}
    </main>
  );
}

describe('ConfirmDialog when its opener is gone', () => {
  it.each([
    ['at once', false],
    ['after a refetch', true],
  ])('moves the focus to the page content when the trigger is removed %s', async (_, later) => {
    render(<VoidHarness later={later} />);
    const trigger = screen.getByRole('button', { name: 'Anular' });
    trigger.focus();
    fireEvent.click(trigger);
    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar anulação' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Anular' })).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('main')));
  });
});
