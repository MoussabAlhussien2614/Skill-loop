import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CategoriesController } from './categories.controller.js';
import { CategoriesService } from './categories.service.js';
import { CategorySuggestion } from './category-suggestion.entity.js';
import { CategorySuggestionsService } from './category-suggestions.service.js';
import { Category } from './category.entity.js';

@Module({
  imports: [TypeOrmModule.forFeature([Category, CategorySuggestion])],
  controllers: [CategoriesController],
  providers: [CategoriesService, CategorySuggestionsService],
  exports: [CategoriesService, CategorySuggestionsService],
})
export class CategoriesModule {}
