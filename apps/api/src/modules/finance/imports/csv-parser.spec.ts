import { BadRequestException } from '@nestjs/common';
import { describe, it, expect } from 'vitest';
import { refusalMessage } from '../../../shared/error-catalog';
import {
  detectDelimiter,
  fingerprint,
  normalizeDescription,
  parseAmount,
  parseCsv,
  dateFormatContradiction,
  readCsv,
  parseDate,
  toRows,
  normalizeRows,
} from './csv-parser';
import { reasonText } from './reason';

function refusalSync(call: () => unknown): string {
  try {
    call();
  } catch (e) {
    return refusalMessage(e as { message: string; getResponse?: () => unknown });
  }
  throw new Error('expected a refusal');
}

describe('csv-parser', () => {
  describe('parseCsv', () => {
    it('lê um ficheiro simples', () => {
      const rows = parseCsv('a,b\n1,2\n3,4');
      expect(rows).toEqual([
        ['a', 'b'],
        ['1', '2'],
        ['3', '4'],
      ]);
    });

    it('respeita campos entre aspas com o separador dentro', () => {
      const rows = parseCsv('desc,valor\n"Compra, supermercado",12.50');
      expect(rows[1]).toEqual(['Compra, supermercado', '12.50']);
    });

    it('trata aspas escapadas por duplicação', () => {
      const rows = parseCsv('desc\n"Diz ""olá"" a todos"');
      expect(rows[1]).toEqual(['Diz "olá" a todos']);
    });

    it('trata quebras de linha dentro de aspas', () => {
      const rows = parseCsv('desc,v\n"Linha 1\nLinha 2",10');
      expect(rows[1]).toEqual(['Linha 1\nLinha 2', '10']);
    });

    it('ignora linhas vazias', () => {
      const rows = parseCsv('a,b\n\n1,2\n\n');
      expect(rows).toHaveLength(2);
    });

    it('remove o BOM', () => {
      const rows = parseCsv('﻿data,valor\n2026-01-01,10');
      expect(rows[0]?.[0]).toBe('data');
    });

    it('trata fim de linha do Windows', () => {
      const rows = parseCsv('a,b\r\n1,2\r\n');
      expect(rows[1]).toEqual(['1', '2']);
    });
  });

  describe('detectDelimiter', () => {
    it('deteta ponto e vírgula', () => {
      expect(detectDelimiter('data;descricao;valor')).toBe(';');
    });

    it('deteta vírgula', () => {
      expect(detectDelimiter('date,description,amount')).toBe(',');
    });

    it('deteta tabulação', () => {
      expect(detectDelimiter('date\tdescription\tamount')).toBe('\t');
    });
  });

  describe('parseDate', () => {
    it('lê ISO', () => {
      expect(parseDate('2026-08-15', 'ISO')?.toISOString().slice(0, 10)).toBe('2026-08-15');
    });

    it('lê dia/mês/ano', () => {
      expect(parseDate('15/08/2026', 'DMY')?.toISOString().slice(0, 10)).toBe('2026-08-15');
    });

    it('lê mês/dia/ano', () => {
      expect(parseDate('08/15/2026', 'MDY')?.toISOString().slice(0, 10)).toBe('2026-08-15');
    });

    it('não confunde DMY com MDY — o formato é declarado, não adivinhado', () => {
      // 03/04/2026 é 3 de abril ou 4 de março consoante o formato. Adivinhar
      // seria introduzir um erro invisível num extrato bancário.
      expect(parseDate('03/04/2026', 'DMY')?.toISOString().slice(0, 10)).toBe('2026-04-03');
      expect(parseDate('03/04/2026', 'MDY')?.toISOString().slice(0, 10)).toBe('2026-03-04');
    });

    it('expande anos de dois dígitos', () => {
      expect(parseDate('15/08/26', 'DMY')?.toISOString().slice(0, 10)).toBe('2026-08-15');
      expect(parseDate('15/08/95', 'DMY')?.toISOString().slice(0, 10)).toBe('1995-08-15');
    });

    it('recusa datas impossíveis', () => {
      expect(parseDate('32/01/2026', 'DMY')).toBeNull();
      expect(parseDate('13/01/2026', 'MDY')).toBeNull(); // mês 13 não existe
      expect(parseDate('não é data', 'ISO')).toBeNull();
      expect(parseDate('', 'ISO')).toBeNull();
    });

    it('recusa dias que não existem no mês', () => {
      // Sem esta validação o Date transborda em silêncio: 31/02 tornar-se-ia
      // 3 de março, e um extrato ficaria com movimentos no mês errado.
      expect(parseDate('31/02/2026', 'DMY')).toBeNull();
      expect(parseDate('30/02/2026', 'DMY')).toBeNull();
      expect(parseDate('31/04/2026', 'DMY')).toBeNull();
      expect(parseDate('2026-02-30', 'ISO')).toBeNull();
    });

    it('aceita 29 de fevereiro em ano bissexto e recusa em ano comum', () => {
      expect(parseDate('29/02/2028', 'DMY')?.toISOString().slice(0, 10)).toBe('2028-02-29');
      expect(parseDate('29/02/2026', 'DMY')).toBeNull();
    });

    it('recusa datas com ano fora do intervalo válido (IMP-019)', () => {
      // Anos antes de 1900 ou depois de 2999 não são válidos
      expect(parseDate('01/01/0202', 'DMY')).toBeNull();
      expect(parseDate('01/01/0000', 'DMY')).toBeNull();
      expect(parseDate('01/01/1899', 'DMY')).toBeNull();
      expect(parseDate('01/01/3000', 'DMY')).toBeNull();
      expect(parseDate('2026-01-01', 'ISO')).not.toBeNull(); // Válido
      expect(parseDate('1900-01-01', 'ISO')).not.toBeNull(); // Mínimo válido
      expect(parseDate('2999-12-31', 'ISO')).not.toBeNull(); // Máximo válido
    });
  });

  describe('parseAmount', () => {
    it('lê decimal com ponto', () => {
      expect(parseAmount('1234.56', '.')).toBe('1234.56');
    });

    it('lê decimal com vírgula e milhares com ponto', () => {
      expect(parseAmount('1.234,56', ',')).toBe('1234.56');
    });

    it('remove separadores de milhares', () => {
      expect(parseAmount('1,234,567.89', '.')).toBe('1234567.89');
    });

    it('lê negativos com sinal à esquerda', () => {
      expect(parseAmount('-45.20', '.')).toBe('-45.20');
    });

    it('lê negativos com sinal à direita', () => {
      expect(parseAmount('45.20-', '.')).toBe('-45.20');
    });

    it('lê negativos entre parênteses', () => {
      expect(parseAmount('(45.20)', '.')).toBe('-45.20');
    });

    it('ignora símbolos de moeda', () => {
      expect(parseAmount('€ 1.234,56', ',')).toBe('1234.56');
      expect(parseAmount('R$ 1.234,56', ',')).toBe('1234.56');
      expect(parseAmount('$1,234.56', '.')).toBe('1234.56');
    });

    it('devolve null para valores inválidos', () => {
      expect(parseAmount('', '.')).toBeNull();
      expect(parseAmount('abc', '.')).toBeNull();
    });

    it('devolve string, nunca number', () => {
      expect(typeof parseAmount('0.1', '.')).toBe('string');
      // 0.1 + 0.2 em ponto flutuante não é 0.3; manter string evita a questão.
      expect(parseAmount('0.30', '.')).toBe('0.30');
    });

    it('recusa valores com separador decimal incompatível (IMP-005)', () => {
      // Se o separador declarado é vírgula, um ponto no lugar correto do decimal
      // seria interpretado como milhares, causando multiplicação ou ambiguidade.
      // Exemplo: "20.40" com separador "," é ambíguo (vinte e quarenta, ou vinte mil e quarenta?)
      // Rejeitar valores que usem o separador errado para evitar erros silenciosos.

      // Ponto não é um separador válido quando sep é vírgula
      // Deve ser rejeitado ou aceite como milhares, não como decimal
      const result1 = parseAmount('-20.40', ',');
      const result2 = parseAmount('1.5', ',');
      // Ambos devem ser null porque usam ponto onde vírgula é esperada
      expect([result1, result2]).toEqual([null, null]);

      // Mas "-20,40" com separador "," deve funcionar
      expect(parseAmount('-20,40', ',')).toBe('-20.40');
      expect(parseAmount('1.000,50', ',')).toBe('1000.50'); // Milhares com ponto, decimal com vírgula
    });

    it('recusa valores com caracteres inválidos (IMP-006)', () => {
      // Valores com caracteres que não são dígitos, separadores, sinais ou símbolos válidos
      expect(parseAmount('12abc50', '.')).toBeNull();
      expect(parseAmount('12.5e3', '.')).toBeNull();
      expect(parseAmount('value: 100', '.')).toBeNull();
    });

    it('recusa valores que excedem os limites (IMP-016)', () => {
      // Valor com mais de 60 caracteres
      expect(parseAmount('1'.repeat(61), '.')).toBeNull();
      // Valor com mais de 14 dígitos antes do decimal
      expect(parseAmount('12345678901234567.89', '.')).toBeNull();
      // Valor com mais de 6 casas decimais
      expect(parseAmount('123.1234567', '.')).toBeNull();
    });
  });

  describe('normalizeDescription', () => {
    it('remove acentos, pontuação e colapsa espaços', () => {
      expect(normalizeDescription('  COMPRA   Continente, Lisboa!  ')).toBe('compra continente lisboa');
    });

    it('torna descrições equivalentes comparáveis', () => {
      expect(normalizeDescription('PAG. NETFLIX')).toBe(normalizeDescription('pag netflix'));
    });
  });

  describe('fingerprint', () => {
    const base = {
      accountId: 'acc-1',
      date: new Date('2026-08-15T00:00:00Z'),
      amount: '-45.20',
      description: 'COMPRA CONTINENTE',
    };

    it('é estável para a mesma entrada', () => {
      expect(fingerprint(base)).toBe(fingerprint(base));
    });

    it('ignora diferenças de formatação da descrição', () => {
      // Os bancos alteram a formatação entre exportações do mesmo movimento.
      expect(fingerprint(base)).toBe(fingerprint({ ...base, description: 'Compra  Continente.' }));
    });

    it('distingue valores diferentes', () => {
      expect(fingerprint(base)).not.toBe(fingerprint({ ...base, amount: '-45.21' }));
    });

    it('distingue datas diferentes', () => {
      expect(fingerprint(base)).not.toBe(fingerprint({ ...base, date: new Date('2026-08-16T00:00:00Z') }));
    });

    it('distingue contas diferentes', () => {
      expect(fingerprint(base)).not.toBe(fingerprint({ ...base, accountId: 'acc-2' }));
    });
  });

  describe('toRows', () => {
    it('numera as linhas a partir de 2, contando o cabeçalho', () => {
      const { rows } = toRows(readCsv('data,valor\n2026-01-01,10\n2026-01-02,20'));
      expect(rows[0]?.lineNumber).toBe(2);
      expect(rows[1]?.lineNumber).toBe(3);
    });

    it('preserva a linha original tal como veio', () => {
      const { rows } = toRows(readCsv('data,descricao\n2026-01-01,Café'));
      expect(rows[0]?.raw).toEqual({ data: '2026-01-01', descricao: 'Café' });
    });
  });
});

describe('audit of 26/11', () => {
  it('keeps the minus sign after a currency symbol or code', () => {
    expect([parseAmount('R$ -12,00', ','), parseAmount('€-12.00'), parseAmount('EUR -1.234,50', ','), parseAmount('-€12.00')]).toEqual([
      '-12.00',
      '-12.00',
      '-1234.50',
      '-12.00',
    ]);
    expect([parseAmount('12,00 EUR-', ','), parseAmount('(€ 3.00)'), parseAmount('R$ 12,00', ',')]).toEqual(['-12.00', '-3.00', '12.00']);
  });

  it('treats 0,00 in the unused column as empty, so credit lines import', () => {
    const mapping = { date: 'd', description: 't', debit: 'deb', credit: 'cred', decimalSeparator: ',' as const };
    const rows = [
      { lineNumber: 2, raw: { d: '2026-11-01', t: 'Entrada', deb: '0,00', cred: '100,00' } },
      { lineNumber: 3, raw: { d: '2026-11-01', t: 'Saída', deb: '5,00', cred: '0,00' } },
      { lineNumber: 4, raw: { d: '2026-11-01', t: 'Nada', deb: '0,00', cred: '0,00' } },
    ];
    const result = normalizeRows(rows, mapping, 'acc', 'EUR');
    expect(result.map((r) => r.amount)).toEqual(['100.00', '-5.00', null]);
  });
});

describe('swallowed movements and hostile headers (REM-004 review)', () => {
  it.each([
    ['a trailing separator in the header', 'date;description;amount;', ';'],
    ['more header columns than the rows use', 'date;description;amount;note;bal', ';'],
  ])('refuses a quoted field that swallows movements, with %s', (_name, header) => {
    const text = `${header}\n2026-01-01;"Monitor;-10.00\n2026-01-02;B;-500.00\n2026-01-03;C 27";-3.00`;
    const { rows } = toRows(readCsv(text, ';'));
    expect(rows).toHaveLength(1);
    expect(reasonText(rows[0]!.refusal!)).toMatch(/aspas/i);
  });

  it.each([
    ['a date that is not the first cell', 'B;-500,00;02/01/2026'],
    ['a quoted date and nothing else readable', '"2026-01-02";B'],
  ])('refuses a continuation line with %s', (_name, inner) => {
    const text = `a;b;c;d;e\n1;"open\n${inner.replaceAll('"', '""')}\nend";2`;
    expect(reasonText(toRows(readCsv(text, ';')).rows[0]!.refusal!)).toMatch(/aspas/i);
  });

  it.each(['second line', 'paid on 2026-01-02', '2026-01-02\nlast line', 'items: 2; total in shop'])(
    'keeps a legitimate multiline description (%s)',
    (second) => {
      const text = `date;description;amount;note;bal\n2026-01-01;"first\n${second}";-1.00`;
      expect(toRows(readCsv(text, ';')).rows[0]!.refusal).toBeUndefined();
    },
  );

  it('refuses a header with too many columns with a 400', () => {
    const text = (n: number) => `${Array<string>(n).fill('a').join(';')}\n1;2`;
    expect(toRows(readCsv(text(200), ';')).rows).toHaveLength(1);
    expect(() => toRows(readCsv(text(201), ';'))).toThrow(BadRequestException);
    expect(refusalSync(() => toRows(readCsv(text(201), ';')))).toMatch(/200 colunas/);
  });

  it('numbers thousands of repeated names in linear time', () => {
    const cells = Array<string>(20_000).fill('a');
    const row = { lineNumber: 2, raw: {}, source: { headers: cells, cells, text: '' } };
    const started = Date.now();
    const [record] = normalizeRows([row], { date: 'd', description: 't', amount: 'v' }, 'acc', 'EUR');
    expect(Date.now() - started).toBeLessThan(3000);
    expect(record!.raw['a (20000)']).toBe('a');
  }, 120_000);

  it('never overwrites a literal header that looks like a numbered copy', () => {
    const { rows } = toRows(readCsv('a;a (2);a;a\n1;2;3;4', ';'));
    const [record] = normalizeRows(rows, { date: 'd', description: 't', amount: 'v' }, 'acc', 'EUR');
    expect(record!.raw).toMatchObject({ a: '1', 'a (2)': '2', 'a (3)': '3', 'a (4)': '4' });
  });

  describe('import validation (IMP-005, IMP-006, IMP-016, IMP-019)', () => {
    it('rejects or warns about amounts with decimal separator incompatible with file (IMP-005)', () => {
      // "-12.50" with decimalSeparator="," should be rejected or error
      // Not parsed as "-1250" (ponto treated as thousands separator)
      // Current behavior: should report an error or accept it safely
      const mapping = { date: 'd', description: 't', amount: 'amt', decimalSeparator: ',' as const };
      const rows = [{ lineNumber: 2, raw: { d: '2026-11-01', t: 'Café', amt: '-12.50' } }];
      const result = normalizeRows(rows, mapping, 'acc', 'EUR');
      // Unconditional: the row is rejected with an error and carries no amount.
      // A conditional check here would pass vacuously when the row is rejected.
      expect(result[0]!.errors.length).toBeGreaterThan(0);
      expect(result[0]!.amount).toBeNull();
    });

    it('accepts valid amounts matching the declared decimal separator (IMP-005 countercase)', () => {
      const mapping = { date: 'd', description: 't', amount: 'amt', decimalSeparator: ',' as const };
      const rows = [{ lineNumber: 2, raw: { d: '2026-11-01', t: 'Café', amt: '-12,50' } }];
      const result = normalizeRows(rows, mapping, 'acc', 'EUR');
      expect(result[0]!.errors).toEqual([]);
      expect(result[0]!.amount).toBe('-12.50');
    });

    it('rejects dates with invalid years outside 1900-2999 range (IMP-019)', () => {
      const mapping = { date: 'd', description: 't', amount: 'amt', dateFormat: 'DMY' as const };
      const rows = [{ lineNumber: 2, raw: { d: '01/01/0202', t: 'Old date', amt: '10.00' } }];
      const result = normalizeRows(rows, mapping, 'acc', 'EUR');
      expect(result[0]!.errors.length).toBeGreaterThan(0);
      expect(result[0]!.date).toBeNull();
    });
  });
});

describe('the declared day and month order (senior review, 01 IMP-R06)', () => {
  const mapping = { date: 'd', description: 't', amount: 'amt', dateFormat: 'DMY' as const };
  it('finds the first line whose date only reads in the other order', () => {
    // "04/13/2026" cannot be a day-first date: the file is not what it says it is.
    const rows = [
      { lineNumber: 2, raw: { d: '03/04/2026', t: 'a', amt: '1' } },
      { lineNumber: 3, raw: { d: '04/13/2026', t: 'b', amt: '1' } },
    ];
    expect(dateFormatContradiction(rows, mapping)).toBe(3);
  });

  it('finds nothing when every date reads in the declared order', () => {
    const rows = [{ lineNumber: 2, raw: { d: '13/04/2026', t: 'a', amt: '1' } }];
    expect(dateFormatContradiction(rows, mapping)).toBeNull();
  });
});

describe('an amount that may be thousands (financial audit, FIN-013)', () => {
  const read = (value: string, decimalSeparator: ',' | '.' = '.', currency = 'EUR') =>
    normalizeRows(
      [{ lineNumber: 2, raw: { d: '2026-11-01', t: 'x', v: value } }],
      { date: 'd', description: 't', amount: 'v', decimalSeparator },
      'acc',
      currency,
    )[0]!;

  it.each([
    ['1.250', '.' as const],
    ['-12.500', '.' as const],
    ['999,000', ',' as const],
    ['EUR 1.000', '.' as const],
  ])('refuses %s in a two-decimal currency, saying what to fix', (value, separator) => {
    const record = read(value, separator);
    expect(record.amount).toBeNull();
    expect(record.errors.map(reasonText).join(' ')).toContain('separador decimal');
  });

  it.each([
    ['1.25', '.' as const, 'EUR'],
    ['0.125', '.' as const, 'EUR'],
    ['1234.500', '.' as const, 'EUR'],
    ['1,250.500', '.' as const, 'EUR'],
    ['1.2500', '.' as const, 'EUR'],
    ['1.250', ',' as const, 'EUR'],
    ['1.250', '.' as const, 'KWD'],
  ])('takes %s (%s) in %s', (value, separator, currency) => {
    const record = read(value, separator, currency);
    expect(record.errors).toEqual([]);
    expect(record.amount).not.toBeNull();
  });
});
