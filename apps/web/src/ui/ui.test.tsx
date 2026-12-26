// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import {
  Alert,
  Button,
  ConfirmDialog,
  DataTable,
  DecimalInput,
  EmptyState,
  ErrorAlert,
  FormCard,
  Input,
  Loading,
  MoneyField,
  NavMenu,
  QueryState,
  Select,
  SelectField,
  StatCard,
  TextField,
  problemMessage,
} from '.';
import { ApiError } from '../lib/api';
import { withDataRouter } from '../test-utils';
import { amountRule } from '../lib/amount';

afterEach(cleanup);

/** Estados e componentes que antes só eram vistos através de outros (contrato A1, plano 05 L1). */
describe('componentes sem teste direto', () => {
  it('Alert: erro anuncia-se como alert; aviso e informação como status', () => {
    const { rerender } = render(<Alert>Falhou</Alert>);
    expect(screen.getByRole('alert').textContent).toBe('Falhou');
    rerender(<Alert tone="warning">Atenção</Alert>);
    expect(screen.getByRole('status').className).toContain('alert--warning');
    rerender(<Alert tone="info">Nota</Alert>);
    expect(screen.getByRole('status').className).toContain('alert--info');
  });

  it('Loading: anuncia o texto de carregamento, com etiqueta própria se for dada', () => {
    const { rerender } = render(<Loading />);
    expect(screen.getByRole('status').textContent).toBe('A carregar…');
    rerender(<Loading label="A calcular saldos…" />);
    expect(screen.getByRole('status').textContent).toBe('A calcular saldos…');
  });

  it('EmptyState: mostra o título e, opcionalmente, uma explicação', () => {
    const { rerender } = render(<EmptyState title="Sem movimentos" />);
    expect(screen.getByText('Sem movimentos')).toBeTruthy();
    rerender(<EmptyState title="Sem movimentos">Importe um extrato.</EmptyState>);
    expect(screen.getByText('Importe um extrato.')).toBeTruthy();
  });

  it('StatCard: rótulo e valor; o tom é aplicado ao valor', () => {
    render(<StatCard label="Saldo" value="1 234,00 €" tone="negative" hint="Exemplo" />);
    expect(screen.getByText('Saldo')).toBeTruthy();
    expect(screen.getByText('1 234,00 €').className).toContain('negative');
    expect(screen.getByText('Exemplo')).toBeTruthy();
  });

  it('SelectField: tem nome acessível e funde a descrição do chamador com a ajuda', () => {
    render(
      <>
        <span id="externa">Aviso do chamador</span>
        <SelectField label="Conta" hint="Onde fica o saldo" value="a" onChange={() => {}} aria-describedby="externa">
          <option value="a">Conta exemplo</option>
        </SelectField>
      </>,
    );
    const select = screen.getByLabelText('Conta');
    const ids = select.getAttribute('aria-describedby')!.split(' ');
    expect(ids).toHaveLength(2);
    expect(ids).toContain('externa');
    expect(ids.map((id) => document.getElementById(id)?.textContent)).toContain('Onde fica o saldo');
  });

  it('TextField: a descrição do chamador não substitui a ajuda do campo', () => {
    render(<TextField label="Nome" hint="Como aparece" value="" onChange={() => {}} aria-describedby="externa" />);
    const ids = screen.getByLabelText('Nome').getAttribute('aria-describedby')!.split(' ');
    expect(ids).toContain('externa');
    expect(ids).toHaveLength(2);
  });

  it('DecimalInput: valor ilegível marca o campo como inválido e explica porquê', () => {
    const onChange = vi.fn();
    render(<DecimalInput aria-label="Valor" value="x" onChange={onChange} rule={amountRule('EUR')} />);
    const input = screen.getByLabelText('Valor');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.getAttribute('inputmode')).toBe('decimal');
    expect(document.getElementById(input.getAttribute('aria-describedby')!)?.textContent).not.toBe('');
  });

  it('problemMessage: sem erro devolve null; falha de rede tem mensagem própria', () => {
    expect(problemMessage(null)).toBeNull();
    expect(problemMessage(new Error('rede'))).toBe('Não foi possível contactar o servidor.');
  });
});

describe('primitivas de campo (Input, Select)', () => {
  it('Input: sem rótulo, anuncia valor inválido e entrega a referência ao pai', () => {
    const ref = { current: null as HTMLInputElement | null };
    const onChange = vi.fn();
    render(<Input aria-label="Código" ref={ref} value="x" invalid onChange={onChange} />);
    const input = screen.getByLabelText('Código');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(ref.current).toBe(input);
    fireEvent.change(input, { target: { value: 'y' } });
    expect(onChange).toHaveBeenCalledWith('y');
  });

  it('Input sem invalid não anuncia erro', () => {
    render(<Input aria-label="Código" value="ok" onChange={() => {}} />);
    expect(screen.getByLabelText('Código').hasAttribute('aria-invalid')).toBe(false);
  });

  it('Select: sem rótulo, devolve o valor escolhido e anuncia inválido', () => {
    const onChange = vi.fn();
    render(
      <Select aria-label="Tipo" value="a" invalid onChange={onChange}>
        <option value="a">A</option>
        <option value="b">B</option>
      </Select>,
    );
    const select = screen.getByLabelText('Tipo');
    expect(select.getAttribute('aria-invalid')).toBe('true');
    fireEvent.change(select, { target: { value: 'b' } });
    expect(onChange).toHaveBeenCalledWith('b');
  });

  it('MoneyField funde a descrição do chamador com a ajuda e a nota do montante (não as substitui)', () => {
    render(<MoneyField label="Valor" currency="EUR" value="x" hint="Sem IVA" onChange={() => {}} aria-describedby="externa" />);
    const ids = screen.getByLabelText('Valor').getAttribute('aria-describedby')!.split(' ');
    expect(ids).toHaveLength(3);
    expect(ids).toContain('externa');
    expect(ids.map((id) => document.getElementById(id)?.textContent)).toContain('Sem IVA');
  });
});

describe('ConfirmDialog em envio', () => {
  it('busy desativa a confirmação e não aceita submissão nem Escape', () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(<ConfirmDialog title="Anular?" confirmLabel="Anular" busy onConfirm={onConfirm} onCancel={onCancel} />);
    const button = screen.getByRole<HTMLButtonElement>('button', { name: 'A confirmar…' });
    expect(button.disabled).toBe(true);
    const dialog = screen.getByRole('dialog', { hidden: true });
    fireEvent(dialog, new Event('cancel', { cancelable: true }));
    fireEvent.submit(dialog.querySelector('form')!);
    expect(onCancel).not.toHaveBeenCalled();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('abre com showModal quando o navegador o implementa (o foco preso é verificado no browser)', () => {
    const showModal = vi.fn();
    Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true, value: showModal });
    try {
      render(<ConfirmDialog title="Anular?" confirmLabel="Anular" onConfirm={() => {}} onCancel={() => {}} />);
      expect(showModal).toHaveBeenCalledOnce();
    } finally {
      delete (HTMLDialogElement.prototype as Partial<HTMLDialogElement>).showModal;
    }
  });
});

describe('ui components', () => {
  it('Button: busy disables and keeps its own text unless a busy label is given; defaults to type=button', () => {
    render(<Button busy>Eliminar</Button>);
    const button = screen.getByRole<HTMLButtonElement>('button', { name: 'Eliminar' });
    expect(button.disabled).toBe(true);
    expect(button.type).toBe('button');
  });

  it('Button: shows the busy label that the action gives', () => {
    render(
      <Button busy busyLabel="A verificar…">
        Verificar
      </Button>,
    );
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'A verificar…' }).disabled).toBe(true);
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
    const error = new ApiError(
      { type: 'x', title: 'Pedido inválido', status: 400, detail: 'Campos inválidos.', errors: { name: ['name é obrigatório'] } },
      400,
    );
    const { rerender } = render(
      withDataRouter(
        <FormCard title="Criar" onSubmit={onSubmit} error={error}>
          <span />
        </FormCard>,
      ),
    );
    expect(screen.getByRole('alert').textContent).toContain('name é obrigatório');
    fireEvent.submit(screen.getByRole('form', { name: 'Criar' }));
    rerender(
      withDataRouter(
        <FormCard title="Criar" onSubmit={onSubmit} pending>
          <span />
        </FormCard>,
      ),
    );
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

  it('QueryState shows a failed read as an error even without an error value (#134)', () => {
    render(<QueryState query={{ data: undefined, isError: true, error: null }}>{() => <p>dados</p>}</QueryState>);
    expect(screen.getByRole('alert').textContent).toBe('Não foi possível carregar os dados.');
    expect(screen.queryByText('dados')).toBeNull();
  });

  it('QueryState keeps cached data visible but warns when the refresh failed (#135)', () => {
    const { rerender } = render(
      <QueryState<string> query={{ data: 'saldo 10,00', isError: false, error: null }}>{(d) => <p>{d}</p>}</QueryState>,
    );
    expect(screen.queryByText(/não foi possível atualizar/i)).toBeNull();
    rerender(<QueryState<string> query={{ data: 'saldo 10,00', isError: true, error: new Error('x') }}>{(d) => <p>{d}</p>}</QueryState>);
    expect(screen.getByText('saldo 10,00')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe('Estes dados podem estar desatualizados: não foi possível atualizá-los.');
  });

  it('DataTable names the table and labels every cell for the narrow layout', () => {
    render(
      <DataTable caption="Pessoas" rows={[{ id: '1', n: 'A' }]} rowKey={(r) => r.id} columns={[{ header: 'Nome', cell: (r) => r.n }]} />,
    );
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
    render(withDataRouter(<NavMenu groups={[{ title: 'Dia a dia', links: [{ to: '/', label: 'Dashboard' }] }]} />));
    const toggle = screen.getByRole('button', { name: 'Menu' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    fireEvent.keyDown(screen.getByRole('navigation', { name: 'Principal' }), { key: 'Escape' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(screen.getByRole('list', { name: 'Dia a dia' })).toBeTruthy();
  });

  it('NavMenu gives focus back to its toggle when Escape closes it from a link (UI-013)', () => {
    render(withDataRouter(<NavMenu groups={[{ title: 'Dia a dia', links: [{ to: '/', label: 'Dashboard' }] }]} />));
    const toggle = screen.getByRole('button', { name: 'Menu' });
    fireEvent.click(toggle);
    const link = screen.getByRole('link', { name: 'Dashboard' });
    link.focus();
    fireEvent.keyDown(link, { key: 'Escape' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    // The nav is hidden on narrow screens: focus left on its link would be lost.
    expect(document.activeElement).toBe(toggle);
  });

  it('NavMenu closes with Escape when the menu was opened by its toggle (WEB-14-11)', () => {
    render(withDataRouter(<NavMenu groups={[{ title: 'Dia a dia', links: [{ to: '/', label: 'Dashboard' }] }]} />));
    const toggle = screen.getByRole('button', { name: 'Menu' });
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    // Focus stays on the toggle after a click, outside the nav: Escape must still close the menu.
    toggle.focus();
    fireEvent.keyDown(toggle, { key: 'Escape' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(toggle);
  });

  it('FormCard moves focus to the error alert when a submit fails (UI-013)', () => {
    const { rerender } = render(
      withDataRouter(
        <FormCard title="Criar" onSubmit={vi.fn()}>
          <span />
        </FormCard>,
      ),
    );
    const submit = screen.getByRole('button', { name: 'Guardar' });
    submit.focus();
    const error = new ApiError({ type: 'x', title: 'Pedido inválido', status: 400, detail: 'Campos inválidos.' }, 400);
    rerender(
      withDataRouter(
        <FormCard title="Criar" onSubmit={vi.fn()} error={error}>
          <span />
        </FormCard>,
      ),
    );
    expect(document.activeElement).toBe(screen.getByRole('alert'));
  });
});

// A double click must not send a form twice, even when the answer arrives between the two clicks.
describe('Button: submit and double click', () => {
  it('submits once for a double click and keeps single clicks and the keyboard working', () => {
    const submit = vi.fn((e: { preventDefault: () => void }) => e.preventDefault());
    render(
      <form onSubmit={submit}>
        <Button type="submit">Criar</Button>
      </form>,
    );
    const button = screen.getByRole('button', { name: 'Criar' });

    fireEvent.click(button, { detail: 1 });
    fireEvent.click(button, { detail: 2 });
    expect(submit).toHaveBeenCalledTimes(1);
    fireEvent.click(button, { detail: 0 });
    expect(submit).toHaveBeenCalledTimes(2);
  });
});
