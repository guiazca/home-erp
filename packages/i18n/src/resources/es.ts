// Mirror of the locales/es catalogue in ../index.ts (same files, same structure).
// Keep the imports and the catalogue shape equal to the pt-PT block: scripts/check-locale-parity.mjs
// checks the JSON files and apps/web/src/i18n-catalogs.test.ts checks keys and placeholders.
import settings from '../../locales/es/settings.json';
import common from '../../locales/es/common.json';
import rules from '../../locales/es/rules.json';
import rates from '../../locales/es/rates.json';
import profile from '../../locales/es/profile.json';
import inbox from '../../locales/es/inbox.json';
import calendar from '../../locales/es/calendar.json';
import utilities from '../../locales/es/utilities.json';
import backup from '../../locales/es/backup.json';
import oauth from '../../locales/es/oauth.json';
import benefits from '../../locales/es/benefits.json';
import warranties from '../../locales/es/warranties.json';
import contracts from '../../locales/es/contracts.json';
import documents from '../../locales/es/documents.json';
import login from '../../locales/es/login.json';
import resetPassword from '../../locales/es/reset-password.json';
import family from '../../locales/es/family.json';
import transfers from '../../locales/es/transfers.json';
import annualReport from '../../locales/es/annual-report.json';
import dashboard from '../../locales/es/dashboard.json';
import report from '../../locales/es/report.json';
import budget from '../../locales/es/budget.json';
import recurring from '../../locales/es/recurring.json';
import accounts from '../../locales/es/accounts.json';
import errors from '../../locales/es/errors.json';
import errorsCards from '../../locales/es/errors-cards.json';
import errorsContracts from '../../locales/es/errors-contracts.json';
import errorsWarranties from '../../locales/es/errors-warranties.json';
import errorsDocuments from '../../locales/es/errors-documents.json';
import errorsInvestments from '../../locales/es/errors-investments.json';
import errorsPeople from '../../locales/es/errors-people.json';
import errorsRecurring from '../../locales/es/errors-recurring.json';
import errorsTransactions from '../../locales/es/errors-transactions.json';
import errorsCalendar from '../../locales/es/errors-calendar.json';
import errorsImports from '../../locales/es/errors-imports.json';
import errorsRefunds from '../../locales/es/errors-refunds.json';
import errorsTransfers from '../../locales/es/errors-transfers.json';
import errorsValidation from '../../locales/es/errors-validation.json';
import errorsImportReasons from '../../locales/es/errors-import-reasons.json';
import errorsHttp from '../../locales/es/errors-http.json';
import errorsBackup from '../../locales/es/errors-backup.json';
import errorsAccounts from '../../locales/es/errors-accounts.json';
import errorsBenefitCards from '../../locales/es/errors-benefit-cards.json';
import errorsFamilyTasks from '../../locales/es/errors-family-tasks.json';
import errorsGameDeals from '../../locales/es/errors-game-deals.json';
import errorsPriceTracking from '../../locales/es/errors-price-tracking.json';
import errorsMail from '../../locales/es/errors-mail.json';
import errorsVideoDownloads from '../../locales/es/errors-video-downloads.json';
import videoDownloads from '../../locales/es/video-downloads.json';
import errorsBills from '../../locales/es/errors-bills.json';
import errorsHealth from '../../locales/es/errors-health.json';
import errorsAttachments from '../../locales/es/errors-attachments.json';
import errorsAuth from '../../locales/es/errors-auth.json';
import errorsBudgets from '../../locales/es/errors-budgets.json';
import errorsCategorias from '../../locales/es/errors-categorias.json';
import errorsProviders from '../../locales/es/errors-providers.json';
import errorsVisibility from '../../locales/es/errors-visibility.json';
import errorsExchangeRates from '../../locales/es/errors-exchange-rates.json';
import errorsSystem from '../../locales/es/errors-system.json';
import errorsInstance from '../../locales/es/errors-instance.json';
import errorsApps from '../../locales/es/errors-apps.json';
import errorsReports from '../../locales/es/errors-reports.json';
import errorsInbox from '../../locales/es/errors-inbox.json';
import errorsLedger from '../../locales/es/errors-ledger.json';
import investments from '../../locales/es/investments.json';
import cards from '../../locales/es/cards.json';
import shell from '../../locales/es/shell.json';
import labels from '../../locales/es/labels.json';
import refunds from '../../locales/es/refunds.json';
import imports from '../../locales/es/imports.json';
import transactions from '../../locales/es/transactions.json';
import contractsTerms from '../../locales/es/contracts-terms.json';
import consumption from '../../locales/es/consumption.json';
import forms from '../../locales/es/forms.json';
import priceTracking from '../../locales/es/price-tracking.json';
import familyTasks from '../../locales/es/family-tasks.json';
import alerts from '../../locales/es/alerts.json';
import gameDeals from '../../locales/es/game-deals.json';
import mail from '../../locales/es/mail.json';
import apps from '../../locales/es/apps.json';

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
