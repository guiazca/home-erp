import settings from '../locales/pt-PT/settings.json';
import common from '../locales/pt-PT/common.json';
import rules from '../locales/pt-PT/rules.json';
import rates from '../locales/pt-PT/rates.json';
import profile from '../locales/pt-PT/profile.json';
import inbox from '../locales/pt-PT/inbox.json';
import calendar from '../locales/pt-PT/calendar.json';
import utilities from '../locales/pt-PT/utilities.json';
import backup from '../locales/pt-PT/backup.json';
import oauth from '../locales/pt-PT/oauth.json';
import benefits from '../locales/pt-PT/benefits.json';
import warranties from '../locales/pt-PT/warranties.json';
import contracts from '../locales/pt-PT/contracts.json';
import documents from '../locales/pt-PT/documents.json';
import login from '../locales/pt-PT/login.json';
import resetPassword from '../locales/pt-PT/reset-password.json';
import family from '../locales/pt-PT/family.json';
import transfers from '../locales/pt-PT/transfers.json';
import annualReport from '../locales/pt-PT/annual-report.json';
import dashboard from '../locales/pt-PT/dashboard.json';
import report from '../locales/pt-PT/report.json';
import budget from '../locales/pt-PT/budget.json';
import recurring from '../locales/pt-PT/recurring.json';
import accounts from '../locales/pt-PT/accounts.json';
import errors from '../locales/pt-PT/errors.json';
import errorsCards from '../locales/pt-PT/errors-cards.json';
import errorsContracts from '../locales/pt-PT/errors-contracts.json';
import errorsWarranties from '../locales/pt-PT/errors-warranties.json';
import errorsDocuments from '../locales/pt-PT/errors-documents.json';
import errorsInvestments from '../locales/pt-PT/errors-investments.json';
import errorsPeople from '../locales/pt-PT/errors-people.json';
import errorsRecurring from '../locales/pt-PT/errors-recurring.json';
import errorsTransactions from '../locales/pt-PT/errors-transactions.json';
import errorsCalendar from '../locales/pt-PT/errors-calendar.json';
import errorsImports from '../locales/pt-PT/errors-imports.json';
import errorsRefunds from '../locales/pt-PT/errors-refunds.json';
import errorsTransfers from '../locales/pt-PT/errors-transfers.json';
import errorsValidation from '../locales/pt-PT/errors-validation.json';
import errorsImportReasons from '../locales/pt-PT/errors-import-reasons.json';
import errorsHttp from '../locales/pt-PT/errors-http.json';
import errorsBackup from '../locales/pt-PT/errors-backup.json';
import errorsAccounts from '../locales/pt-PT/errors-accounts.json';
import errorsBenefitCards from '../locales/pt-PT/errors-benefit-cards.json';
import errorsFamilyTasks from '../locales/pt-PT/errors-family-tasks.json';
import errorsGameDeals from '../locales/pt-PT/errors-game-deals.json';
import errorsPriceTracking from '../locales/pt-PT/errors-price-tracking.json';
import errorsMail from '../locales/pt-PT/errors-mail.json';
import errorsVideoDownloads from '../locales/pt-PT/errors-video-downloads.json';
import videoDownloads from '../locales/pt-PT/video-downloads.json';
import errorsBills from '../locales/pt-PT/errors-bills.json';
import errorsHealth from '../locales/pt-PT/errors-health.json';
import errorsAttachments from '../locales/pt-PT/errors-attachments.json';
import errorsAuth from '../locales/pt-PT/errors-auth.json';
import errorsBudgets from '../locales/pt-PT/errors-budgets.json';
import errorsCategorias from '../locales/pt-PT/errors-categorias.json';
import errorsProviders from '../locales/pt-PT/errors-providers.json';
import errorsVisibility from '../locales/pt-PT/errors-visibility.json';
import errorsExchangeRates from '../locales/pt-PT/errors-exchange-rates.json';
import errorsSystem from '../locales/pt-PT/errors-system.json';
import errorsInstance from '../locales/pt-PT/errors-instance.json';
import errorsApps from '../locales/pt-PT/errors-apps.json';
import errorsReports from '../locales/pt-PT/errors-reports.json';
import errorsInbox from '../locales/pt-PT/errors-inbox.json';
import errorsLedger from '../locales/pt-PT/errors-ledger.json';
import investments from '../locales/pt-PT/investments.json';
import cards from '../locales/pt-PT/cards.json';
import shell from '../locales/pt-PT/shell.json';
import labels from '../locales/pt-PT/labels.json';
import refunds from '../locales/pt-PT/refunds.json';
import imports from '../locales/pt-PT/imports.json';
import transactions from '../locales/pt-PT/transactions.json';
import contractsTerms from '../locales/pt-PT/contracts-terms.json';
import consumption from '../locales/pt-PT/consumption.json';
import forms from '../locales/pt-PT/forms.json';
import priceTracking from '../locales/pt-PT/price-tracking.json';
import familyTasks from '../locales/pt-PT/family-tasks.json';
import alerts from '../locales/pt-PT/alerts.json';
import gameDeals from '../locales/pt-PT/game-deals.json';
import mail from '../locales/pt-PT/mail.json';
import apps from '../locales/pt-PT/apps.json';
import { catalog as enCatalog } from './resources/en';
import { catalog as esCatalog } from './resources/es';
import { catalog as plCatalog } from './resources/pl';
import { catalog as ptBRCatalog } from './resources/pt-BR';

/**
 * The application's user-facing texts. Keys are stable English identifiers;
 * values are European Portuguese (ADR-0036). A new language adds a folder under
 * `locales/` and an entry here; no consumer of a key changes. Every language listed
 * here ships in the web bundle and is offered to the people who use the app (ADR-0064).
 */
export const DEFAULT_LOCALE = 'pt-PT';
export const DEFAULT_NS = 'settings';

export const resources = {
  'pt-PT': {
    settings,
    common,
    rules,
    rates,
    profile,
    documents,
    login,
    resetPassword,
    inbox,
    family,
    transfers,
    annualReport,
    dashboard,
    report,
    budget,
    recurring,
    accounts,
    investments,
    cards,
    refunds,
    imports,
    transactions,
    contractsTerms,
    consumption,
    forms,
    priceTracking,
    familyTasks,
    alerts,
    gameDeals,
    mail,
    apps,
    videoDownloads,
    calendar,
    utilities,
    backup,
    oauth,
    benefits,
    contracts,
    warranties,
    shell,
    labels,
    errors: {
      ...errors,
      ...errorsBudgets,
      ...errorsCategorias,
      ...errorsProviders,
      ...errorsVisibility,
      ...errorsExchangeRates,
      ...errorsSystem,
      ...errorsInstance,
      ...errorsApps,
      ...errorsReports,
      ...errorsInbox,
      ...errorsLedger,
      ...errorsAttachments,
      ...errorsAuth,
      ...errorsBackup,
      ...errorsAccounts,
      ...errorsBenefitCards,
      ...errorsFamilyTasks,
      ...errorsGameDeals,
      ...errorsPriceTracking,
      ...errorsMail,
      ...errorsVideoDownloads,
      ...errorsBills,
      ...errorsCards,
      ...errorsContracts,
      ...errorsWarranties,
      ...errorsDocuments,
      ...errorsInvestments,
      ...errorsPeople,
      ...errorsRecurring,
      ...errorsTransactions,
      ...errorsCalendar,
      ...errorsHealth,
      ...errorsImports,
      ...errorsRefunds,
      ...errorsTransfers,
      ...errorsValidation,
      ...errorsImportReasons,
      ...errorsHttp,
    },
  },
  en: enCatalog,
  es: esCatalog,
  pl: plCatalog,
  'pt-BR': ptBRCatalog,
} as const;
