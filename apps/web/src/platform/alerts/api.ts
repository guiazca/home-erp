import { api } from '../../lib/api';

/** Contrato da API da central de alertas (ver `apps/api/src/platform/alerts`). Datas em ISO. */
export interface AlertView {
  id: string;
  app: string;
  kind: string;
  /** Dados, nunca frases: o texto monta-se aqui, no idioma de quem lê. */
  params: Record<string, string>;
  link: string;
  openedAt: string;
  readAt: string | null;
}

export interface AlertList {
  alerts: AlertView[];
  /** Há alertas abertos que não vieram nesta resposta. */
  more: boolean;
}

export const listAlerts = () => api.get<AlertList>('/alerts');
export const markAlertsRead = (ids: string[]) => api.post<void>('/alerts/read', { ids });
