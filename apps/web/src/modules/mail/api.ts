import { api } from '../../lib/api';

/**
 * Contrato da API da Central de e-mails (ADR-0055). Só metadados: nunca corpos nem conteúdo de anexos.
 * Tamanhos em bytes chegam como número inteiro; nenhum montante passa por aqui.
 */

export type MailProviderName = 'GMAIL' | 'OUTLOOK';
export type MailAccountStatus = 'CONNECTED' | 'DISCONNECTED';

export interface MailAccountView {
  id: string;
  provider: MailProviderName;
  label: string;
  status: MailAccountStatus;
  ownerVisible: boolean;
  connectedAt: string;
  disconnectedAt: string | null;
}

export interface SubscriptionSenderView {
  sender: string;
  messageCount: number;
  totalBytes: number;
}

export interface MailSummaryView {
  messageCount: number;
  oldCount: number;
  largeAttachmentCount: number;
  subscriptionSenders: SubscriptionSenderView[];
}

export const listMailAccounts = async (): Promise<MailAccountView[]> => {
  const body = await api.get<{ accounts: MailAccountView[] }>('/mail/accounts');
  return body.accounts;
};

export const getMailSummary = (accountId: string): Promise<MailSummaryView> =>
  api.get<MailSummaryView>(`/mail/accounts/${accountId}/summary`);
