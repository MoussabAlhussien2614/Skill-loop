import { Body, Controller, Get, Post } from '@nestjs/common';
import { Permissions } from '../auth/authorization.decorators.js';
import { Permission } from '../auth/permissions.js';
import { CurrentAuthUser, type AuthUser } from '../auth/auth-user.js';
import type {
  MyVerificationResponse,
  VerificationRequestResponse,
} from './verification.responses.js';
import {
  createVerificationSchema,
  type CreateVerificationInput,
} from './verification.schemas.js';
import { VerificationService } from './verification.service.js';

/**
 * The member's verified badge (SRS 5.8). Logged-in members; sending a request
 * needs a verified email and a phone (VER-02), checked in the service, as in
 * bookings. A separate controller: the partner's /me routes are not touched.
 */
@Controller('me/verification')
export class MyVerificationController {
  constructor(private readonly verification: VerificationService) {}

  @Permissions(Permission.VERIFICATION_READ)
  @Get()
  get(@CurrentAuthUser() user: AuthUser): Promise<MyVerificationResponse> {
    return this.verification.getMineFor(user.id);
  }

  @Permissions(Permission.VERIFICATION_CREATE)
  @Post()
  request(
    @CurrentAuthUser() user: AuthUser,
    @Body({ schema: createVerificationSchema }) body: CreateVerificationInput,
  ): Promise<VerificationRequestResponse> {
    return this.verification.request(user.id, body);
  }
}
