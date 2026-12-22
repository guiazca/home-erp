// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ConfirmDialog } from './patterns/ConfirmDialog';

afterEach(cleanup);

// Regression (QA 1.2, D4): with a two-character reason the confirm button stayed enabled
// and a click gave no feedback at all.
describe('ConfirmDialog with a required reason', () => {
  it('keeps confirm disabled under three characters and says why', () => {
    const onConfirm = vi.fn();
    render(
      <ConfirmDialog title="Anular?" confirmLabel="Anular movimento" reasonLabel="Motivo" onConfirm={onConfirm} onCancel={() => {}} />,
    );
    const button = screen.getByRole<HTMLButtonElement>('button', { name: 'Anular movimento' });
    const reason = screen.getByLabelText(/Motivo/);

    expect(button.disabled).toBe(true);
    fireEvent.change(reason, { target: { value: 'ab' } });
    expect(button.disabled).toBe(true);
    expect(screen.getByText('O motivo tem de ter pelo menos 3 caracteres.')).toBeTruthy();

    fireEvent.change(reason, { target: { value: 'abc' } });
    expect(button.disabled).toBe(false);
    expect(screen.queryByText('O motivo tem de ter pelo menos 3 caracteres.')).toBeNull();
    fireEvent.click(button);
    expect(onConfirm).toHaveBeenCalledWith('abc');
  });

  it('does not count spaces as characters', () => {
    render(<ConfirmDialog title="Anular?" confirmLabel="Anular movimento" reasonLabel="Motivo" onConfirm={() => {}} onCancel={() => {}} />);
    fireEvent.change(screen.getByLabelText(/Motivo/), { target: { value: '  a  ' } });
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Anular movimento' }).disabled).toBe(true);
  });
});
