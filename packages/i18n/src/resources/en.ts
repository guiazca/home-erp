// Mirror of the locales/en catalogue in ../index.ts (same files, same structure).
// Keep the imports and the catalogue shape equal to the pt-PT block: scripts/check-locale-parity.mjs
// checks the JSON files and apps/web/src/i18n-catalogs.test.ts checks keys and placeholders.
import settings from '../../locales/en/settings.json';
import common from '../../locales/en/common.json';
import rules from '../../locales/en/rules.json';
import rates from '../../locales/en/rates.json';
import profile from '../../locales/en/profile.json';
import inbox from '../../locales/en/inbox.json';
import calendar from '../../locales/en/calendar.json';
import utilities from '../../locales/en/utilities.json';
import backup from '../../locales/en/backup.json';
import oauth from '../../locales/en/oauth.json';
import benefits from '../../locales/en/benefits.json';
import warranties from '../../locales/en/warranties.json';
import contracts from '../../locales/en/contracts.json';
import documents from '../../locales/en/documents.json';
import login from '../../locales/en/login.json';
import resetPassword from '../../locales/en/reset-password.json';
import family from '../../locales/en/family.json';
import transfers from '../../locales/en/transfers.json';
import annualReport from '../../locales/en/annual-report.json';
import dashboard from '../../locales/en/dashboard.json';
import report from '../../locales/en/report.json';
import budget from '../../locales/en/budget.json';
import recurring from '../../locales/en/recurring.json';
import accounts from '../../locales/en/accounts.json';
import errors from '../../locales/en/errors.json';
import errorsCards from '../../locales/en/errors-cards.json';
import errorsContracts from '../../locales/en/errors-contracts.json';
import errorsWarranties from '../../locales/en/errors-warranties.json';
import errorsDocuments from '../../locales/en/errors-documents.json';
import errorsInvestments from '../../locales/en/errors-investments.json';
import errorsPeople from '../../locales/en/errors-people.json';
import errorsRecurring from '../../locales/en/errors-recurring.json';
import errorsTransactions from '../../locales/en/errors-transactions.json';
import errorsCalendar from '../../locales/en/errors-calendar.json';
import errorsImports from '../../locales/en/errors-imports.json';
import errorsRefunds from '../../locales/en/errors-refunds.json';
import errorsTransfers from '../../locales/en/errors-transfers.json';
import errorsValidation from '../../locales/en/errors-validation.json';
import errorsImportReasons from '../../locales/en/errors-import-reasons.json';
import errorsHttp from '../../locales/en/errors-http.json';
import errorsBackup from '../../locales/en/errors-backup.json';
import errorsAccounts from '../../locales/en/errors-accounts.json';
import errorsBenefitCards from '../../locales/en/errors-benefit-cards.json';
import errorsFamilyTasks from '../../locales/en/errors-family-tasks.json';
import errorsGameDeals from '../../locales/en/errors-game-deals.json';
import errorsPriceTracking from '../../locales/en/errors-price-tracking.json';
import errorsMail from '../../locales/en/errors-mail.json';
import errorsVideoDownloads from '../../locales/en/errors-video-downloads.json';
import videoDownloads from '../../locales/en/video-downloads.json';
import errorsBills from '../../locales/en/errors-bills.json';
import errorsHealth from '../../locales/en/errors-health.json';
import errorsAttachments from '../../locales/en/errors-attachments.json';
import errorsAuth from '../../locales/en/errors-auth.json';
import errorsBudgets from '../../locales/en/errors-budgets.json';
import errorsCategorias from '../../locales/en/errors-categorias.json';
import errorsProviders from '../../locales/en/errors-providers.json';
import errorsVisibility from '../../locales/en/errors-visibility.json';
import errorsExchangeRates from '../../locales/en/errors-exchange-rates.json';
import errorsSystem from '../../locales/en/errors-system.json';
import errorsInstance from '../../locales/en/errors-instance.json';
import errorsApps from '../../locales/en/errors-apps.json';
import errorsReports from '../../locales/en/errors-reports.json';
import errorsInbox from '../../locales/en/errors-inbox.json';
import errorsLedger from '../../locales/en/errors-ledger.json';
import investments from '../../locales/en/investments.json';
import cards from '../../locales/en/cards.json';
import shell from '../../locales/en/shell.json';
import labels from '../../locales/en/labels.json';
import refunds from '../../locales/en/refunds.json';
import imports from '../../locales/en/imports.json';
import transactions from '../../locales/en/transactions.json';
import contractsTerms from '../../locales/en/contracts-terms.json';
import consumption from '../../locales/en/consumption.json';
import forms from '../../locales/en/forms.json';
import priceTracking from '../../locales/en/price-tracking.json';
import familyTasks from '../../locales/en/family-tasks.json';
import alerts from '../../locales/en/alerts.json';
import gameDeals from '../../locales/en/game-deals.json';
import mail from '../../locales/en/mail.json';
import apps from '../../locales/en/apps.json';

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
