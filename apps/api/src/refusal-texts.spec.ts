import { BadRequestException, ConflictException, type ArgumentsHost } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { expiringBalanceCopy } from './modules/finance/benefit-cards/benefit-expiry';
import { errorText } from './shared/error-catalog';
import { ProblemDetailsFilter } from './platform/http/problem-details.filter';
import { columnProblem } from './modules/finance/imports/csv-parser';
import { moneyText } from './shared/money';

/**
 * ADR-0036: the refusals of ledger, imports and benefit cards send a catalog code,
 * and their Portuguese text lives in packages/i18n. These expectations are the
 * wording the code had before the move: the text must not change, only its place.
 */

function renderDetail(exception: unknown): unknown {
  const json = vi.fn();
  const response = { status: vi.fn(() => ({ type: vi.fn(() => ({ json })) })) };
  const host = {
    switchToHttp: () => ({ getResponse: () => response, getRequest: () => ({ url: '/api/v1/x', method: 'POST' }) }),
  };
  new ProblemDetailsFilter(true).catch(exception, host as unknown as ArgumentsHost);
  return (json.mock.calls[0]![0] as { detail?: unknown }).detail;
}

describe('refusal texts keep their wording after the move to the catalog', () => {
  it.each([
    ['LEDGER_LINES_MIN', undefined, 'Uma transação precisa de pelo menos duas linhas. A partida dobrada não é opcional.'],
    ['LEDGER_LINE_TARGET_EXCLUSIVE', undefined, 'Cada linha tem de referir exatamente uma conta ou uma categoria.'],
    [
      'LEDGER_CURRENCY_NOT_BALANCED',
      { currency: 'EUR', difference: '0,01' },
      'As linhas em EUR não somam zero (diferença de 0,01). Numa operação multimoeda cada moeda tem de fechar contra a sua contrapartida.',
    ],
    [
      'LEDGER_ACCOUNT_ARCHIVED',
      { name: 'Conta Poupança' },
      'A conta "Conta Poupança" está arquivada e não aceita novos movimentos. Reative-a para continuar.',
    ],
    [
      'LEDGER_ACCOUNT_CLOSED',
      { name: 'Conta Poupança' },
      'A conta "Conta Poupança" está encerrada e não aceita novos movimentos. Reative-a para continuar.',
    ],
    [
      'LEDGER_BENEFIT_TRANSFER_OUT',
      undefined,
      'O saldo de um cartão de benefício não pode sair por transferência. Só é aceite carregá-lo a partir de uma conta na mesma moeda.',
    ],
    ['LEDGER_BENEFIT_INCOME', undefined, 'Um cartão de benefício não recebe receitas: registe um carregamento.'],
    ['LEDGER_BENEFIT_KIND_NOT_ALLOWED', undefined, 'Um cartão de benefício não pode pagar nem receber este tipo de movimento.'],
    [
      'BENEFIT_REFUND_EXCEEDS_REMAINING',
      { remaining: '12,50 €' },
      'O estorno excede o que falta estornar desta compra no cartão (12,50 €).',
    ],
    [
      'BENEFIT_REFUND_LINKS_LEFT',
      { left: '3,00 €' },
      'Esta compra já tem reembolsos ligados: só faltam 3,00 €. Desfaça uma ligação para estornar mais.',
    ],
    [
      'BENEFIT_FORM_ALREADY_RECORDED',
      undefined,
      'Este formulário já registou um movimento com dados diferentes. Feche-o, confirme o histórico e registe de novo se for preciso.',
    ],
    [
      'IMPORT_UTF16_REFUSED',
      undefined,
      'O ficheiro parece estar em UTF-16. Grave-o como texto UTF-8 (ou Windows-1252) e carregue-o de novo.',
    ],
    ['IMPORT_COLUMNS_AVAILABLE', { columns: 'Data, Valor' }, 'Colunas disponíveis: Data, Valor.'],
  ])('%s', (code, params, text) => {
    expect(errorText(code, params)).toBe(text);
  });

  it('the benefit alert keeps the title and description that the inbox deduplicates on', () => {
    const copy = expiringBalanceCopy({
      cardName: 'QA Refeicao',
      amount: '12.50',
      currency: 'EUR',
      validUntil: '2026-12-28',
    });
    expect(copy.title).toBe('Saldo alimentação a expirar em 28/12/2026: QA Refeicao');
    expect(copy.description).toBe(`Saldo de ${moneyText('12.50', 'EUR')} com validade até 28/12/2026. Confirme se vai ser usado.`);
  });

  it('a coded refusal sends its code and no text: the client renders the catalog text of its code (ADR-0064)', () => {
    expect(renderDetail(new BadRequestException({ messageCode: 'LEDGER_BENEFIT_INCOME' }))).toBeUndefined();
    expect(errorText('LEDGER_BENEFIT_INCOME')).toBe('Um cartão de benefício não recebe receitas: registe um carregamento.');
    expect(renderDetail(new ConflictException({ messageCode: 'BENEFIT_FORM_ALREADY_RECORDED' }))).toBeUndefined();
    expect(errorText('BENEFIT_FORM_ALREADY_RECORDED')).toBe(
      'Este formulário já registou um movimento com dados diferentes. Feche-o, confirme o histórico e registe de novo se for preciso.',
    );
    expect(renderDetail(new BadRequestException({ messageCode: 'IMPORT_UTF16_REFUSED' }))).toBeUndefined();
    expect(errorText('IMPORT_UTF16_REFUSED')).toBe(
      'O ficheiro parece estar em UTF-16. Grave-o como texto UTF-8 (ou Windows-1252) e carregue-o de novo.',
    );
  });

  it('the column list of a missing column names the headers the file has', () => {
    expect(columnProblem(['Data', 'Valor'], { date: 'Inexistente', description: 'Valor' })).toEqual({
      code: 'IMPORT_COLUMN_MISSING',
      messageParams: { role: 'date', available: 'Colunas disponíveis: Data, Valor.' },
    });
  });
});
