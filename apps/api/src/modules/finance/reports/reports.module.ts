import { Module } from '@nestjs/common';
import { ReportsService } from './reports.service';
import { ReportsController } from './reports.controller';
import { ExchangeRatesModule } from '../exchange-rates/exchange-rates.module';

@Module({ imports: [ExchangeRatesModule], providers: [ReportsService], controllers: [ReportsController], exports: [ReportsService] })
export class ReportsModule {}
