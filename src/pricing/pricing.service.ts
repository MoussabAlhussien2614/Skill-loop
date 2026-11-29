import { HttpStatus, Injectable } from '@nestjs/common';
import { CategoriesService } from '../categories/categories.service.js';
import { AppException } from '../common/app.exception.js';
import { quote, type PriceQuote } from './pricing.js';
import type { QuoteQuery } from './pricing.schemas.js';

@Injectable()
export class PricingService {
  constructor(private readonly categories: CategoriesService) {}

  async quote(query: QuoteQuery): Promise<PriceQuote> {
    const category = await this.categories.findActiveById(query.categoryId);
    if (!category) {
      throw new AppException(
        HttpStatus.NOT_FOUND,
        'NOT_FOUND',
        'Category not found',
      );
    }
    return quote(category, query);
  }
}
