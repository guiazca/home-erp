import { api } from '../../lib/api';

/**
 * Contrato da API do Seguidor de preços (ADR-0053). Montantes chegam como texto decimal:
 * nunca se convertem em `number` para cálculo ou apresentação.
 */

export type PriceAvailability = 'IN_STOCK' | 'OUT_OF_STOCK' | 'PRE_ORDER' | 'UNKNOWN';

export interface TrackedItemView {
  id: string;
  sourceUrl: string;
  name: string | null;
  imageUrl: string | null;
  currency: string | null;
  lastPrice: string | null;
  availability: PriceAvailability;
  /** Um produto em pausa não é lido. */
  status?: 'ACTIVE' | 'PAUSED';
  targetPrice: string | null;
  targetCurrency: string | null;
  lastCheckedAt: string | null;
  lastFailureReason: string | null;
}

export interface PriceObservation {
  id: string;
  price: string;
  currency: string;
  availability: PriceAvailability;
  checkedAt: string;
  /** `ai`: comunicado por um cliente de IA, sem verificação do sistema (ADR-0056). */
  origin: 'fetch' | 'ai';
}

export const listTrackedItems = async (): Promise<TrackedItemView[]> => {
  const body = await api.get<{ items: TrackedItemView[] }>('/price-tracking/items');
  return body.items;
};

/** Quantas leituras e alertas a API devolve no máximo: os mais recentes. */
export const MAX_LISTED_OBSERVATIONS = 500;
export const MAX_LISTED_ALERTS = 100;

/** Mais antigo primeiro, como a API devolve. */
export const listObservations = async (itemId: string): Promise<PriceObservation[]> => {
  const body = await api.get<{ observations: PriceObservation[] }>(`/price-tracking/items/${itemId}/observations`);
  return body.observations;
};

/** Corpo do PATCH de preço-alvo. Enviar `null` nos dois campos remove o alvo. */
export interface SetTargetBody {
  targetPrice: string | null;
  targetCurrency: string | null;
}

export const setTarget = (itemId: string, body: SetTargetBody): Promise<void> =>
  api.patch<void>(`/price-tracking/items/${itemId}/target`, body);

/** Alerta dentro da aplicação (ADR-0053 §8). `readAt` nulo significa que ainda não foi lido. */
export interface PriceAlert {
  id: string;
  itemId: string;
  reason: 'TARGET_REACHED' | 'PRICE_DROP';
  price: string;
  currency: string;
  createdAt: string;
  readAt: string | null;
}

/** Mais recentes primeiro, lidos e não lidos. */
export const listAlerts = async (): Promise<PriceAlert[]> => {
  const body = await api.get<{ alerts: PriceAlert[] }>('/price-tracking/alerts');
  return body.alerts;
};

export const markAlertRead = async (alertId: string): Promise<PriceAlert> => {
  const body = await api.patch<{ alert: PriceAlert }>(`/price-tracking/alerts/${alertId}/read`, {});
  return body.alert;
};

/** `existing`: o endereço já era acompanhado e nada foi criado. A leitura corre depois, numa tarefa. */
export const addTrackedItem = (url: string): Promise<{ status: 'queued' | 'existing'; item: TrackedItemView }> =>
  api.post('/price-tracking/items', { url });

export const setItemStatus = (itemId: string, status: 'ACTIVE' | 'PAUSED'): Promise<unknown> =>
  api.patch(`/price-tracking/items/${itemId}/status`, { status });

/** Volta a tentar uma loja que recusou a leitura. Se recusar outra vez, fica de novo bloqueada. */
export const retryStore = (itemId: string): Promise<unknown> => api.post(`/price-tracking/items/${itemId}/retry-store`, {});

/** Apaga também o histórico e os alertas. Só o proprietário do agregado. */
export const removeTrackedItem = (itemId: string): Promise<unknown> => api.del(`/price-tracking/items/${itemId}`);
