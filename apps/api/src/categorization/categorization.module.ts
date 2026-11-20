import { Module } from '@nestjs/common';
import { CategorizationController } from './categorization.controller';
import { CategorizationService } from './categorization.service';

@Module({ providers: [CategorizationService], controllers: [CategorizationController] })
export class CategorizationModule {}
