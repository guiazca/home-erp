/**
 * Central de alertas (fase 1). Um alerta é um facto que é verdade agora.
 *
 * Cada aplicação diz, em cada recolha, quais os alertas que são verdade neste momento. A plataforma
 * compara com o que tem gravado e cria, fecha ou reabre (ver alert-plan.ts). Não há eventos nem
 * ganchos nos módulos: a mesma regra cobre datas, factos e problemas.
 */

/** Código fechado. A web traduz cada código; um código novo exige ambos. */
export const ALERT_KINDS = [
  'BILL_DUE',
  'PAYMENT_NOT_RECORDED',
  'CONTRACT_NOTICE',
  'CONTRACT_END',
  'CONTRACT_LOCKIN_END',
  'CONTRACT_PROMO_END',
  'WARRANTY_END',
  'REVIEW_ITEM',
  'PRICE_TARGET',
  'PRICE_DROP',
  'GAME_FREE',
  'GAME_WISHLIST_FREE',
  'GAME_ENDING',
  'MAIL_RECONNECT',
  'INVESTMENT_MATURITY',
  'VIDEO_FAILED',
  'BUDGET_LIMIT',
  'SECURITY_PASSWORD',
  'SECURITY_AI_ACCESS',
  'NEW_DEVICE',
  'JOB_GAVE_UP',
] as const;

export type AlertKind = (typeof ALERT_KINDS)[number];

export function isAlertKind(value: unknown): value is AlertKind {
  return typeof value === 'string' && (ALERT_KINDS as readonly string[]).includes(value);
}

export interface AlertDraft {
  /** Estável e único no agregado. Inclui a etapa (por exemplo, 30 ou 7 dias antes). */
  key: string;
  kind: AlertKind;
  /** Dados, nunca frases: datas ISO, montantes como texto decimal, nomes. */
  params: Record<string, string>;
  /** Rota interna, começa por «/». */
  link: string;
  /** Quando o facto começou a ser verdade. Omissão: agora. */
  occurredAt?: Date;
  /** Só para esta pessoa. Ausente: todo o agregado. */
  userId?: string;
}

export interface AlertCollectContext {
  householdId: string;
  /** Dia civil do agregado (UTC-meia-noite, como as outras datas do dia). */
  today: Date;
  now: Date;
}

export interface AlertSource {
  /** Chave da aplicação no manifesto. Uma fonte por aplicação. */
  readonly app: string;
  /** Devolve os alertas que são verdade agora. Se lançar, nada é fechado. */
  collect(ctx: AlertCollectContext): Promise<AlertDraft[]>;
}
