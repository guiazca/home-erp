import { describe, expect, it, vi } from 'vitest';
import { generateIdempotencyKey, translateError } from './idempotency';

describe('generateIdempotencyKey', () => {
  it('gera chaves no formato aceite pela API: 8 a 80 caracteres, letras, dígitos, hífen e sublinhado', () => {
    for (let i = 0; i < 50; i++) {
      const key = generateIdempotencyKey();
      expect(key.length).toBeGreaterThanOrEqual(8);
      expect(key.length).toBeLessThanOrEqual(80);
      expect(key).toMatch(/^[A-Za-z0-9_-]+$/);
    }
  });

  it('gera 128 bits aleatórios em hexadecimal (WEB-02-10: um só gerador, com entropia criptográfica)', () => {
    const key = generateIdempotencyKey();
    expect(key).toMatch(/^[0-9a-f]{32}$/);
  });

  it('usa o gerador criptográfico, não Math.random', () => {
    const random = vi.spyOn(Math, 'random');
    try {
      generateIdempotencyKey();
      expect(random).not.toHaveBeenCalled();
    } finally {
      random.mockRestore();
    }
  });

  it('não repete chaves em gerações sucessivas', () => {
    const keys = new Set(Array.from({ length: 500 }, () => generateIdempotencyKey()));
    expect(keys.size).toBe(500);
  });
});

describe('translateError', () => {
  it('sem erro devolve a mensagem genérica', () => {
    expect(translateError(undefined as unknown as { status?: number })).toBe('Erro desconhecido');
  });

  it.each([
    [409, 'Esta chave já foi usada com dados diferentes. Revise o formulário.'],
    [408, 'Tempo limite ultrapassado. Verifique a sua ligação e tente novamente.'],
    [504, 'Servidor indisponível. Tente novamente em alguns momentos.'],
    [503, 'Serviço em manutenção. Tente novamente em alguns momentos.'],
    [502, 'Ligação perdida. Tente novamente.'],
    [500, 'Erro no servidor. Tente novamente.'],
  ])('traduz o estado HTTP %i para português', (status, message) => {
    expect(translateError({ status, detail: 'texto original' })).toBe(message);
  });

  it('o estado HTTP tem prioridade sobre o detalhe do problema', () => {
    expect(translateError({ status: 409, detail: 'o valor é negativo' })).toBe(
      'Esta chave já foi usada com dados diferentes. Revise o formulário.',
    );
  });

  it('reconhece padrões do detalhe, sem distinguir maiúsculas', () => {
    expect(translateError({ status: 422, detail: 'O Valor é NEGATIVO' })).toBe('O valor não pode ser negativo.');
    expect(translateError({ detail: 'Categoria inexistente' })).toBe('A categoria escolhida não é válida para este tipo de movimento.');
    expect(translateError({ detail: 'moeda diferente da conta' })).toBe('A moeda não corresponde à da conta.');
    expect(translateError({ detail: 'fatura já paga' })).toBe('Esta fatura tem uma situação que impede o pagamento.');
  });

  it('um detalhe desconhecido aparece tal como veio da API', () => {
    expect(translateError({ status: 422, detail: 'Nome demasiado longo', title: 'Erro de validação' })).toBe('Nome demasiado longo');
  });

  // Regression: translateError lowercased the title to compare it and then returned the
  // lowercased copy, so the screen showed «pedido inválido».
  it('sem detalhe devolve o título tal como a API o enviou', () => {
    expect(translateError({ status: 400, title: 'Pedido inválido' })).toBe('Pedido inválido');
  });

  it('sem detalhe nem título, devolve a mensagem genérica de gravação', () => {
    expect(translateError({})).toBe('Erro ao guardar. Tente novamente.');
  });
});
