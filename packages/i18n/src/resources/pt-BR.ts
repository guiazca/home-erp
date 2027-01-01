// Mirror of the locales/pt-BR catalogue in ../index.ts (same files, same structure).
// Keep the imports and the catalogue shape equal to the pt-PT block: scripts/check-locale-parity.mjs
// checks the JSON files and apps/web/src/i18n-catalogs.test.ts checks keys and placeholders.
import settings from '../../locales/pt-BR/settings.json';
import common from '../../locales/pt-BR/common.json';
import rules from '../../locales/pt-BR/rules.json';
import rates from '../../locales/pt-BR/rates.json';
import profile from '../../locales/pt-BR/profile.json';
import inbox from '../../locales/pt-BR/inbox.json';
import calendar from '../../locales/pt-BR/calendar.json';
import utilities from '../../locales/pt-BR/utilities.json';
import backup from '../../locales/pt-BR/backup.json';
import oauth from '../../locales/pt-BR/oauth.json';
import benefits from '../../locales/pt-BR/benefits.json';
import warranties from '../../locales/pt-BR/warranties.json';
import contracts from '../../locales/pt-BR/contracts.json';
import documents from '../../locales/pt-BR/documents.json';
import login from '../../locales/pt-BR/login.json';
import resetPassword from '../../locales/pt-BR/reset-password.json';
import family from '../../locales/pt-BR/family.json';
import transfers from '../../locales/pt-BR/transfers.json';
import annualReport from '../../locales/pt-BR/annual-report.json';
import dashboard from '../../locales/pt-BR/dashboard.json';
import report from '../../locales/pt-BR/report.json';
import budget from '../../locales/pt-BR/budget.json';
import recurring from '../../locales/pt-BR/recurring.json';
import accounts from '../../locales/pt-BR/accounts.json';
import errors from '../../locales/pt-BR/errors.json';
import errorsCards from '../../locales/pt-BR/errors-cards.json';
import errorsContracts from '../../locales/pt-BR/errors-contracts.json';
import errorsWarranties from '../../locales/pt-BR/errors-warranties.json';
import errorsDocuments from '../../locales/pt-BR/errors-documents.json';
import errorsInvestments from '../../locales/pt-BR/errors-investments.json';
import errorsPeople from '../../locales/pt-BR/errors-people.json';
import errorsRecurring from '../../locales/pt-BR/errors-recurring.json';
import errorsTransactions from '../../locales/pt-BR/errors-transactions.json';
import errorsCalendar from '../../locales/pt-BR/errors-calendar.json';
import errorsImports from '../../locales/pt-BR/errors-imports.json';
import errorsRefunds from '../../locales/pt-BR/errors-refunds.json';
import errorsTransfers from '../../locales/pt-BR/errors-transfers.json';
import errorsValidation from '../../locales/pt-BR/errors-validation.json';
import errorsImportReasons from '../../locales/pt-BR/errors-import-reasons.json';
import errorsHttp from '../../locales/pt-BR/errors-http.json';
import errorsBackup from '../../locales/pt-BR/errors-backup.json';
import errorsAccounts from '../../locales/pt-BR/errors-accounts.json';
import errorsBenefitCards from '../../locales/pt-BR/errors-benefit-cards.json';
import errorsFamilyTasks from '../../locales/pt-BR/errors-family-tasks.json';
import errorsGameDeals from '../../locales/pt-BR/errors-game-deals.json';
import errorsPriceTracking from '../../locales/pt-BR/errors-price-tracking.json';
import errorsMail from '../../locales/pt-BR/errors-mail.json';
import errorsVideoDownloads from '../../locales/pt-BR/errors-video-downloads.json';
import videoDownloads from '../../locales/pt-BR/video-downloads.json';
import errorsBills from '../../locales/pt-BR/errors-bills.json';
import errorsHealth from '../../locales/pt-BR/errors-health.json';
import errorsAttachments from '../../locales/pt-BR/errors-attachments.json';
import errorsAuth from '../../locales/pt-BR/errors-auth.json';
import errorsBudgets from '../../locales/pt-BR/errors-budgets.json';
import errorsCategorias from '../../locales/pt-BR/errors-categorias.json';
import errorsProviders from '../../locales/pt-BR/errors-providers.json';
import errorsVisibility from '../../locales/pt-BR/errors-visibility.json';
import errorsExchangeRates from '../../locales/pt-BR/errors-exchange-rates.json';
import errorsSystem from '../../locales/pt-BR/errors-system.json';
import errorsInstance from '../../locales/pt-BR/errors-instance.json';
import errorsApps from '../../locales/pt-BR/errors-apps.json';
import errorsReports from '../../locales/pt-BR/errors-reports.json';
import errorsInbox from '../../locales/pt-BR/errors-inbox.json';
import errorsLedger from '../../locales/pt-BR/errors-ledger.json';
import investments from '../../locales/pt-BR/investments.json';
import cards from '../../locales/pt-BR/cards.json';
import shell from '../../locales/pt-BR/shell.json';
import labels from '../../locales/pt-BR/labels.json';
import refunds from '../../locales/pt-BR/refunds.json';
import imports from '../../locales/pt-BR/imports.json';
import transactions from '../../locales/pt-BR/transactions.json';
import contractsTerms from '../../locales/pt-BR/contracts-terms.json';
import consumption from '../../locales/pt-BR/consumption.json';
import forms from '../../locales/pt-BR/forms.json';
import priceTracking from '../../locales/pt-BR/price-tracking.json';
import familyTasks from '../../locales/pt-BR/family-tasks.json';
import alerts from '../../locales/pt-BR/alerts.json';
import gameDeals from '../../locales/pt-BR/game-deals.json';
import mail from '../../locales/pt-BR/mail.json';
import apps from '../../locales/pt-BR/apps.json';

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
