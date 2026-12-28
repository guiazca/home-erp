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

export interface MessageFiltersView {
  text?: string;
  onlySubscriptions?: boolean;
  onlyOld?: boolean;
  onlyLargeAttachments?: boolean;
}

export interface MailMessageView {
  providerMessageId: string;
  sender: string;
  subject: string;
  receivedAt: string;
  sizeBytes: number;
  hasAttachments: boolean;
  attachmentBytes: number;
  isSubscription: boolean;
  isOld: boolean;
  hasLargeAttachment: boolean;
}

export interface MessageListingView {
  total: number;
  messages: MailMessageView[];
}

/** Only the filters that are set are sent; an empty search has no query string. */
export const searchMailMessages = (accountId: string, filters: MessageFiltersView): Promise<MessageListingView> => {
  const params = new URLSearchParams();
  if (filters.text?.trim()) params.set('text', filters.text.trim());
  if (filters.onlySubscriptions) params.set('onlySubscriptions', 'true');
  if (filters.onlyOld) params.set('onlyOld', 'true');
  if (filters.onlyLargeAttachments) params.set('onlyLargeAttachments', 'true');
  const query = params.toString();
  return api.get<MessageListingView>(`/mail/accounts/${accountId}/messages${query ? `?${query}` : ''}`);
};

export const disconnectMailAccount = (accountId: string): Promise<MailAccountView> =>
  api.post<MailAccountView>(`/mail/accounts/${accountId}/disconnect`);

export interface CleanupCriteriaView {
  senders?: string[];
  olderThanDays?: number;
  onlyLargeAttachments?: boolean;
}

export interface CleanupPlanView {
  action: 'move-to-trash';
  requiresConfirmation: true;
  providerMessageIds: string[];
  accountIds: string[];
  messageCount: number;
  totalBytes: number;
}

const cleanupQuery = (criteria: CleanupCriteriaView): string => {
  const params = new URLSearchParams();
  if (criteria.senders && criteria.senders.length > 0) params.set('senders', criteria.senders.join(','));
  if (criteria.olderThanDays !== undefined) params.set('olderThanDays', String(criteria.olderThanDays));
  if (criteria.onlyLargeAttachments) params.set('onlyLargeAttachments', 'true');
  const query = params.toString();
  return query ? `?${query}` : '';
};

/** Preview only: which stored messages would move to the trash. Nothing is changed by this call. */
export const previewMailCleanup = (accountId: string, criteria: CleanupCriteriaView): Promise<CleanupPlanView> =>
  api.get<CleanupPlanView>(`/mail/accounts/${accountId}/cleanup-preview${cleanupQuery(criteria)}`);

/** What the user saw in the preview. The server refuses the move if the mailbox no longer matches it. */
export interface CleanupConfirmationView {
  messageCount: number;
  totalBytes: number;
}

export interface TrashResultView {
  trashed: number;
}

/** Moves the previewed messages to the Gmail trash. Never deletes them for good. */
export const trashMailCleanup = (
  accountId: string,
  criteria: CleanupCriteriaView,
  confirmation: CleanupConfirmationView,
): Promise<TrashResultView> => api.post<TrashResultView>(`/mail/accounts/${accountId}/cleanup${cleanupQuery(criteria)}`, confirmation);
