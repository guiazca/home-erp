import { api } from '../../lib/api';

/**
 * Contrato da API de jogos grátis (ver `apps/api/src/modules/game-deals`).
 * Datas chegam em ISO; não há montantes, porque as ofertas são grátis.
 */

export type FreeOfferKind = 'permanent' | 'temporary' | 'trial';

export type ClaimBlockReason = 'not-free' | 'subscription-required' | 'expired' | 'already-owned' | 'unsupported-currency';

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

export interface FreeOffersResponse {
  offers: FreeOfferView[];
  /** Última leitura da loja com sucesso; `null` se nunca foi lida. */
  lastReadAt: string | null;
  /** A última tentativa falhou: a lista pode estar desatualizada. */
  readFailed: boolean;
  /** A última leitura não trouxe nenhuma oferta; a lista é a anterior. */
  noOffers: boolean;
  /** Última leitura de cada loja, para o ecrã dizer qual está desatualizada. */
  stores: StoreStatus[];
}

export interface StoreStatus {
  supplier: string;
  lastReadAt: string | null;
  readFailed: boolean;
  noOffers: boolean;
}

export const listFreeOffers = () => api.get<FreeOffersResponse>('/game-deals/free-offers');

const claimedPath = (key: string) => `/game-deals/free-offers/${encodeURIComponent(key)}/claimed`;

/** Regista o que a pessoa diz ter resgatado (ou desfaz). Nada é enviado à loja. */
export const setClaimed = (key: string, claimed: boolean) => (claimed ? api.put<void>(claimedPath(key)) : api.del<void>(claimedPath(key)));
