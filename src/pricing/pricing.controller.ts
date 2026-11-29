import { Controller, Get, Query } from '@nestjs/common';
import type { PriceQuote } from './pricing.js';
import { quoteQuerySchema, type QuoteQuery } from './pricing.schemas.js';
import { PricingService } from './pricing.service.js';

@Controller('pricing')
export class PricingController {
  constructor(private readonly pricing: PricingService) {}

  // TODO: requires auth once AuthGuard is merged (SRS 6.5: members only)
  @Get('quote')
  quote(
    @Query({ schema: quoteQuerySchema }) query: QuoteQuery,
  ): Promise<PriceQuote> {
    return this.pricing.quote(query);
  }
}
