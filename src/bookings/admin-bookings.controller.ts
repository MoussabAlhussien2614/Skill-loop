import { Controller, Get, Param, Query } from '@nestjs/common';
import { RequireAdmin } from '../auth/guards/index.js';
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
@RequireAdmin()
@Controller('admin/bookings')
export class AdminBookingsController {
  constructor(private readonly bookings: BookingsService) {}

  @Get()
  list(
    @Query({ schema: adminBookingsSchema }) query: AdminBookingsQuery,
  ): Promise<Page<AdminBookingListItemResponse>> {
    return this.bookings.adminList(query);
  }

  /** Every booking field, both sides with contacts, the dispute and the history. */
  @Get(':id')
  details(@Param('id') id: string): Promise<AdminBookingDetailsResponse> {
    return this.bookings.adminDetails(id);
  }
}
