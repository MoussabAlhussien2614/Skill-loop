import { Controller, Get } from '@nestjs/common';
import {
  CategoriesService,
  type CategoryResponse,
} from './categories.service.js';

@Controller('categories')
export class CategoriesController {
  constructor(private readonly categories: CategoriesService) {}

  /** Public (CAT-01). */
  @Get()
  async list(): Promise<{ data: CategoryResponse[] }> {
    return { data: await this.categories.listActive() };
  }
}
