import { Body, Controller, Get, Patch } from '@nestjs/common';
import { Permissions } from '../auth/authorization.decorators.js';
import { Permission } from '../auth/permissions.js';
import { type AuthUser, CurrentAuthUser } from '../auth/auth-user.js';
import { type UpdateMeInput, updateMeSchema } from './profile.schemas.js';
import { ProfileService } from './profile.service.js';

@Controller('me')
export class MeController {
    constructor(private readonly profile: ProfileService) { }

    @Permissions(Permission.PROFILE_READ)
    @Get()
    getMe(@CurrentAuthUser() user: AuthUser) {
        return this.profile.getMe(user.id);
    }

    @Permissions(Permission.PROFILE_UPDATE)
    @Patch()
    updateMe(@CurrentAuthUser() user: AuthUser, @Body({ schema: updateMeSchema }) body: UpdateMeInput) {
        return this.profile.updateMe(user.id, body);
    }
}