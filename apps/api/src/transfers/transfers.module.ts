import { Module } from '@nestjs/common';
import { TransfersController } from './transfers.controller';
import { TransferPairingService } from './transfer-pairing.service';
import { TransactionsModule } from '../transactions/transactions.module';
import { ExchangeRatesModule } from '../exchange-rates/exchange-rates.module';

@Module({
  imports: [TransactionsModule, ExchangeRatesModule],
  providers: [TransferPairingService],
  controllers: [TransfersController],
})
export class TransfersModule {}
