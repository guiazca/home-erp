import { Module } from '@nestjs/common';
import { PrismaService } from '../../platform/prisma/prisma.service';
import { GameDealsController, FREE_OFFER_STORE } from './game-deals.controller';
import { createPrismaFreeOfferStore } from './suppliers/free-offer-catalog.prisma-store';

@Module({
  controllers: [GameDealsController],
  providers: [
    {
      provide: FREE_OFFER_STORE,
      inject: [PrismaService],
      useFactory: (prisma: PrismaService) => createPrismaFreeOfferStore(prisma),
    },
  ],
})
export class GameDealsModule {}
