import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AppException } from '../common/app.exception.js';
import { isUniqueViolation } from '../common/db-errors.js';
import { User } from '../users/user.entity.js';
import { type Me, toMe } from '../users/me.mapper.js';
import { UsersService } from '../users/users.service.js';
import { WelcomeService } from '../wallet/welcome.service.js';
import type { UpdateMeInput } from './profile.schemas.js';

type ProfilePatch = Partial<Pick<User, 'fullName' | 'phone' | 'bio' | 'city' | 'language'>>;

@Injectable()
export class ProfileService {
    constructor(
        private readonly dataSource: DataSource,
        private readonly usersService: UsersService,
        private readonly welcome: WelcomeService,
    ) { }

    /** PROF-01 */
    async getMe(userId: string): Promise<Me> {
        const user = await this.usersService.findForMe(userId);
        if (!user) throw new AppException(401, 'INVALID_TOKEN', 'Invalid or expired token');
        return toMe(user);
    }

    /**
     * PROF-01, AUTH-05 (unverified members may edit). Adding a phone for the first time can give the
     * welcome points (rule 3.5), in the same transaction; changing one never does.
     */
    async updateMe(userId: string, input: UpdateMeInput): Promise<Me> {
        const patch = this.toPatch(input);
        try {
            await this.dataSource.transaction(async (manager) => {
                const user = await manager.findOne(User, { where: { id: userId }, lock: { mode: 'pessimistic_write' } });
                if (!user) throw new AppException(401, 'INVALID_TOKEN', 'Invalid or expired token');

                if (Object.keys(patch).length > 0) await manager.update(User, { id: userId }, patch);
                if (patch.phone && user.phone === null) await this.welcome.grantIfEligible(manager, userId);
            });
        } catch (error) {
            // The unique constraint is the real guard, so two members racing for one number cannot both win.
            if (isUniqueViolation(error)) {
                throw new AppException(409, 'PHONE_TAKEN', 'This phone number is already registered');
            }
            throw error;
        }
        return this.getMe(userId);
    }

    private toPatch(input: UpdateMeInput): ProfilePatch {
        const patch: ProfilePatch = {};
        if (input.fullName !== undefined) patch.fullName = input.fullName;
        if (input.phone !== undefined) patch.phone = input.phone;
        if (input.bio !== undefined) patch.bio = input.bio;
        if (input.city !== undefined) patch.city = input.city;
        if (input.language !== undefined) patch.language = input.language;
        return patch;
    }
}