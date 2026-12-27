import { api } from '../../lib/api';

/**
 * Contrato da API de jogos grátis (ver `apps/api/src/modules/game-deals`). Só leitura.
 * Datas chegam em ISO; não há montantes, porque as ofertas são grátis.
 */

export type FreeOfferKind = 'permanent' | 'temporary' | 'trial';

export type ClaimBlockReason =
  | 'not-free'
  | 'subscription-required'
  | 'expired'
  | 'already-owned'
  | 'unsupported-currency';

export type FreeOfferEligibility = { status: 'eligible' } | { status: 'blocked'; reason: ClaimBlockReason };

export interface FreeOfferView {
  key: string;
  supplier: string;
  supplierId: string;
  title: string;
  url: string;
  kind: FreeOfferKind;
  startsAt: string | null;
  endsAt: string | null;
  eligibility: FreeOfferEligibility;
}

export const listFreeOffers = async (): Promise<FreeOfferView[]> => {
  const body = await api.get<{ offers: FreeOfferView[] }>('/game-deals/free-offers');
  return body.offers;
};
