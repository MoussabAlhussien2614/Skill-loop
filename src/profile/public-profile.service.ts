import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { z } from 'zod';
import { AppException } from '../common/app.exception.js';
import type { ServiceCardResponse } from '../services/services.responses.js';
import { ServicesService } from '../services/services.service.js';
import { User } from '../users/user.entity.js';
import { LinksService, type LinkResponse } from './links.service.js';
import { ProfileCategoriesService, type ProfileCategoryResponse } from './profile-categories.service.js';

/** The `PublicProfile` schema of the OpenAPI: what anyone can see (PROF-06). */
export interface PublicProfileResponse {
  id: string;
  fullName: string;
  photoUrl: string | null;
  bio: string | null;
  city: string | null;
  ratingAvg: number;
  ratingCount: number;
  completedBookingsCount: number;
  memberSince: string;
  hasVerifiedBadge: boolean;
  categories: ProfileCategoryResponse[];
  links: LinkResponse[];
  services: ServiceCardResponse[];
}

const notFound = () => new AppException(404, 'NOT_FOUND', 'Member not found');

/**
 * Every field is listed on purpose (PROF-07): nothing is copied from the user as a whole,
 * so email, phone, role, points and status can never reach this response.
 */
function toPublicProfile(
  user: User,
  parts: Pick<PublicProfileResponse, 'categories' | 'links' | 'services'>,
): PublicProfileResponse {
  return {
    id: user.id,
    fullName: user.fullName,
    photoUrl: user.photoUrl,
    bio: user.bio,
    city: user.city,
    ratingAvg: user.ratingAvg,
    ratingCount: user.ratingCount,
    completedBookingsCount: user.completedBookingsCount,
    memberSince: user.createdAt.toISOString(),
    hasVerifiedBadge: user.verifiedBadgeAt !== null,
    ...parts,
  };
}

@Injectable()
export class PublicProfileService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly links: LinksService,
    private readonly categories: ProfileCategoriesService,
    private readonly services: ServicesService,
  ) {}

  async get(id: string): Promise<PublicProfileResponse> {
    // A malformed id is "not found" too: the contract lists no other error.
    if (!z.uuid().safeParse(id).success) throw notFound();

    const user = await this.users.findOneBy({ id });
    // A suspended member looks the same as one that does not exist.
    if (!user || user.status !== 'ACTIVE') throw notFound();

    const [categories, links, services] = await Promise.all([
      this.categories.listFor(id),
      this.links.listFor(id),
      this.services.listActiveCardsOfProvider(id),
    ]);
    return toPublicProfile(user, { categories, links, services });
  }
}