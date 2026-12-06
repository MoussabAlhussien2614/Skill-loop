import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';
import { Permissions } from '../auth/authorization.decorators.js';
import { Permission } from '../auth/permissions.js';
import { z } from 'zod';
import { type AuthUser, CurrentAuthUser } from '../auth/auth-user.js';
import { LinksService, type LinkResponse } from './links.service.js';
import {
    type CreateLinkInput,
    createLinkSchema,
    type UpdateLinkInput,
    updateLinkSchema,
} from './profile.schemas.js';

const linkId = { schema: z.uuid() };

@Controller('me/links')
export class LinksController {
    constructor(private readonly links: LinksService) { }

    @Permissions(Permission.LINK_READ)
    @Get()
    async list(@CurrentAuthUser() user: AuthUser): Promise<{ data: LinkResponse[] }> {
        return { data: await this.links.listFor(user.id) };
    }

    @Permissions(Permission.LINK_CREATE)
    @Post() // 201
    add(
        @CurrentAuthUser() user: AuthUser,
        @Body({ schema: createLinkSchema }) body: CreateLinkInput,
    ): Promise<LinkResponse> {
        return this.links.add(user.id, body);
    }

    @Permissions(Permission.LINK_UPDATE)
    @Patch(':id')
    update(
        @CurrentAuthUser() user: AuthUser,
        @Param('id', linkId) id: string,
        @Body({ schema: updateLinkSchema }) body: UpdateLinkInput,
    ): Promise<LinkResponse> {
        return this.links.update(user.id, id, body);
    }

    @Permissions(Permission.LINK_DELETE)
    @Delete(':id')
    @HttpCode(204)
    remove(@CurrentAuthUser() user: AuthUser, @Param('id', linkId) id: string): Promise<void> {
        return this.links.remove(user.id, id);
    }
}