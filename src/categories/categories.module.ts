import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AdminActionsModule } from '../admin-actions/admin-actions.module.js';
import { AdminCategoriesController } from './admin-categories.controller.js';
import { AdminCategoriesService } from './admin-categories.service.js';
import { CategoriesController } from './categories.controller.js';
import { CategoriesService } from './categories.service.js';
import { CategorySuggestion } from './category-suggestion.entity.js';
import { CategorySuggestionsService } from './category-suggestions.service.js';
import { Category } from './category.entity.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([Category, CategorySuggestion]),
    AdminActionsModule,
  ],
  controllers: [CategoriesController, AdminCategoriesController],
  providers: [
    CategoriesService,
    CategorySuggestionsService,
    AdminCategoriesService,
  ],
  exports: [
    CategoriesService,
    CategorySuggestionsService,
    AdminCategoriesService,
  ],
})
export class CategoriesModule {}
