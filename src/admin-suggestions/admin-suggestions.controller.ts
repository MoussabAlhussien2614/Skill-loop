import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { Permissions } from '../auth/authorization.decorators.js';
import { Permission } from '../auth/permissions.js';
import { CurrentAuthUser, type AuthUser } from '../auth/auth-user.js';
import {
  adminSuggestionsQuerySchema,
  approveSuggestionSchema,
  mergeSuggestionSchema,
  type AdminSuggestionsQuery,
  type ApproveSuggestionInput,
  type MergeSuggestionInput,
} from '../categories/categories.schemas.js';
import type { CategorySuggestionResponse } from '../categories/category-suggestions.service.js';
import type { Page } from '../common/pagination.js';
import { AdminSuggestionsService } from './admin-suggestions.service.js';

/** Category suggestions in the admin panel (SRS 14, ADM-03, CAT-05). Admins only. */
@Controller('admin/category-suggestions')
export class AdminSuggestionsController {
  constructor(private readonly suggestions: AdminSuggestionsService) {}

  @Permissions(Permission.SUGGESTION_READ)
  @Get()
  list(
    @Query({ schema: adminSuggestionsQuerySchema })
    query: AdminSuggestionsQuery,
  ): Promise<Page<CategorySuggestionResponse>> {
    return this.suggestions.list(query);
  }

  @HttpCode(200)
  @Permissions(Permission.SUGGESTION_APPROVE)
  @Post(':id/approve')
  approve(
    @CurrentAuthUser() admin: AuthUser,
    @Param('id') id: string,
    @Body({ schema: approveSuggestionSchema }) body: ApproveSuggestionInput,
  ): Promise<CategorySuggestionResponse> {
    return this.suggestions.approve(admin.id, id, body);
  }

  @HttpCode(200)
  @Permissions(Permission.SUGGESTION_MERGE)
  @Post(':id/merge')
  merge(
    @CurrentAuthUser() admin: AuthUser,
    @Param('id') id: string,
    @Body({ schema: mergeSuggestionSchema }) body: MergeSuggestionInput,
  ): Promise<CategorySuggestionResponse> {
    return this.suggestions.merge(admin.id, id, body);
  }

  @HttpCode(200)
  @Permissions(Permission.SUGGESTION_REJECT)
  @Post(':id/reject')
  reject(
    @CurrentAuthUser() admin: AuthUser,
    @Param('id') id: string,
  ): Promise<CategorySuggestionResponse> {
    return this.suggestions.reject(admin.id, id);
  }
}
