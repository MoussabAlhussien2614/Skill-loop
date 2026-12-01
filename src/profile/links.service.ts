import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { AppException } from '../common/app.exception.js';
import { SettingsService } from '../settings/settings.service.js';
import { User } from '../users/user.entity.js';
import type { CreateLinkInput, UpdateLinkInput } from './profile.schemas.js';
import { UserLink } from './user-link.entity.js';

export const MAX_LINKS_SETTING = 'limits.max_links';

/** The `Link` schema of the OpenAPI. */
export interface LinkResponse {
    id: string;
    name: string;
    url: string;
}

const toLink = (link: UserLink): LinkResponse => ({ id: link.id, name: link.name, url: link.url });

// Someone else's link answers the same as a missing one, so ids cannot be probed.
const notFound = () => new AppException(404, 'NOT_FOUND', 'Link not found');

@Injectable()
export class LinksService {
    constructor(
        @InjectRepository(UserLink) private readonly links: Repository<UserLink>,
        private readonly dataSource: DataSource,
        private readonly settings: SettingsService,
    ) { }

    /** PROF-05. Also the read API for other modules (a member's links, oldest first). */
    async listFor(userId: string): Promise<LinkResponse[]> {
        const rows = await this.links.find({ where: { userId }, order: { createdAt: 'ASC', id: 'ASC' } });
        return rows.map(toLink);
    }

    async add(userId: string, input: CreateLinkInput): Promise<LinkResponse> {
        return this.dataSource.transaction(async (manager) => {
            // Lock the member's row so two requests at once cannot both pass the limit check.
            await manager.findOne(User, { where: { id: userId }, lock: { mode: 'pessimistic_write' } });

            const limit = await this.settings.getNumber(MAX_LINKS_SETTING, manager);
            if ((await manager.countBy(UserLink, { userId })) >= limit) {
                throw new AppException(422, 'LIMIT_REACHED', `You can add at most ${limit} links`);
            }
            const link = await manager.save(manager.create(UserLink, { userId, name: input.name, url: input.url }));
            return toLink(link);
        });
    }

    async update(userId: string, id: string, input: UpdateLinkInput): Promise<LinkResponse> {
        const patch: Partial<Pick<UserLink, 'name' | 'url'>> = {};
        if (input.name !== undefined) patch.name = input.name;
        if (input.url !== undefined) patch.url = input.url;

        if (Object.keys(patch).length > 0) {
            const result = await this.links.update({ id, userId }, patch);
            if (!result.affected) throw notFound();
        }
        const link = await this.links.findOneBy({ id, userId });
        if (!link) throw notFound();
        return toLink(link);
    }

    async remove(userId: string, id: string): Promise<void> {
        const result = await this.links.delete({ id, userId });
        if (!result.affected) throw notFound();
    }
}