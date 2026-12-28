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
