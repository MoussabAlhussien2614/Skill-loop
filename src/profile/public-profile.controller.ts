import { Controller, Get, Param } from '@nestjs/common';
import { Public } from '../auth/authorization.decorators.js';
import { PublicProfileService, type PublicProfileResponse } from './public-profile.service.js';

@Controller('users')
export class PublicProfileController {
    constructor(private readonly profiles: PublicProfileService) { }

    /** PROF-06, PROF-07: anyone, no login. (`GET /users/:id/reviews` lives in the reviews module.) */
    @Public()
    @Get(':id')
    get(@Param('id') id: string): Promise<PublicProfileResponse> {
        return this.profiles.get(id);
    }
}