// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { DiscardCharge } from './DiscardCharge';
import { ME, mockApi, renderWithClient } from '../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('discarding a charge (D17)', () => {
  it('asks for a reason and sends nothing before it', async () => {
    const calls = mockApi({ 'POST /recurring/charges/c1/dismiss': { status: 201, body: {} } });
    const done = vi.fn();
    renderWithClient(<DiscardCharge chargeId="c1" label="Ginásio" onDone={done} />);
    fireEvent.click(screen.getByRole('button', { name: 'Descartar a cobrança Ginásio' }));
    const dialog = screen.getByRole('dialog');
    expect(calls).toHaveLength(0);
    fireEvent.change(within(dialog).getByLabelText(/Motivo/), { target: { value: 'contrato cancelado' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Descartar cobrança' }));
    await waitFor(() => expect(calls[0]?.body).toEqual({ reason: 'contrato cancelado' }));
    await waitFor(() => expect(done).toHaveBeenCalled());
  });
});

describe('discarding a charge for a read-only member (issue #152)', () => {
  it('offers no discard button', () => {
    mockApi({});
    const { container } = renderWithClient(<DiscardCharge chargeId="c1" label="Ginásio" />, { ...ME, readOnly: true });
    expect(screen.queryByRole('button', { name: 'Descartar a cobrança Ginásio' })).toBeNull();
    expect(container.textContent).toBe('');
  });
});
