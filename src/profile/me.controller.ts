import { Body, Controller, Get, Patch } from '@nestjs/common';
import { type AuthUser, CurrentAuthUser } from '../auth/auth-user.js';
import { type UpdateMeInput, updateMeSchema } from './profile.schemas.js';
import { ProfileService } from './profile.service.js';

@Controller('me')
export class MeController {
    constructor(private readonly profile: ProfileService) { }

    @Get()
    getMe(@CurrentAuthUser() user: AuthUser) {
        return this.profile.getMe(user.id);
    }

    @Patch()
    updateMe(@CurrentAuthUser() user: AuthUser, @Body({ schema: updateMeSchema }) body: UpdateMeInput) {
        return this.profile.updateMe(user.id, body);
    }
}