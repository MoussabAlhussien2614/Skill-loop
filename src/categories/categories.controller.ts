import { Controller, Get } from '@nestjs/common';
import { Public } from '../auth/authorization.decorators.js';
import {
  CategoriesService,
  type CategoryResponse,
} from './categories.service.js';

@Controller('categories')
export class CategoriesController {
  constructor(private readonly categories: CategoriesService) {}

  /** Anyone, no login (CAT-01): opts out of the global auth guard. */
  @Public()
  @Get()
  async list(): Promise<{ data: CategoryResponse[] }> {
    return { data: await this.categories.listActive() };
  }
}
