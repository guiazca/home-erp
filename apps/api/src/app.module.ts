import { Module, MiddlewareConsumer, NestModule } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { PrismaModule } from './platform/prisma/prisma.module';
import { AuthModule } from './platform/auth/auth.module';
import { HealthModule } from './platform/health/health.module';
import { AccountsModule } from './modules/finance/accounts/accounts.module';
import { CategoriesModule } from './modules/finance/categories/categories.module';
import { LedgerModule } from './modules/finance/ledger/ledger.module';
import { CardsModule } from './modules/finance/cards/cards.module';
import { TransactionsModule } from './modules/finance/transactions/transactions.module';
import { DashboardModule } from './modules/finance/dashboard/dashboard.module';
import { RecurringModule } from './modules/finance/recurring/recurring.module';
import { BillsModule } from './modules/finance/bills/bills.module';
import { InboxModule } from './modules/finance/inbox/inbox.module';
import { ImportsModule } from './modules/finance/imports/imports.module';
import { BudgetsModule } from './modules/finance/budgets/budgets.module';
import { InvestmentsModule } from './modules/finance/investments/investments.module';
import { ReportsModule } from './modules/finance/reports/reports.module';
import { ExchangeRatesModule } from './modules/finance/exchange-rates/exchange-rates.module';
import { DocumentInboxModule } from './modules/finance/documents/document-inbox.module';
import { CategorizationModule } from './modules/finance/categorization/categorization.module';
import { TransfersModule } from './modules/finance/transfers/transfers.module';
import { ContractsModule } from './modules/finance/contracts/contracts.module';
import { WarrantiesModule } from './modules/finance/warranties/warranties.module';
import { AttachmentsModule } from './platform/attachments/attachments.module';
import { CalendarModule } from './modules/finance/calendar/calendar.module';
import { PeopleModule } from './platform/people/people.module';
import { RefundsModule } from './modules/finance/refunds/refunds.module';
import { ProvidersModule } from './modules/finance/providers/providers.module';
import { BenefitCardsModule } from './modules/finance/benefit-cards/benefit-cards.module';
import { InstanceModule } from './platform/instance/instance.module';
import { BackupModule } from './platform/backup/backup.module';
import { SystemModule } from './platform/system/system.module';
import { PriceTrackingModule } from './modules/price-tracking/price-tracking.module';
import { FamilyTasksModule } from './modules/family-tasks/family-tasks.module';
import { GameDealsModule } from './modules/game-deals/game-deals.module';
import { MailModule } from './modules/mail';
import { VideoDownloadsModule } from './modules/video-downloads/video-downloads.module';
import { AppRegistryModule } from './platform/app-registry/app-registry.module';
import { AlertsModule } from './platform/alerts/alerts.module';
import { FinanceAlertsModule } from './modules/finance/alerts/finance-alerts.module';
import { AppActivationGuard } from './platform/app-registry/app-activation.guard';
import { APP_MANIFESTS_OF_THIS_RELEASE } from './app-manifests';
import { MaintenanceModule } from './platform/maintenance/maintenance.module';
import { OrphanCollectionModule } from './platform/storage/orphan-collection.module';
import { MaintenanceMiddleware } from './platform/maintenance/maintenance.middleware';
import { SessionGuard } from './platform/auth/session.guard';
import { CorrelationMiddleware } from './platform/http/correlation.middleware';

@Module({
  imports: [
    PrismaModule,
    AppRegistryModule.forRoot(APP_MANIFESTS_OF_THIS_RELEASE),
    OrphanCollectionModule,
    AuthModule,
    AlertsModule,
    FinanceAlertsModule,
    HealthModule,
    AccountsModule,
    CategoriesModule,
    LedgerModule,
    CardsModule,
    TransactionsModule,
    DashboardModule,
    RecurringModule,
    BillsModule,
    InboxModule,
    ImportsModule,
    BudgetsModule,
    InvestmentsModule,
    ContractsModule,
    WarrantiesModule,
    AttachmentsModule,
    BenefitCardsModule,
    ProvidersModule,
    PeopleModule,
    CalendarModule,
    RefundsModule,
    ReportsModule,
    ExchangeRatesModule,
    DocumentInboxModule,
    CategorizationModule,
    TransfersModule,
    InstanceModule,
    MaintenanceModule,
    BackupModule,
    SystemModule,
    PriceTrackingModule,
    FamilyTasksModule,
    GameDealsModule,
    MailModule,
    VideoDownloadsModule,
  ],
  providers: [
    // Guard GLOBAL: uma rota nova fica protegida por omissão. Expor exige um
    // @Public() explícito e visível na revisão. Invariante I2.
    { provide: APP_GUARD, useClass: SessionGuard },
    // After the session guard: a route of an application that is not active is refused. ADR-0060.
    { provide: APP_GUARD, useExisting: AppActivationGuard },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    // Padrão com nome: a sintaxe `*` antiga já não é suportada pelo path-to-regexp.
    consumer.apply(CorrelationMiddleware).forRoutes('{*path}');
    // Durante um restauro, tudo (exceto saúde e estado) responde 503.
    consumer.apply(MaintenanceMiddleware).forRoutes('{*path}');
  }
}
