import { HttpStatus, Injectable } from '@nestjs/common';
import { CategoriesService } from '../categories/categories.service.js';
import { AppException } from '../common/app.exception.js';
import { SettingsService } from '../settings/settings.service.js';
import {
  COMPLEXITIES,
  PRICING_SETTINGS,
  SESSION_LEVELS,
} from './pricing.constants.js';
import {
  quote,
  type PriceQuote,
  type PricingFactors,
  type PricingInput,
  type PricingSettings,
} from './pricing.js';
import type { QuoteQuery } from './pricing.schemas.js';

/** The pricing settings plus the allowed session lengths (SRS 7.2). */
export interface PricingConfig extends PricingSettings {
  sessionDurations: number[];
}

@Injectable()
export class PricingService {
  constructor(
    private readonly categories: CategoriesService,
    private readonly settings: SettingsService,
  ) {}

  /** GET /pricing/quote (SRS 7.5). */
  async quote(query: QuoteQuery): Promise<PriceQuote> {
    const config = await this.config();
    const category = await this.categories.findActiveById(query.categoryId);
    if (!category) {
      throw new AppException(
        HttpStatus.NOT_FOUND,
        'NOT_FOUND',
        'Category not found',
      );
    }
    return this.calculate(category, query, config);
  }

  /**
   * The quote for a category the caller already has. For the services module,
   * which validates a price on create and edit (SRV-R1).
   */
  calculate(
    category: PricingFactors,
    input: PricingInput,
    config: PricingConfig,
  ): PriceQuote {
    if (
      input.type === 'SESSION' &&
      !config.sessionDurations.includes(input.durationMinutes)
    ) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'VALIDATION_ERROR',
        'Some fields are invalid',
        [
          {
            field: 'durationMinutes',
            message: `Must be one of ${config.sessionDurations.join(', ')}`,
          },
        ],
      );
    }
    return quote(category, input, config);
  }

  /** The current pricing settings (SRS 18), read once per call. */
  async config(): Promise<PricingConfig> {
    const [
      levelMultipliers,
      complexityMultipliers,
      adjustPercent,
      sessionDurations,
    ] = await Promise.all([
      this.settings.getNumberRecord(
        PRICING_SETTINGS.levelMultiplier,
        SESSION_LEVELS,
      ),
      this.settings.getNumberRecord(
        PRICING_SETTINGS.complexityMultiplier,
        COMPLEXITIES,
      ),
      this.settings.getNumber(PRICING_SETTINGS.adjustPercent),
      this.settings.getNumberList(PRICING_SETTINGS.sessionDurations),
    ]);
    return {
      levelMultipliers,
      complexityMultipliers,
      adjustPercent,
      sessionDurations,
    };
  }
}
