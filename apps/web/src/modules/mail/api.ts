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
  /** Endereço da caixa, conhecido depois da primeira leitura. */
  providerAccountRef: string | null;
  status: MailAccountStatus;
  ownerVisible: boolean;
  connectedAt: string;
  disconnectedAt: string | null;
  /** A conta é de quem está a ver: só essa pessoa a autoriza e decide se o proprietário a vê. */
  isHolder: boolean;
  authorized: boolean;
  lastSyncedAt: string | null;
  syncError: 'RECONNECT' | 'REFUSED' | 'TEMPORARY' | null;
  syncing: boolean;
}

export interface MailAccountsListing {
  /** Falso enquanto a instalação não tiver as definições do Gmail: nada se pode ligar nem ler. */
  gmailConfigured: boolean;
  accounts: MailAccountView[];
}

export interface SubscriptionSenderView {
  sender: string;
  messageCount: number;
  totalBytes: number;
}

export interface SenderTotalView {
  sender: string;
  messageCount: number;
  totalBytes: number;
}

export interface MailSummaryView {
  messageCount: number;
  oldCount: number;
  largeAttachmentCount: number;
  subscriptionSenders: SubscriptionSenderView[];
  /** Every sender, ranked by total size. */
  senders: SenderTotalView[];
  /** The app stopped reading at its message limit: the numbers cover only what it keeps. */
  limitReached: boolean;
}

export const listMailAccounts = (): Promise<MailAccountsListing> => api.get<MailAccountsListing>('/mail/accounts');

export const addGmailAccount = (input: { label: string; ownerVisible: boolean }): Promise<MailAccountView> =>
  api.post<MailAccountView>('/mail/accounts', { provider: 'GMAIL', ...input });

/** Address of Google's consent screen, valid for ten minutes and for this person only. */
export const startGmailAuthorization = (accountId: string): Promise<{ authorizationUrl: string }> =>
  api.post<{ authorizationUrl: string }>(`/mail/accounts/${accountId}/gmail/authorization`);

export const requestMailSync = (accountId: string): Promise<MailAccountView> =>
  api.post<MailAccountView>(`/mail/accounts/${accountId}/sync`);

export const setMailOwnerVisible = (accountId: string, ownerVisible: boolean): Promise<MailAccountView> =>
  api.patch<MailAccountView>(`/mail/accounts/${accountId}/owner-visible`, { ownerVisible });

export const getMailSummary = (accountId: string): Promise<MailSummaryView> =>
  api.get<MailSummaryView>(`/mail/accounts/${accountId}/summary`);

export interface MessageFiltersView {
  text?: string;
  /** Only this sender address, exactly. */
  sender?: string;
  /** How many matches to skip, to read the next page. */
  offset?: number;
  limit?: number;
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

/** Messages shown at a time: on a phone each one is a block, and a hundred of them made one endless page. */
export const MESSAGES_PAGE = 20;

/** Where the next page starts, or undefined when everything is already shown. */
export function nextMessagesOffset(last: MessageListingView, pages: MessageListingView[]): number | undefined {
  const shown = pages.reduce((count, page) => count + page.messages.length, 0);
  return last.messages.length > 0 && shown < last.total ? shown : undefined;
}

/** Only the filters that are set are sent; an empty search has no query string. */
export const searchMailMessages = (accountId: string, filters: MessageFiltersView): Promise<MessageListingView> => {
  const params = new URLSearchParams();
  if (filters.text?.trim()) params.set('text', filters.text.trim());
  if (filters.sender !== undefined) params.set('sender', filters.sender);
  if (filters.offset) params.set('offset', String(filters.offset));
  if (filters.limit !== undefined) params.set('limit', String(filters.limit));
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
  /** Chosen messages, one by one. */
  messageIds?: string[];
}

const cleanupQuery = (criteria: CleanupCriteriaView): string => {
  const params = new URLSearchParams();
  if (criteria.senders && criteria.senders.length > 0) params.set('senders', criteria.senders.join(','));
  if (criteria.olderThanDays !== undefined) params.set('olderThanDays', String(criteria.olderThanDays));
  if (criteria.onlyLargeAttachments) params.set('onlyLargeAttachments', 'true');
  if (criteria.messageIds && criteria.messageIds.length > 0) params.set('ids', criteria.messageIds.join(','));
  const query = params.toString();
  return query ? `?${query}` : '';
};

export interface CleanupResultView {
  trashed: number;
}

/** Moves the previewed messages to the trash. The count and size must repeat the preview (409 otherwise). */
export const confirmMailCleanup = (
  accountId: string,
  criteria: CleanupCriteriaView,
  confirmation: { messageCount: number; totalBytes: number },
): Promise<CleanupResultView> => api.post<CleanupResultView>(`/mail/accounts/${accountId}/cleanup${cleanupQuery(criteria)}`, confirmation);

export interface MessageTextView extends MailMessageView {
  text: string;
  truncated: boolean;
}

/** Reads the text of one message on demand. Nothing is stored by the app. */
export const getMailMessageText = (accountId: string, providerMessageId: string): Promise<MessageTextView> =>
  api.get<MessageTextView>(`/mail/accounts/${accountId}/messages/${encodeURIComponent(providerMessageId)}/text`);

export interface CleanupPlanView {
  action: 'move-to-trash';
  requiresConfirmation: true;
  providerMessageIds: string[];
  accountIds: string[];
  messageCount: number;
  totalBytes: number;
  /** Mensagens que ficam para a confirmação seguinte. */
  remainingCount: number;
}

/** Preview only: which stored messages would move to the trash. Nothing is changed by this call. */
export const previewMailCleanup = (accountId: string, criteria: CleanupCriteriaView): Promise<CleanupPlanView> => {
  return api.get<CleanupPlanView>(`/mail/accounts/${accountId}/cleanup-preview${cleanupQuery(criteria)}`);
};

export type UnsubscribeTargetView =
  /** `oneClick`: the sender accepts a cancellation request from the app (RFC 8058). */
  | { kind: 'https'; url: string; oneClick: boolean }
  /** `pageUrl`: a page the sender also offers. A null text means the app writes "unsubscribe". */
  | { kind: 'mailto'; address: string; subject: string | null; body: string | null; pageUrl: string | null }
  | { kind: 'none'; reason: 'no-header' | 'no-safe-target' };

export interface UnsubscribePreviewView {
  sender: string;
  basedOnMessageCount: number;
  target: UnsubscribeTargetView;
}

/** Preview only: the safe unsubscribe mechanism of a sender. Nothing is followed or sent. */
export const previewMailUnsubscribe = (accountId: string, sender: string): Promise<UnsubscribePreviewView> => {
  const params = new URLSearchParams({ sender });
  return api.get<UnsubscribePreviewView>(`/mail/accounts/${accountId}/unsubscribe-preview?${params.toString()}`);
};

export type UnsubscribeConfirmationView = { sender: string; basedOnMessageCount: number } & ({ host: string } | { address: string });

export interface UnsubscribeResultView {
  requested: true;
  method: 'ONE_CLICK' | 'EMAIL';
}

/** Makes the one confirmed request, by link or by e-mail. The server reads the target itself; no link is sent from here. */
export const confirmMailUnsubscribe = (
  accountId: string,
  sender: string,
  confirmation: UnsubscribeConfirmationView,
): Promise<UnsubscribeResultView> => {
  const params = new URLSearchParams({ sender });
  return api.post<UnsubscribeResultView>(`/mail/accounts/${accountId}/unsubscribe?${params.toString()}`, confirmation);
};

export interface BlockedSenderView {
  sender: string;
  blockedAt: string;
}

export const listBlockedSenders = (accountId: string): Promise<{ senders: BlockedSenderView[] }> =>
  api.get<{ senders: BlockedSenderView[] }>(`/mail/accounts/${accountId}/blocked-senders`);

/** New messages of the sender go to the trash from now on. The ones already received stay. */
export const blockMailSender = (accountId: string, sender: string): Promise<void> =>
  api.post<void>(`/mail/accounts/${accountId}/blocked-senders`, { sender });

export const unblockMailSender = (accountId: string, sender: string): Promise<void> =>
  api.del<void>(`/mail/accounts/${accountId}/blocked-senders?${new URLSearchParams({ sender }).toString()}`);
