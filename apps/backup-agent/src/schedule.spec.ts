import { describe, expect, it } from 'vitest';
import { nextRun, validateSchedule } from './schedule';

// Datas construídas na hora local do processo (a mesma que nextRun usa).
const at = (y: number, m: number, d: number, h = 0, min = 0) => new Date(y, m - 1, d, h, min, 0, 0);

describe('nextRun', () => {
  const daily = { kind: 'daily', hour: 3, minute: 30, weekday: 0 } as const;
  it('desligado: nenhum', () => {
    expect(nextRun({ ...daily, kind: 'off' }, at(2026, 11, 22))).toBeNull();
  });
  it('diário antes da hora: hoje', () => {
    expect(nextRun(daily, at(2026, 11, 22, 1))).toEqual(at(2026, 11, 22, 3, 30));
  });
  it('diário depois da hora (ou exatamente na hora): amanhã', () => {
    expect(nextRun(daily, at(2026, 11, 22, 4))).toEqual(at(2026, 11, 23, 3, 30));
    expect(nextRun(daily, at(2026, 11, 22, 3, 30))).toEqual(at(2026, 11, 23, 3, 30));
  });
  it('atravessa mês e ano', () => {
    expect(nextRun(daily, at(2026, 12, 31, 23))).toEqual(at(2027, 1, 1, 3, 30));
  });
  it('semanal: próximo dia da semana pedido (2026-11-22 é domingo; segunda=1)', () => {
    const weekly = { kind: 'weekly', hour: 2, minute: 0, weekday: 1 } as const;
    expect(nextRun(weekly, at(2026, 11, 22, 12))).toEqual(at(2026, 11, 23, 2));
    expect(nextRun(weekly, at(2026, 11, 23, 3))).toEqual(at(2026, 11, 30, 2));
  });
});

describe('validateSchedule', () => {
  it('aceita um agendamento válido', () => {
    expect(validateSchedule({ kind: 'weekly', hour: 4, minute: 15, weekday: 6 })).toEqual({
      kind: 'weekly',
      hour: 4,
      minute: 15,
      weekday: 6,
    });
  });
  it('completa a hora, o minuto e o dia da semana por omissão', () => {
    expect(validateSchedule({ kind: 'daily', hour: 5 })).toEqual({ kind: 'daily', hour: 5, minute: 0, weekday: 0 });
    expect(validateSchedule({ kind: 'daily' })).toEqual({ kind: 'daily', hour: 3, minute: 0, weekday: 0 });
  });
  it.each([
    null,
    'x',
    { kind: 'hourly', hour: 1, minute: 0 },
    { kind: 'daily', hour: 24, minute: 0 },
    { kind: 'daily', hour: 1, minute: 60 },
    { kind: 'daily', hour: 1.5, minute: 0 },
    { kind: 'weekly', hour: 1, minute: 0, weekday: 7 },
  ])('recusa %j', (v) => {
    expect(() => validateSchedule(v)).toThrow();
  });
});
