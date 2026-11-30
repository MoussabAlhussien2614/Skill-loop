import { Controller, Get, Query } from '@nestjs/common';
import type { PriceQuote } from './pricing.js';
import { quoteQuerySchema, type QuoteQuery } from './pricing.schemas.js';
import { PricingService } from './pricing.service.js';

@Controller('pricing')
export class PricingController {
  constructor(private readonly pricing: PricingService) {}

  /** Members only (SRS 6.5): the global auth guard requires a signed-in user. */
  @Get('quote')
  quote(
    @Query({ schema: quoteQuerySchema }) query: QuoteQuery,
  ): Promise<PriceQuote> {
    return this.pricing.quote(query);
  }
}
