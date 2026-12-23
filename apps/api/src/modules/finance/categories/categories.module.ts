import { Module } from '@nestjs/common';
import { CategoriesController, CategoriesService } from './categories.controller';

@Module({
  providers: [CategoriesService],
  controllers: [CategoriesController],
  exports: [CategoriesService],
})
export class CategoriesModule {}
