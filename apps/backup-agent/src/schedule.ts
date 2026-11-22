export interface Schedule {
  kind: 'off' | 'daily' | 'weekly';
  hour: number;
  minute: number;
  /** 0 = domingo … 6 = sábado (só semanal). */
  weekday: number;
}

/**
 * Próximo instante agendado estritamente depois de `after`, na hora local do
 * processo (o contentor define TZ). Devolve null com o agendamento desligado.
 */
export function nextRun(schedule: Schedule, after: Date): Date | null {
  if (schedule.kind === 'off') return null;
  const candidate = new Date(after.getTime());
  candidate.setHours(schedule.hour, schedule.minute, 0, 0);
  for (let i = 0; i < 9; i++) {
    const okDay = schedule.kind === 'daily' || candidate.getDay() === schedule.weekday;
    if (okDay && candidate.getTime() > after.getTime()) return candidate;
    candidate.setDate(candidate.getDate() + 1);
    candidate.setHours(schedule.hour, schedule.minute, 0, 0);
  }
  return null;
}

export function validateSchedule(input: unknown): Schedule {
  const s = input as Partial<Schedule> | null;
  if (!s || typeof s !== 'object') throw new Error('Agendamento inválido.');
  if (s.kind !== 'off' && s.kind !== 'daily' && s.kind !== 'weekly') throw new Error('Tipo de agendamento inválido.');
  const int = (v: unknown, min: number, max: number, label: string): number => {
    if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) throw new Error(`${label} inválido.`);
    return v;
  };
  return {
    kind: s.kind,
    hour: int(s.hour ?? 3, 0, 23, 'Hora'),
    minute: int(s.minute ?? 0, 0, 59, 'Minuto'),
    weekday: int(s.weekday ?? 0, 0, 6, 'Dia da semana'),
  };
}
