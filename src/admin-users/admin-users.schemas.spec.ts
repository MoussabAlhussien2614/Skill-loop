import {
  adminUsersQuerySchema,
  pointsAdjustmentSchema,
  suspendSchema,
} from './admin-users.schemas.js';

describe('admin members schemas (OpenAPI v1.4.2)', () => {
  it('list query: page defaults, empty q dropped, status and role enums', () => {
    expect(adminUsersQuerySchema.parse({ q: '  ' })).toEqual({
      page: 1,
      pageSize: 20,
      q: undefined,
    });
    expect(
      adminUsersQuerySchema.parse({
        q: ' reem ',
        status: 'SUSPENDED',
        role: 'USER',
      }),
    ).toMatchObject({ q: 'reem', status: 'SUSPENDED', role: 'USER' });
    expect(adminUsersQuerySchema.safeParse({ status: 'BANNED' }).success).toBe(
      false,
    );
    expect(adminUsersQuerySchema.safeParse({ pageSize: 51 }).success).toBe(
      false,
    );
  });

  it('suspend: a reason of 5-300 characters, trimmed', () => {
    expect(suspendSchema.parse({ reason: '  Repeated no-shows.  ' })).toEqual({
      reason: 'Repeated no-shows.',
    });
    expect(suspendSchema.safeParse({ reason: '    bad ' }).success).toBe(false);
    expect(suspendSchema.safeParse({ reason: 'x'.repeat(301) }).success).toBe(
      false,
    );
    expect(suspendSchema.safeParse({}).success).toBe(false);
  });

  it('points adjustment: a whole number other than 0, and a reason', () => {
    const reason = 'Compensation for a problem.';
    expect(pointsAdjustmentSchema.parse({ amount: -20, reason })).toEqual({
      amount: -20,
      reason,
    });
    for (const amount of [0, 1.5, '20', 2 ** 31]) {
      expect(pointsAdjustmentSchema.safeParse({ amount, reason }).success).toBe(
        false,
      );
    }
    expect(
      pointsAdjustmentSchema.safeParse({ amount: 5, reason, extra: 1 }).success,
    ).toBe(false);
  });
});
