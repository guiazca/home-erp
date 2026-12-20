import { Module, MiddlewareConsumer, NestModule } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { PrismaModule } from './prisma/prisma.module';
import { AuthModule } from './auth/auth.module';
import { HealthModule } from './health/health.module';
import { AccountsModule } from './accounts/accounts.module';
import { CategoriesModule } from './categories/categories.module';
import { LedgerModule } from './ledger/ledger.module';
import { CardsModule } from './cards/cards.module';
import { TransactionsModule } from './transactions/transactions.module';
import { DashboardModule } from './dashboard/dashboard.module';
import { RecurringModule } from './recurring/recurring.module';
import { BillsModule } from './bills/bills.module';
import { InboxModule } from './inbox/inbox.module';
import { ImportsModule } from './imports/imports.module';
import { BudgetsModule } from './budgets/budgets.module';
import { InvestmentsModule } from './investments/investments.module';
import { ReportsModule } from './reports/reports.module';
import { ExchangeRatesModule } from './exchange-rates/exchange-rates.module';
import { DocumentInboxModule } from './documents/document-inbox.module';
import { CategorizationModule } from './categorization/categorization.module';
import { TransfersModule } from './transfers/transfers.module';
import { ContractsModule } from './contracts/contracts.module';
import { AttachmentsModule } from './attachments/attachments.module';
import { CalendarModule } from './calendar/calendar.module';
import { PeopleModule } from './people/people.module';
import { RefundsModule } from './refunds/refunds.module';
import { ProvidersModule } from './providers/providers.module';
import { BenefitCardsModule } from './benefit-cards/benefit-cards.module';
import { InstanceModule } from './instance/instance.module';
import { BackupModule } from './backup/backup.module';
import { SystemModule } from './system/system.module';
import { MaintenanceModule } from './maintenance/maintenance.module';
import { OrphanCollectionModule } from './storage/orphan-collection.module';
import { MaintenanceMiddleware } from './maintenance/maintenance.middleware';
import { SessionGuard } from './auth/session.guard';
import { CorrelationMiddleware } from './http/correlation.middleware';

@Module({
  imports: [
    PrismaModule,
    OrphanCollectionModule,
    AuthModule,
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
  ],
  providers: [
    // Guard GLOBAL: uma rota nova fica protegida por omissão. Expor exige um
    // @Public() explícito e visível na revisão. Invariante I2.
    { provide: APP_GUARD, useClass: SessionGuard },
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
