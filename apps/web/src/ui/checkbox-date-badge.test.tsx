// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Badge, Checkbox, DateField } from '.';

afterEach(cleanup);

describe('Checkbox', () => {
  it('links its label and hint to the box and reports the new value', () => {
    const onChange = vi.fn();
    render(<Checkbox label="Mostrar arquivadas" hint="Inclui contas sem movimentos" checked={false} onChange={onChange} />);
    const box = screen.getByRole('checkbox', { name: 'Mostrar arquivadas' });
    expect(box.getAttribute('aria-describedby')).toBeTruthy();
    expect(screen.getByText('Inclui contas sem movimentos').id).toBe(box.getAttribute('aria-describedby'));
    fireEvent.click(box);
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it('passes data-testid to the box', () => {
    render(<Checkbox label="Ativa" checked onChange={() => {}} data-testid="caixa-ativa" />);
    expect(screen.getByTestId('caixa-ativa')).toBeTruthy();
  });
});

describe('DateField', () => {
  it('is a native date input with its label', () => {
    render(<DateField label="Data de vencimento" value="2026-01-15" onChange={() => {}} />);
    const input = screen.getByLabelText<HTMLInputElement>('Data de vencimento');
    expect(input.type).toBe('date');
    expect(input.value).toBe('2026-01-15');
  });
});

describe('Badge', () => {
  it('renders its text with the tone class', () => {
    render(<Badge tone="negative">Em atraso</Badge>);
    const badge = screen.getByText('Em atraso');
    expect(badge.className).toContain('badge--negative');
  });

  it('defaults to the neutral tone and passes data-testid', () => {
    render(<Badge data-testid="etiqueta-estado">Arquivada</Badge>);
    const badge = screen.getByTestId('etiqueta-estado');
    expect(badge.className).toContain('badge--neutral');
    expect(badge.textContent).toBe('Arquivada');
  });
});
