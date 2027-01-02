/**
 * Every key of the server data cache (TanStack Query), in one place (#620). Queries, invalidations
 * and direct reads of the cache all take the key from here, so a renamed key cannot leave behind an
 * invalidation that no longer matches anything. ESLint refuses a key written by hand elsewhere.
 *
 * `all` covers everything of the resource: invalidating it also reaches the longer keys that start
 * with it. The other entries name one read; what the read depends on is part of its key.
 */

/** A filter that may be empty, or a value that has not loaded yet. */
type Maybe = string | null | undefined;

export const queryKeys = {
  // Platform
  accessMembers: { all: ['access-members'] },
  apps: { all: ['apps'] },
  auth: { sessions: () => ['auth', 'sessions'] as const },
  backupJob: { one: (jobId: Maybe) => ['backup-job', jobId] as const },
  backupJobs: { all: ['backup-jobs'] },
  backupSets: { all: ['backup-sets'], list: (destinationId: Maybe) => ['backup-sets', destinationId] as const },
  backupStatus: { all: ['backup-status'] },
  instance: { all: ['instance'] },
  instancePublic: { all: ['instance-public'] },
  invitePreview: { one: (token: Maybe) => ['invite-preview', token] as const },
  invites: { all: ['invites'] },
  maintenance: { all: ['maintenance'] },
  me: { all: ['me'] },
  oauth: { authorizationRequest: (query: string) => ['oauth', 'authorization-request', query] as const },
  people: { all: ['people'] },
  profile: { all: ['profile'] },

  // Finance
  accounts: {
    all: ['accounts'],
    benefitPayment: (cardId: string) => ['accounts', 'benefit-payment', cardId] as const,
  },
  benefitCards: { all: ['benefit-cards'], list: (personId: Maybe) => ['benefit-cards', personId] as const },
  warranties: { all: ['warranties'], list: () => ['warranties', 'list'] as const },
  benefitMovements: { all: ['benefit-movements'], ofCard: (cardId: string) => ['benefit-movements', cardId] as const },
  benefitReport: { all: ['benefit-report'], one: (month: string, personId: Maybe) => ['benefit-report', month, personId] as const },
  benefitReversible: { all: ['benefit-reversible'], ofCard: (cardId: string) => ['benefit-reversible', cardId] as const },
  benefitTopUpMatches: { all: ['benefit-top-up-matches'], ofCard: (cardId: string) => ['benefit-top-up-matches', cardId] as const },
  bill: { one: (billId: Maybe) => ['bill', billId] as const },
  billConsumption: { ofProvider: (providerId: string) => ['bill-consumption', providerId] as const },
  billHistory: { all: ['bill-history'], ofProvider: (providerId: string) => ['bill-history', providerId] as const },
  billList: { all: ['bill-list'], ofProvider: (providerId: string) => ['bill-list', providerId] as const },
  billSettlement: { all: ['bill-settlement'], one: (billId: string) => ['bill-settlement', billId] as const },
  billVariance: { one: (billId: Maybe, againstId: Maybe) => ['bill-variance', billId, againstId] as const },
  budget: { all: ['budget'], month: (month: string) => ['budget', month] as const },
  calendar: {
    all: ['calendar'],
    list: (from: string, filters: object) => ['calendar', from, filters] as const,
    upcoming: (today: string, filters: object) => ['calendar', 'upcoming', today, filters] as const,
    projection: (from: string, to: string, personId: Maybe, accountId: Maybe) =>
      ['calendar', 'projection', from, to, personId, accountId] as const,
    fiscalCatalogue: () => ['calendar', 'fiscal-catalogue'] as const,
  },
  calendarAlerts: { all: ['calendar-alerts'] },
  calendarEvent: { one: (eventId: Maybe) => ['calendar-event', eventId] as const },
  cardPaymentCandidates: {
    all: ['card-payment-candidates'],
    list: (fromAccountId: string, amount: Maybe, date: string) => ['card-payment-candidates', fromAccountId, amount, date] as const,
  },
  cards: { all: ['cards'] },
  categories: { all: ['categories'] },
  contractAudit: { all: ['contract-audit'], one: (path: string) => ['contract-audit', path] as const },
  contractBills: { all: ['contract-bills'], ofContract: (contractId: string) => ['contract-bills', contractId] as const },
  contractHistory: { all: ['contract-history'], ofContract: (contractId: string) => ['contract-history', contractId] as const },
  contracts: { all: ['contracts'] },
  dashboard: {
    all: ['dashboard'],
    month: (month: string, accountId: Maybe, categoryId: Maybe) => ['dashboard', month, accountId, categoryId] as const,
  },
  documentInbox: { all: ['document-inbox'] },
  documentSimilar: { one: (itemId: string, target: Maybe) => ['document-similar', itemId, target] as const },
  exchangeRates: { all: ['exchange-rates'] },
  imports: {
    all: ['imports'],
    history: (cursor: Maybe) => ['imports', 'history', cursor] as const,
    lines: (batchId: string, cursor: Maybe) => ['imports', batchId, 'lines', cursor] as const,
  },
  inbox: { all: ['inbox'] },
  inboxCounts: { all: ['inbox-counts'] },
  investments: {
    portfolios: () => ['investments', 'portfolios'] as const,
    institutions: () => ['investments', 'institutions'] as const,
    assets: () => ['investments', 'assets'] as const,
  },
  providerHistory: { all: ['provider-history'], ofProvider: (providerId: string) => ['provider-history', providerId] as const },
  providers: { all: ['providers'] },
  recurring: { all: ['recurring'], dismissedCharges: (ruleId: string) => ['recurring', ruleId, 'dismissed-charges'] as const },
  recurringEndPreview: { one: (params: string) => ['recurring-end-preview', params] as const },
  refundCandidates: {
    all: ['refund-candidates'],
    list: (creditId: string, search: string) => ['refund-candidates', creditId, search] as const,
  },
  refunds: { all: ['refunds'], ofTransaction: (transactionId: string) => ['refunds', transactionId] as const },
  reportAnnual: {
    all: ['report-annual'],
    one: (year: string | number, account: Maybe, category: Maybe, currency: Maybe) =>
      ['report-annual', year, account, category, currency] as const,
  },
  reportBalances: { all: ['report-balances'], one: (month: string, person: Maybe) => ['report-balances', month, person] as const },
  reportMonthly: {
    all: ['report-monthly'],
    one: (month: string, person: Maybe, account: Maybe, category: Maybe, currency: Maybe) =>
      ['report-monthly', month, person, account, category, currency] as const,
  },
  rules: { all: ['rules'] },
  statements: { all: ['statements'], ofCard: (cardId: Maybe) => ['statements', cardId] as const },
  transactions: {
    all: ['transactions'],
    list: (search: string, kind: Maybe, cursor: Maybe) => ['transactions', search, kind, cursor] as const,
    matchOptions: () => ['transactions', 'match-options'] as const,
    debitOptions: (currency: string, search: string, cursor: Maybe) => ['transactions', 'debit-options', currency, search, cursor] as const,
    cardPurchases: {
      all: ['transactions', 'card-purchases'],
      list: (cardId: string, search: string, date: string, cursor: Maybe) =>
        ['transactions', 'card-purchases', cardId, search, date, cursor] as const,
    },
  },
  transferCandidates: { all: ['transfer-candidates'] },
  unassigned: {
    ofCard: (cardId: string) => ['unassigned', cardId] as const,
    list: (cardId: string, cursor: Maybe) => ['unassigned', cardId, cursor] as const,
  },

  // Other applications
  alerts: { all: ['alerts'], list: ['alerts', 'list'] as const },
  familyTasks: { all: ['family-tasks'], list: (allDone: boolean) => ['family-tasks', 'list', allDone] as const },
  gameDeals: { all: ['game-deals'], freeOffers: () => ['game-deals', 'free-offers'] as const },
  mail: {
    all: ['mail'],
    accounts: () => ['mail', 'accounts'] as const,
    blocked: (accountId: string) => ['mail', 'blocked', accountId] as const,
    group: (accountId: string, sender: Maybe) => ['mail', 'group', accountId, sender] as const,
    messages: (accountId: string, version: Maybe, filters: unknown) => ['mail', 'messages', accountId, version, filters] as const,
    summary: (accountId: Maybe, version: Maybe) => ['mail', 'summary', accountId, version] as const,
  },
  priceTracking: {
    all: ['price-tracking'],
    alerts: () => ['price-tracking', 'alerts'] as const,
    items: () => ['price-tracking', 'items'] as const,
    observations: (itemId: Maybe) => ['price-tracking', 'observations', itemId] as const,
  },
  videoDownloads: { jobs: () => ['video-downloads', 'jobs'] as const },
} as const;
