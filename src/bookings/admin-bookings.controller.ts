import { Controller, Get, Param, Query } from '@nestjs/common';
import { Permissions } from '../auth/authorization.decorators.js';
import { Permission } from '../auth/permissions.js';
import type { Page } from '../common/pagination.js';
import type {
  AdminBookingDetailsResponse,
  AdminBookingListItemResponse,
} from './bookings.responses.js';
import {
  adminBookingsSchema,
  type AdminBookingsQuery,
} from './bookings.schemas.js';
import { BookingsService } from './bookings.service.js';

/** Bookings in the admin panel (SRS 14, ADM-09): search and view, read-only. Admins only. */
@Controller('admin/bookings')
export class AdminBookingsController {
  constructor(private readonly bookings: BookingsService) {}

  @Permissions(Permission.BOOKING_READ_ANY)
  @Get()
  list(
    @Query({ schema: adminBookingsSchema }) query: AdminBookingsQuery,
  ): Promise<Page<AdminBookingListItemResponse>> {
    return this.bookings.adminList(query);
  }

  /** Every booking field, both sides with contacts, the dispute and the history. */
  @Permissions(Permission.BOOKING_READ_ANY)
  @Get(':id')
  details(@Param('id') id: string): Promise<AdminBookingDetailsResponse> {
    return this.bookings.adminDetails(id);
  }
}
