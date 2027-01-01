// Mirror of the locales/pl catalogue in ../index.ts (same files, same structure).
// Keep the imports and the catalogue shape equal to the pt-PT block: scripts/check-locale-parity.mjs
// checks the JSON files and apps/web/src/i18n-catalogs.test.ts checks keys and placeholders.
import settings from '../../locales/pl/settings.json';
import common from '../../locales/pl/common.json';
import rules from '../../locales/pl/rules.json';
import rates from '../../locales/pl/rates.json';
import profile from '../../locales/pl/profile.json';
import inbox from '../../locales/pl/inbox.json';
import calendar from '../../locales/pl/calendar.json';
import utilities from '../../locales/pl/utilities.json';
import backup from '../../locales/pl/backup.json';
import oauth from '../../locales/pl/oauth.json';
import benefits from '../../locales/pl/benefits.json';
import warranties from '../../locales/pl/warranties.json';
import contracts from '../../locales/pl/contracts.json';
import documents from '../../locales/pl/documents.json';
import login from '../../locales/pl/login.json';
import resetPassword from '../../locales/pl/reset-password.json';
import family from '../../locales/pl/family.json';
import transfers from '../../locales/pl/transfers.json';
import annualReport from '../../locales/pl/annual-report.json';
import dashboard from '../../locales/pl/dashboard.json';
import report from '../../locales/pl/report.json';
import budget from '../../locales/pl/budget.json';
import recurring from '../../locales/pl/recurring.json';
import accounts from '../../locales/pl/accounts.json';
import errors from '../../locales/pl/errors.json';
import errorsCards from '../../locales/pl/errors-cards.json';
import errorsContracts from '../../locales/pl/errors-contracts.json';
import errorsWarranties from '../../locales/pl/errors-warranties.json';
import errorsDocuments from '../../locales/pl/errors-documents.json';
import errorsInvestments from '../../locales/pl/errors-investments.json';
import errorsPeople from '../../locales/pl/errors-people.json';
import errorsRecurring from '../../locales/pl/errors-recurring.json';
import errorsTransactions from '../../locales/pl/errors-transactions.json';
import errorsCalendar from '../../locales/pl/errors-calendar.json';
import errorsImports from '../../locales/pl/errors-imports.json';
import errorsRefunds from '../../locales/pl/errors-refunds.json';
import errorsTransfers from '../../locales/pl/errors-transfers.json';
import errorsValidation from '../../locales/pl/errors-validation.json';
import errorsImportReasons from '../../locales/pl/errors-import-reasons.json';
import errorsHttp from '../../locales/pl/errors-http.json';
import errorsBackup from '../../locales/pl/errors-backup.json';
import errorsAccounts from '../../locales/pl/errors-accounts.json';
import errorsBenefitCards from '../../locales/pl/errors-benefit-cards.json';
import errorsFamilyTasks from '../../locales/pl/errors-family-tasks.json';
import errorsGameDeals from '../../locales/pl/errors-game-deals.json';
import errorsPriceTracking from '../../locales/pl/errors-price-tracking.json';
import errorsMail from '../../locales/pl/errors-mail.json';
import errorsVideoDownloads from '../../locales/pl/errors-video-downloads.json';
import videoDownloads from '../../locales/pl/video-downloads.json';
import errorsBills from '../../locales/pl/errors-bills.json';
import errorsHealth from '../../locales/pl/errors-health.json';
import errorsAttachments from '../../locales/pl/errors-attachments.json';
import errorsAuth from '../../locales/pl/errors-auth.json';
import errorsBudgets from '../../locales/pl/errors-budgets.json';
import errorsCategorias from '../../locales/pl/errors-categorias.json';
import errorsProviders from '../../locales/pl/errors-providers.json';
import errorsVisibility from '../../locales/pl/errors-visibility.json';
import errorsExchangeRates from '../../locales/pl/errors-exchange-rates.json';
import errorsSystem from '../../locales/pl/errors-system.json';
import errorsInstance from '../../locales/pl/errors-instance.json';
import errorsApps from '../../locales/pl/errors-apps.json';
import errorsReports from '../../locales/pl/errors-reports.json';
import errorsInbox from '../../locales/pl/errors-inbox.json';
import errorsLedger from '../../locales/pl/errors-ledger.json';
import investments from '../../locales/pl/investments.json';
import cards from '../../locales/pl/cards.json';
import shell from '../../locales/pl/shell.json';
import labels from '../../locales/pl/labels.json';
import refunds from '../../locales/pl/refunds.json';
import imports from '../../locales/pl/imports.json';
import transactions from '../../locales/pl/transactions.json';
import contractsTerms from '../../locales/pl/contracts-terms.json';
import consumption from '../../locales/pl/consumption.json';
import forms from '../../locales/pl/forms.json';
import priceTracking from '../../locales/pl/price-tracking.json';
import familyTasks from '../../locales/pl/family-tasks.json';
import alerts from '../../locales/pl/alerts.json';
import gameDeals from '../../locales/pl/game-deals.json';
import mail from '../../locales/pl/mail.json';
import apps from '../../locales/pl/apps.json';

export const catalog = {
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
} as const;
