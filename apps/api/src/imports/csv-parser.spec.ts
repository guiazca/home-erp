import { describe, it, expect } from 'vitest';
import {
  detectDelimiter,
  fingerprint,
  normalizeDescription,
  parseAmount,
  parseCsv,
  readCsv,
  parseDate,
  toRows,
  normalizeRows,
} from './csv-parser';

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
  });

  describe('normalizeDescription', () => {
    it('remove acentos, pontuação e colapsa espaços', () => {
      expect(normalizeDescription('  COMPRA   Continente, Lisboa!  ')).toBe(
        'compra continente lisboa',
      );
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
      expect(fingerprint(base)).toBe(
        fingerprint({ ...base, description: 'Compra  Continente.' }),
      );
    });

    it('distingue valores diferentes', () => {
      expect(fingerprint(base)).not.toBe(fingerprint({ ...base, amount: '-45.21' }));
    });

    it('distingue datas diferentes', () => {
      expect(fingerprint(base)).not.toBe(
        fingerprint({ ...base, date: new Date('2026-08-16T00:00:00Z') }),
      );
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
    expect([parseAmount('R$ -12,00', ','), parseAmount('€-12.00'), parseAmount('EUR -1.234,50', ','), parseAmount('-€12.00')]).toEqual(['-12.00', '-12.00', '-1234.50', '-12.00']);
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
