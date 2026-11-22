import { Module } from '@nestjs/common';
import { AssetsService } from './assets.service';
import { InvestmentsController } from './investments.controller';
import { PortfoliosService } from './portfolios.service';

/**
 * Investimentos — Gate 5B, incremento 1 (cadastro). Não importa nem exporta
 * nada do ledger: não move dinheiro.
 */
@Module({
  providers: [PortfoliosService, AssetsService],
  controllers: [InvestmentsController],
})
export class InvestmentsModule {}
