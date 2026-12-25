// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ConfirmDialog } from './ConfirmDialog';

afterEach(() => {
  cleanup();
});

describe('ConfirmDialog while its confirmation is being sent (WEB-14-01)', () => {
  it('«Voltar» does not close the dialog while busy, the same as Escape', () => {
    const onCancel = vi.fn();
    render(<ConfirmDialog title="Remover" confirmLabel="Remover" busy onConfirm={() => {}} onCancel={onCancel} />);

    fireEvent.click(screen.getByRole('button', { name: 'Voltar' }));
    expect(onCancel).not.toHaveBeenCalled();

    fireEvent(document.querySelector('dialog')!, new Event('cancel', { cancelable: true }));
    expect(onCancel).not.toHaveBeenCalled();
  });

  it('«Voltar» closes the dialog when nothing is being sent', () => {
    const onCancel = vi.fn();
    render(<ConfirmDialog title="Remover" confirmLabel="Remover" onConfirm={() => {}} onCancel={onCancel} />);
    fireEvent.click(screen.getByRole('button', { name: 'Voltar' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});
