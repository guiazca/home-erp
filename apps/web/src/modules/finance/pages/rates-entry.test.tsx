// @vitest-environment jsdom
/**
 * Taxa de câmbio: o campo lê o que a pessoa escreve e envia à API o número que
 * ela quis dizer. A vírgula marca as decimais (como no resto da aplicação); sem
 * vírgula, o ponto é a vírgula decimal, como sempre foi.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { RatesPage } from './RatesPage';
import { ME, mockApi, renderWithClient } from '../../../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// A person who also keeps money in reais: that is what the «from» field starts with.
const BRL_ME = { ...ME, preferences: { country: null, language: null, currency: 'BRL', timezone: null, startPage: null } };

const routes = { 'GET /finance/exchange-rates': { body: { items: [], nextCursor: null } } };

/** Types a rate, submits the form, and returns the rate the API was sent (or null when nothing was sent). */
async function submitRate(text: string) {
  cleanup();
  const calls = mockApi({ ...routes, 'POST /finance/exchange-rates': { status: 201, body: { id: 'r1' } } });
  renderWithClient(<RatesPage me={BRL_ME} />);
  fireEvent.change(screen.getByLabelText('Taxa (1 BRL = ? EUR)'), { target: { value: text } });
  fireEvent.change(screen.getByLabelText('Fonte'), { target: { value: 'Fonte ficticia' } });
  const button = screen.getByRole('button', { name: 'Registar taxa' });
  if ((button as HTMLButtonElement).disabled) return { sent: null, calls };
  fireEvent.click(button);
  await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
  return { sent: (calls.find((c) => c.method === 'POST')!.body as { rate: string }).rate, calls };
}

describe('RatesPage — predefinições (FIN-055)', () => {
  it('não assume uma moeda de origem sem preferência da pessoa', () => {
    mockApi(routes);
    renderWithClient(<RatesPage me={ME} />);
    expect(screen.getByLabelText<HTMLInputElement>('De').value).toBe('');
    expect(screen.getByLabelText<HTMLInputElement>('Para').value).toBe('EUR');
  });
});

// WEB-07-01: only refusals of the server were shown; without a connection the button just came back.
describe('RatesPage — sem ligação', () => {
  it('avisa e mantém o que foi escrito', async () => {
    mockApi({ ...routes, 'POST /finance/exchange-rates': () => Promise.reject(new TypeError('Failed to fetch')) });
    renderWithClient(<RatesPage me={BRL_ME} />);
    fireEvent.change(screen.getByLabelText('Taxa (1 BRL = ? EUR)'), { target: { value: '0,165' } });
    fireEvent.change(screen.getByLabelText('Fonte'), { target: { value: 'Fonte ficticia' } });
    fireEvent.click(screen.getByRole('button', { name: 'Registar taxa' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/contactar o servidor/);
    expect(screen.getByLabelText<HTMLInputElement>('Taxa (1 BRL = ? EUR)').value).toBe('0,165');
  });
});

describe('RatesPage — formato da taxa', () => {
  it('a vírgula é a vírgula decimal: «0,165» e «1.234,5» chegam à API como 0.165 e 1234.5', async () => {
    expect((await submitRate('0,165')).sent).toBe('0.165');
    expect((await submitRate('1.234,5')).sent).toBe('1234.5');
  });

  it('sem vírgula, o ponto continua a ser a vírgula decimal: «1.165» é 1.165, não 1165', async () => {
    expect((await submitRate('1.165')).sent).toBe('1.165');
    expect((await submitRate('0.1650')).sent).toBe('0.1650');
  });

  it('diz como leu o valor quando há separadores: «1.165» aparece como «Lido como 1,165»', () => {
    mockApi({ ...routes });
    renderWithClient(<RatesPage me={BRL_ME} />);
    fireEvent.change(screen.getByLabelText('Taxa (1 BRL = ? EUR)'), { target: { value: '1.165' } });

    expect(screen.getByText('Lido como 1,165.')).toBeTruthy();
  });

  it('um valor que não se lê não é enviado e o campo diz porquê', async () => {
    const { sent } = await submitRate('0,16,5');
    expect(sent).toBeNull();
    expect(screen.getByText(/Não é possível ler este valor/)).toBeTruthy();
  });

  it('mais de 12 casas decimais é recusado antes de ir à API', async () => {
    const { sent } = await submitRate('0,1234567890123');
    expect(sent).toBeNull();
    expect(screen.getByText(/no máximo 12 casas decimais/)).toBeTruthy();
  });
});
