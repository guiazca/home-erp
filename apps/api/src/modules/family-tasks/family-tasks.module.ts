import { Module } from '@nestjs/common';
import { FamilyTasksController } from './family-tasks.controller';
import { FamilyTasksService } from './family-tasks.service';

@Module({ controllers: [FamilyTasksController], providers: [FamilyTasksService] })
export class FamilyTasksModule {}
