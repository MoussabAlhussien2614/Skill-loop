import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';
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

    @Get()
    async list(@CurrentAuthUser() user: AuthUser): Promise<{ data: LinkResponse[] }> {
        return { data: await this.links.listFor(user.id) };
    }

    @Post() // 201
    add(
        @CurrentAuthUser() user: AuthUser,
        @Body({ schema: createLinkSchema }) body: CreateLinkInput,
    ): Promise<LinkResponse> {
        return this.links.add(user.id, body);
    }

    @Patch(':id')
    update(
        @CurrentAuthUser() user: AuthUser,
        @Param('id', linkId) id: string,
        @Body({ schema: updateLinkSchema }) body: UpdateLinkInput,
    ): Promise<LinkResponse> {
        return this.links.update(user.id, id, body);
    }

    @Delete(':id')
    @HttpCode(204)
    remove(@CurrentAuthUser() user: AuthUser, @Param('id', linkId) id: string): Promise<void> {
        return this.links.remove(user.id, id);
    }
}