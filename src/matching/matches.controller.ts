import { Controller, Get, Query } from '@nestjs/common';
import { Permissions } from '../auth/authorization.decorators.js';
import { Permission } from '../auth/permissions.js';
import { CurrentAuthUser, type AuthUser } from '../auth/auth-user.js';
import type { Page } from '../common/pagination.js';
import type { MatchResponse } from './matching.responses.js';
import { matchesQuerySchema, type MatchesQuery } from './matching.schemas.js';
import { MatchingService } from './matching.service.js';

/**
 * "Find a swap" (SRS 8.3, 8.4). Any logged-in member (the global login guard);
 * no verified-email check, because it only reads.
 */
@Controller('matches')
export class MatchesController {
  constructor(private readonly matching: MatchingService) {}

  @Permissions(Permission.MATCH_READ)
  @Get()
  find(
    @CurrentAuthUser() user: AuthUser,
    @Query({ schema: matchesQuerySchema }) query: MatchesQuery,
  ): Promise<Page<MatchResponse>> {
    return this.matching.find(user.id, query);
  }
}
