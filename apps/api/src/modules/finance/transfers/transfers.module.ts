import { Module } from '@nestjs/common';
import { TransfersController } from './transfers.controller';
import { TransferPairingService } from './transfer-pairing.service';
import { CardsModule } from '../cards/cards.module';
import { TransactionsModule } from '../transactions/transactions.module';
import { ExchangeRatesModule } from '../exchange-rates/exchange-rates.module';

@Module({
  imports: [CardsModule, TransactionsModule, ExchangeRatesModule],
  providers: [TransferPairingService],
  controllers: [TransfersController],
})
export class TransfersModule {}
