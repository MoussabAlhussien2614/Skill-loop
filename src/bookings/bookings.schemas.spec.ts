import {
  cancelBookingSchema,
  createBookingSchema,
  declineBookingSchema,
  deliverBookingSchema,
  listBookingsSchema,
  requestChangesSchema,
  scheduleBookingSchema,
} from './bookings.schemas.js';

const SERVICE = '5e0c7a10-0000-4000-8000-000000000001';

describe('createBookingSchema', () => {
  it('needs a service id and a 10-500 character note, trimmed', () => {
    expect(
      createBookingSchema.parse({
        serviceId: SERVICE,
        note: '  Free on weekday evenings ',
      }),
    ).toEqual({
      serviceId: SERVICE,
      note: 'Free on weekday evenings',
    });
    expect(
      createBookingSchema.safeParse({ serviceId: SERVICE, note: 'short' })
        .success,
    ).toBe(false);
    expect(
      createBookingSchema.safeParse({
        serviceId: SERVICE,
        note: 'x'.repeat(501),
      }).success,
    ).toBe(false);
    expect(
      createBookingSchema.safeParse({
        serviceId: 'nope',
        note: 'Free on weekday evenings',
      }).success,
    ).toBe(false);
    expect(
      createBookingSchema.safeParse({
        serviceId: SERVICE,
        note: 'Free on weekday evenings',
        price: 1,
      }).success,
    ).toBe(false);
  });
});

describe('optional bodies (decline, cancel, deliver)', () => {
  it('accept a missing body, an empty body, or the optional fields', () => {
    for (const schema of [
      declineBookingSchema,
      cancelBookingSchema,
      deliverBookingSchema,
    ]) {
      expect(schema.parse(undefined)).toEqual({});
      expect(schema.parse({})).toEqual({});
    }
    expect(
      cancelBookingSchema.parse({ reason: 'We could not agree on a time.' }),
    ).toEqual({
      reason: 'We could not agree on a time.',
    });
    expect(
      declineBookingSchema.safeParse({ reason: 'x'.repeat(301) }).success,
    ).toBe(false);
  });

  it('deliver: note up to 1000 characters, up to 5 https links (BOOK-10)', () => {
    expect(
      deliverBookingSchema.parse({
        note: 'Sent the files on WhatsApp.',
        links: ['https://drive.example.com/a'],
      }),
    ).toEqual({
      note: 'Sent the files on WhatsApp.',
      links: ['https://drive.example.com/a'],
    });
    expect(
      deliverBookingSchema.safeParse({ links: ['http://insecure.example.com'] })
        .success,
    ).toBe(false);
    expect(
      deliverBookingSchema.safeParse({ links: ['not a link'] }).success,
    ).toBe(false);
    expect(
      deliverBookingSchema.safeParse({
        links: Array.from(
          { length: 6 },
          (_, i) => `https://x.example.com/${i}`,
        ),
      }).success,
    ).toBe(false);
    expect(
      deliverBookingSchema.safeParse({ note: 'x'.repeat(1001) }).success,
    ).toBe(false);
  });
});

describe('scheduleBookingSchema (BOOK-07)', () => {
  it('takes a future ISO date-time and gives a Date', () => {
    const future = new Date(Date.now() + 86_400_000).toISOString();
    expect(
      scheduleBookingSchema.parse({ scheduledAt: future }).scheduledAt,
    ).toEqual(new Date(future));
  });

  it('refuses a past date, a date without a time zone, and a missing date', () => {
    expect(
      scheduleBookingSchema.safeParse({ scheduledAt: '2020-01-01T10:00:00Z' })
        .success,
    ).toBe(false);
    expect(
      scheduleBookingSchema.safeParse({ scheduledAt: 'tomorrow' }).success,
    ).toBe(false);
    expect(scheduleBookingSchema.safeParse({}).success).toBe(false);
  });
});

describe('requestChangesSchema (BOOK-13)', () => {
  it('needs a 10-1000 character note', () => {
    expect(
      requestChangesSchema.safeParse({ note: 'Make the blue darker please.' })
        .success,
    ).toBe(true);
    expect(requestChangesSchema.safeParse({ note: 'darker' }).success).toBe(
      false,
    );
    expect(requestChangesSchema.safeParse({}).success).toBe(false);
  });
});

describe('listBookingsSchema (BOOK-17)', () => {
  it('takes an optional role and status', () => {
    expect(
      listBookingsSchema.parse({ role: 'provider', status: 'PENDING' }),
    ).toEqual({
      role: 'provider',
      status: 'PENDING',
      page: 1,
      pageSize: 20,
    });
    expect(listBookingsSchema.safeParse({ role: 'admin' }).success).toBe(false);
    expect(listBookingsSchema.safeParse({ status: 'LOST' }).success).toBe(
      false,
    );
  });
});
