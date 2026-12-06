import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  UploadedFiles,
  UseInterceptors,
} from '@nestjs/common';
import { Permissions } from '../auth/authorization.decorators.js';
import { Permission } from '../auth/permissions.js';
import { CurrentAuthUser, type AuthUser } from '../auth/auth-user.js';
import type { DisputeResponse } from './disputes.responses.js';
import {
  disputeResponseSchema,
  openDisputeSchema,
  type DisputeResponseInput,
  type OpenDisputeInput,
} from './disputes.schemas.js';
import { DisputesService } from './disputes.service.js';
import {
  EvidenceFilesInterceptor,
  type UploadedImage,
} from './evidence-files.interceptor.js';

/**
 * Disputes for the two sides of a booking (SRS 10.4). Logged-in members; the
 * service checks the caller's side, as bookings does. Multipart: text fields
 * plus up to 5 `images`.
 */
@Controller()
export class DisputesController {
  constructor(private readonly disputes: DisputesService) {}

  /** The booking's receiver (9.3 #12, #13). */
  @Permissions(Permission.DISPUTE_OPEN)
  @Post('bookings/:id/dispute')
  @UseInterceptors(EvidenceFilesInterceptor)
  open(
    @CurrentAuthUser() user: AuthUser,
    @Param('id') bookingId: string,
    @Body({ schema: openDisputeSchema }) body: OpenDisputeInput,
    @UploadedFiles() files: UploadedImage[] | undefined,
  ): Promise<DisputeResponse> {
    return this.disputes.open(user.id, bookingId, body, files ?? []);
  }

  /** Either side of the booking. */
  @Permissions(Permission.DISPUTE_READ)
  @Get('disputes/:id')
  get(
    @CurrentAuthUser() user: AuthUser,
    @Param('id') id: string,
  ): Promise<DisputeResponse> {
    return this.disputes.get(user.id, id);
  }

  /** The booking's provider, once (DISP-04). */
  @HttpCode(200)
  @Permissions(Permission.DISPUTE_RESPOND)
  @Post('disputes/:id/response')
  @UseInterceptors(EvidenceFilesInterceptor)
  respond(
    @CurrentAuthUser() user: AuthUser,
    @Param('id') id: string,
    @Body({ schema: disputeResponseSchema }) body: DisputeResponseInput,
    @UploadedFiles() files: UploadedImage[] | undefined,
  ): Promise<DisputeResponse> {
    return this.disputes.respond(user.id, id, body, files ?? []);
  }
}
