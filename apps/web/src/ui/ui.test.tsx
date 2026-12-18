// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { Button, ConfirmDialog, DataTable, ErrorAlert, FormCard, MoneyField, NavMenu, QueryState, TextField } from '.';
import { ApiError } from '../lib/api';

afterEach(cleanup);

describe('ui components', () => {
  it('Button: busy disables and says what is happening; defaults to type=button', () => {
    render(<Button busy>Guardar</Button>);
    const button = screen.getByRole<HTMLButtonElement>('button', { name: 'A guardar…' });
    expect(button.disabled).toBe(true);
    expect(button.type).toBe('button');
  });

  it('fields have an accessible name and hint; MoneyField keeps the typed string', () => {
    const onChange = vi.fn();
    render(
      <>
        <TextField label="Nome" hint="Como aparece" value="" onChange={() => {}} />
        <MoneyField label="Valor" currency="EUR" value="" onChange={onChange} />
      </>,
    );
    const name = screen.getByLabelText('Nome');
    expect(document.getElementById(name.getAttribute('aria-describedby')!)!.textContent).toBe('Como aparece');
    fireEvent.change(screen.getByLabelText('Valor'), { target: { value: '12,50' } });
    expect(onChange).toHaveBeenCalledWith('12,50');
    expect(screen.getByLabelText('Valor').getAttribute('inputmode')).toBe('decimal');
  });

  it('FormCard is named by its title, shows field errors and ignores a double submit', () => {
    const onSubmit = vi.fn();
    const error = new ApiError({ type: 'x', title: 'Pedido inválido', status: 400, detail: 'Campos inválidos.', errors: { name: ['name é obrigatório'] } }, 400);
    const { rerender } = render(<FormCard title="Criar" onSubmit={onSubmit} error={error}><span /></FormCard>);
    expect(screen.getByRole('alert').textContent).toContain('name é obrigatório');
    fireEvent.submit(screen.getByRole('form', { name: 'Criar' }));
    rerender(<FormCard title="Criar" onSubmit={onSubmit} pending><span /></FormCard>);
    fireEvent.submit(screen.getByRole('form', { name: 'Criar' }));
    expect(onSubmit).toHaveBeenCalledOnce();
  });

  it('QueryState and ErrorAlert cover loading, error and data', () => {
    const { rerender } = render(<QueryState query={{ data: undefined, isError: false, error: null }}>{() => <p>dados</p>}</QueryState>);
    expect(screen.getByRole('status').textContent).toBe('A carregar…');
    rerender(<QueryState query={{ data: undefined, isError: true, error: new Error('x') }}>{() => <p>dados</p>}</QueryState>);
    expect(screen.getByRole('alert').textContent).toBe('Não foi possível contactar o servidor.');
    rerender(<QueryState<string> query={{ data: 'ok', isError: false, error: null }}>{(d) => <p>{d}</p>}</QueryState>);
    expect(screen.getByText('ok')).toBeTruthy();
    rerender(<ErrorAlert error={null} />);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('QueryState keeps cached data visible but warns when the refresh failed (#135)', () => {
    const { rerender } = render(<QueryState<string> query={{ data: 'saldo 10,00', isError: false, error: null }}>{(d) => <p>{d}</p>}</QueryState>);
    expect(screen.queryByText(/não foi possível atualizar/i)).toBeNull();
    rerender(<QueryState<string> query={{ data: 'saldo 10,00', isError: true, error: new Error('x') }}>{(d) => <p>{d}</p>}</QueryState>);
    expect(screen.getByText('saldo 10,00')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe('Estes dados podem estar desatualizados: não foi possível atualizá-los.');
  });

  it('DataTable names the table and labels every cell for the narrow layout', () => {
    render(<DataTable caption="Pessoas" rows={[{ id: '1', n: 'A' }]} rowKey={(r) => r.id} columns={[{ header: 'Nome', cell: (r) => r.n }]} />);
    expect(screen.getByRole('table', { name: 'Pessoas' })).toBeTruthy();
    expect(screen.getByRole('cell').getAttribute('data-label')).toBe('Nome');
  });

  it('ConfirmDialog needs a reason when asked, and Escape cancels without confirming', () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(<ConfirmDialog title="Anular?" confirmLabel="Anular" reasonLabel="Motivo" onConfirm={onConfirm} onCancel={onCancel} />);
    const dialog = screen.getByRole('dialog', { hidden: true });
    expect(screen.getByLabelText<HTMLInputElement>('Motivo').required).toBe(true);
    fireEvent(dialog, new Event('cancel', { cancelable: true }));
    expect(onCancel).toHaveBeenCalledOnce();
    fireEvent.change(screen.getByLabelText('Motivo'), { target: { value: '  engano ' } });
    fireEvent.submit(dialog.querySelector('form')!);
    expect(onConfirm).toHaveBeenCalledWith('engano');
  });

  it('NavMenu groups links and exposes the menu state', () => {
    render(
      <MemoryRouter>
        <NavMenu groups={[{ title: 'Dia a dia', links: [{ to: '/', label: 'Dashboard' }] }]} />
      </MemoryRouter>,
    );
    const toggle = screen.getByRole('button', { name: 'Menu' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    fireEvent.keyDown(screen.getByRole('navigation', { name: 'Principal' }), { key: 'Escape' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(screen.getByRole('list', { name: 'Dia a dia' })).toBeTruthy();
  });
});
