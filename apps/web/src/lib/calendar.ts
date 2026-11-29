/** Contract of /calendar. Dates are civil dates (yyyy-mm-dd); amounts are strings. */
export interface CalendarEvent {
  id: string;
  source: string;
  date: string;
  title: string;
  detail: string | null;
  status: string;
  direction: 'OUT' | 'IN' | 'NONE';
  amount: string | null;
  outstanding: string | null;
  currency: string | null;
  countsInTotal: boolean;
  paidWithBenefit?: boolean;
  personId: string | null;
  link: string;
  manual?: { eventId: string; nominalDate: string; recurring: boolean; kind: string };
  expectedChargeId?: string;
}

export interface CalendarResponse {
  from: string;
  to: string;
  today: string;
  timezone: string;
  events: CalendarEvent[];
  totalsByCurrency: Array<{ currency: string; toPay: string; withoutAmount: number }>;
}

export const SOURCE_LABELS: Record<string, string> = {
  CARD_STATEMENT: 'Fatura de cartão',
  CARD_CLOSING: 'Fecho de cartão',
  INSTALLMENT: 'Parcela',
  BILL: 'Fatura de serviço',
  RECURRING: 'Recorrência',
  CONTRACT: 'Contrato',
  BENEFIT_TOPUP: 'Carregamento previsto',
  MANUAL: 'Evento manual',
};

export const STATUS_LABELS: Record<string, { label: string; badge: string }> = {
  FORECAST: { label: 'Previsto', badge: 'badge--info' },
  CONFIRMED: { label: 'Confirmado', badge: 'badge--warning' },
  PARTIALLY_PAID: { label: 'Pago em parte', badge: 'badge--warning' },
  PAID: { label: 'Pago', badge: 'badge--positive' },
  OVERDUE: { label: 'Vencido', badge: 'badge--negative' },
  CANCELLED: { label: 'Cancelado', badge: 'badge--neutral' },
  INFO: { label: 'Informação', badge: 'badge--neutral' },
};

/** A received top-up is not "paid": the words follow the direction of the money. */
export function statusLabel(event: Pick<CalendarEvent, 'status' | 'direction' | 'source'>): string {
  if (event.direction === 'IN') {
    if (event.status === 'PAID') return 'Recebido';
    if (event.status === 'PARTIALLY_PAID') return 'Recebido em parte';
    if (event.status === 'OVERDUE') return 'Em atraso';
  }
  if (event.source === 'MANUAL' && event.status === 'PAID') return 'Concluído';
  return STATUS_LABELS[event.status]?.label ?? event.status;
}

const iso = (year: number, month: number, day: number) =>
  new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10);

/** `yyyy-mm` → its first and last civil dates. */
export function monthRange(month: string): { from: string; to: string } {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return { from: iso(y, m, 1), to: iso(y, m + 1, 0) };
}

export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return iso(y, m + delta, 1).slice(0, 7);
}

export function addIsoDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

/** Weeks (Monday first) covering a month; null pads the days of other months. */
export function monthGrid(month: string): Array<Array<string | null>> {
  const { from, to } = monthRange(month);
  const lead = (new Date(`${from}T00:00:00Z`).getUTCDay() + 6) % 7;
  const cells: Array<string | null> = Array.from({ length: lead }, () => null);
  for (let d = from; d <= to; d = addIsoDays(d, 1)) cells.push(d);
  while (cells.length % 7 !== 0) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7));
}
