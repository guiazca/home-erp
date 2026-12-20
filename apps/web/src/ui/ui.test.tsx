// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import {
  Alert,
  Badge,
  Button,
  Checkbox,
  ConfirmDialog,
  DateField,
  DataTable,
  DecimalInput,
  EmptyState,
  ErrorAlert,
  FormCard,
  Loading,
  MoneyField,
  NavMenu,
  QueryState,
  SelectField,
  StatCard,
  TextField,
  problemMessage,
  useFieldIds,
} from '.';
import { ApiError } from '../lib/api';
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

  it('FormCard shows extra actions after the submit and cancel buttons', () => {
    const onArchive = vi.fn();
    render(
      <FormCard title="Editar" onSubmit={() => {}} onCancel={() => {}} actions={<button type="button" onClick={onArchive}>Arquivar</button>}>
        <span />
      </FormCard>,
    );
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Guardar', 'Cancelar', 'Arquivar']);
    fireEvent.click(screen.getByRole('button', { name: 'Arquivar' }));
    expect(onArchive).toHaveBeenCalledOnce();
  });

  it('useFieldIds links a raw input to its hint, with ids that differ between fields', () => {
    function RawField({ hint }: { hint: string }) {
      const { id, hintId } = useFieldIds(hint);
      return (
        <>
          <label htmlFor={id}>Quantia</label>
          <input id={id} aria-describedby={hintId} />
          <span id={hintId}>{hint}</span>
        </>
      );
    }
    render(
      <>
        <RawField hint="Em euros" />
        <RawField hint="Em dólares" />
      </>,
    );
    const fields = screen.getAllByLabelText('Quantia');
    const firstDescribedBy = fields[0]!.getAttribute('aria-describedby')!;
    expect(firstDescribedBy).not.toBe(fields[1]!.getAttribute('aria-describedby'));
    expect(document.getElementById(firstDescribedBy)?.textContent).toBe('Em euros');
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

describe('campos de data, caixas e etiquetas', () => {
  it('DateField: é um campo de data com nome acessível; o valor é o dia ISO escrito', () => {
    const onChange = vi.fn();
    render(<DateField label="Vencimento" value="2026-01-15" onChange={onChange} />);
    const input = screen.getByLabelText<HTMLInputElement>('Vencimento');
    expect(input.type).toBe('date');
    expect(input.value).toBe('2026-01-15');
    fireEvent.change(input, { target: { value: '2026-02-01' } });
    expect(onChange).toHaveBeenCalledWith('2026-02-01');
  });

  it('Checkbox: a etiqueta é o nome acessível, a ajuda é descrição, e o valor é booleano', () => {
    const onChange = vi.fn();
    render(<Checkbox label="Mostrar arquivadas" hint="Inclui as antigas" checked={false} onChange={onChange} />);
    const box = screen.getByLabelText<HTMLInputElement>('Mostrar arquivadas');
    expect(box.type).toBe('checkbox');
    expect(box.checked).toBe(false);
    expect(document.getElementById(box.getAttribute('aria-describedby')!)?.textContent).toBe('Inclui as antigas');
    fireEvent.click(box);
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it('Checkbox: a descrição do chamador soma-se à ajuda, sem a substituir', () => {
    render(<Checkbox label="Aceito" hint="Ajuda" checked onChange={() => {}} aria-describedby="externa" />);
    const ids = screen.getByLabelText('Aceito').getAttribute('aria-describedby')!.split(' ');
    expect(ids).toContain('externa');
    expect(ids).toHaveLength(2);
  });

  it('Badge: mostra o texto com o tom escolhido e neutro por omissão', () => {
    const { rerender } = render(<Badge>Pago</Badge>);
    expect(screen.getByText('Pago').className).toBe('badge badge--neutral');
    rerender(<Badge tone="negative">Em atraso</Badge>);
    expect(screen.getByText('Em atraso').className).toBe('badge badge--negative');
  });
});
