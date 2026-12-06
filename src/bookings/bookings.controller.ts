import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { Permissions } from '../auth/authorization.decorators.js';
import { Permission } from '../auth/permissions.js';
import { CurrentAuthUser, type AuthUser } from '../auth/auth-user.js';
import { RequireVerified } from '../auth/guards/index.js';
import type { Page } from '../common/pagination.js';
import type {
  BookingDetailsResponse,
  BookingListItemResponse,
} from './bookings.responses.js';
import {
  cancelBookingSchema,
  createBookingSchema,
  declineBookingSchema,
  deliverBookingSchema,
  listBookingsSchema,
  requestChangesSchema,
  scheduleBookingSchema,
  type CancelBookingInput,
  type CreateBookingInput,
  type DeclineBookingInput,
  type DeliverBookingInput,
  type ListBookingsQuery,
  type RequestChangesInput,
  type ScheduleBookingInput,
} from './bookings.schemas.js';
import { BookingsService } from './bookings.service.js';

/**
 * Bookings (SRS 9.10), without /dispute and /review. A malformed booking id
 * is a 404 (the service checks it). Every action returns the full, updated
 * BookingDetails as the caller sees it.
 */
@Controller('bookings')
export class BookingsController {
  constructor(private readonly bookings: BookingsService) {}

  /** Verified member (BOOK-01). */
  @RequireVerified()
  @Permissions(Permission.BOOKING_CREATE)
  @Post()
  create(
    @CurrentAuthUser() user: AuthUser,
    @Body({ schema: createBookingSchema }) body: CreateBookingInput,
  ): Promise<BookingDetailsResponse> {
    return this.bookings.create(user.id, body);
  }

  @Permissions(Permission.BOOKING_READ)
  @Get()
  list(
    @CurrentAuthUser() user: AuthUser,
    @Query({ schema: listBookingsSchema }) query: ListBookingsQuery,
  ): Promise<Page<BookingListItemResponse>> {
    return this.bookings.list(user.id, query);
  }

  @Permissions(Permission.BOOKING_READ)
  @Get(':id')
  get(
    @CurrentAuthUser() user: AuthUser,
    @Param('id') id: string,
  ): Promise<BookingDetailsResponse> {
    return this.bookings.get(user.id, id);
  }

  @HttpCode(200)
  @Permissions(Permission.BOOKING_ACCEPT)
  @Post(':id/accept')
  accept(
    @CurrentAuthUser() user: AuthUser,
    @Param('id') id: string,
  ): Promise<BookingDetailsResponse> {
    return this.bookings.accept(user.id, id);
  }

  @HttpCode(200)
  @Permissions(Permission.BOOKING_DECLINE)
  @Post(':id/decline')
  decline(
    @CurrentAuthUser() user: AuthUser,
    @Param('id') id: string,
    @Body({ schema: declineBookingSchema }) body: DeclineBookingInput,
  ): Promise<BookingDetailsResponse> {
    return this.bookings.decline(user.id, id, body);
  }

  @HttpCode(200)
  @Permissions(Permission.BOOKING_CANCEL)
  @Post(':id/cancel')
  cancel(
    @CurrentAuthUser() user: AuthUser,
    @Param('id') id: string,
    @Body({ schema: cancelBookingSchema }) body: CancelBookingInput,
  ): Promise<BookingDetailsResponse> {
    return this.bookings.cancel(user.id, id, body);
  }

  @Permissions(Permission.BOOKING_SCHEDULE)
  @Patch(':id/schedule')
  schedule(
    @CurrentAuthUser() user: AuthUser,
    @Param('id') id: string,
    @Body({ schema: scheduleBookingSchema }) body: ScheduleBookingInput,
  ): Promise<BookingDetailsResponse> {
    return this.bookings.schedule(user.id, id, body);
  }

  @HttpCode(200)
  @Permissions(Permission.BOOKING_DELIVER)
  @Post(':id/deliver')
  deliver(
    @CurrentAuthUser() user: AuthUser,
    @Param('id') id: string,
    @Body({ schema: deliverBookingSchema }) body: DeliverBookingInput,
  ): Promise<BookingDetailsResponse> {
    return this.bookings.deliver(user.id, id, body);
  }

  @HttpCode(200)
  @Permissions(Permission.BOOKING_REQUEST_CHANGES)
  @Post(':id/request-changes')
  requestChanges(
    @CurrentAuthUser() user: AuthUser,
    @Param('id') id: string,
    @Body({ schema: requestChangesSchema }) body: RequestChangesInput,
  ): Promise<BookingDetailsResponse> {
    return this.bookings.requestChanges(user.id, id, body);
  }

  @HttpCode(200)
  @Permissions(Permission.BOOKING_CONFIRM)
  @Post(':id/confirm')
  confirm(
    @CurrentAuthUser() user: AuthUser,
    @Param('id') id: string,
  ): Promise<BookingDetailsResponse> {
    return this.bookings.confirm(user.id, id);
  }
}
