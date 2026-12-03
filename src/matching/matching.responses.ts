import type { ServiceCardResponse } from '../services/services.responses.js';

/** OpenAPI `SwapService`: the member's own service the provider could book. */
export interface SwapServiceResponse {
  id: string;
  title: string;
  pricePoints: number;
}

/** OpenAPI `Match`: one "Find a swap" result (SRS 8.3). */
export interface MatchResponse {
  service: ServiceCardResponse;
  keywordMatch: boolean;
  isMutual: boolean;
  isBalanced: boolean;
  mySwapService: SwapServiceResponse | null;
  pointsDifference: number | null;
  canAfford: boolean;
  pointsNeeded: number;
}

/** What the ranking query says about one result, before the card is attached. */
export interface RankedMatch {
  keywordMatch: boolean;
  isBalanced: boolean;
  mySwapService: SwapServiceResponse | null;
}

/** SRS 8.3 step 7: the points picture, from the prices and the member's balance. */
export function toMatch(
  service: ServiceCardResponse,
  ranked: RankedMatch,
  pointsAvailable: number,
): MatchResponse {
  const swap = ranked.mySwapService;
  return {
    service,
    keywordMatch: ranked.keywordMatch,
    isMutual: swap !== null,
    isBalanced: ranked.isBalanced,
    mySwapService: swap,
    pointsDifference: swap ? service.pricePoints - swap.pricePoints : null,
    canAfford: pointsAvailable >= service.pricePoints,
    pointsNeeded: Math.max(0, service.pricePoints - pointsAvailable),
  };
}
