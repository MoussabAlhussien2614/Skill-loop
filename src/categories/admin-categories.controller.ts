import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common';
import { CurrentAuthUser, type AuthUser } from '../auth/auth-user.js';
import { RequireAdmin } from '../auth/guards/index.js';
import {
  AdminCategoriesService,
  type AdminCategoryResponse,
} from './admin-categories.service.js';
import {
  createCategorySchema,
  updateCategorySchema,
  type CreateCategoryInput,
  type UpdateCategoryInput,
} from './categories.schemas.js';

/** Categories in the admin panel (SRS 14, ADM-02). Admins only. */
@RequireAdmin()
@Controller('admin/categories')
export class AdminCategoriesController {
  constructor(private readonly categories: AdminCategoriesService) {}

  @Get()
  async list(): Promise<{ data: AdminCategoryResponse[] }> {
    return { data: await this.categories.list() };
  }

  @Post()
  create(
    @CurrentAuthUser() admin: AuthUser,
    @Body({ schema: createCategorySchema }) body: CreateCategoryInput,
  ): Promise<AdminCategoryResponse> {
    return this.categories.create(admin.id, body);
  }

  /** Edit, activate or deactivate. The slug can't change; "Other" can't be deactivated. */
  @Patch(':id')
  update(
    @CurrentAuthUser() admin: AuthUser,
    @Param('id') id: string,
    @Body({ schema: updateCategorySchema }) body: UpdateCategoryInput,
  ): Promise<AdminCategoryResponse> {
    return this.categories.update(admin.id, id, body);
  }
}
