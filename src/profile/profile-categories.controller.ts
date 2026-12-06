import { Body, Controller, Delete, Get, HttpCode, Param, Post } from '@nestjs/common';
import { Permissions } from '../auth/authorization.decorators.js';
import { Permission } from '../auth/permissions.js';
import { z } from 'zod';
import { type AuthUser, CurrentAuthUser } from '../auth/auth-user.js';
import { ProfileCategoriesService, type ProfileCategoryResponse } from './profile-categories.service.js';
import { type AddProfileCategoryInput, addProfileCategorySchema } from './profile.schemas.js';

const rowId = { schema: z.uuid() };

@Controller('me/categories')
export class ProfileCategoriesController {
  constructor(private readonly categories: ProfileCategoriesService) {}

  @Permissions(Permission.PROFILE_CATEGORY_READ)
  @Get()
  async list(@CurrentAuthUser() user: AuthUser): Promise<{ data: ProfileCategoryResponse[] }> {
    return { data: await this.categories.listFor(user.id) };
  }

  @Permissions(Permission.PROFILE_CATEGORY_CREATE)
  @Post() // 201
  add(
    @CurrentAuthUser() user: AuthUser,
    @Body({ schema: addProfileCategorySchema }) body: AddProfileCategoryInput,
  ): Promise<ProfileCategoryResponse> {
    return this.categories.add(user.id, body);
  }

  @Permissions(Permission.PROFILE_CATEGORY_DELETE)
  @Delete(':id')
  @HttpCode(204)
  remove(@CurrentAuthUser() user: AuthUser, @Param('id', rowId) id: string): Promise<void> {
    return this.categories.remove(user.id, id);
  }
}