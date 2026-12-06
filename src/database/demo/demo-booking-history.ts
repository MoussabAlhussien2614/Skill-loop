import { In, type DataSource, type EntityManager } from 'typeorm';
import {
  dashboardTrendBaseline,
  DAY_MS,
} from '../../admin-dashboard/dashboard-window.js';
import { BookingEvent } from '../../bookings/booking-event.entity.js';
import { Booking } from '../../bookings/booking.entity.js';
import { BOOKING_SETTINGS } from '../../bookings/bookings.constants.js';
import { DEMO_EMAIL_DOMAIN } from '../../common/demo-email-domain.js';
import { Service } from '../../services/service.entity.js';
import { Setting } from '../../settings/setting.entity.js';
import { User } from '../../users/user.entity.js';
import { WalletTransaction } from '../../wallet/wallet-transaction.entity.js';
import { MEMBERS, SERVICES } from './demo-content.js';

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const fixtureId = (suffix: string) =>
  `d7b1e49a-84da-4a46-997f-933a915a90${suffix}`;
const CANCELLED_ID = fixtureId('01');
const COMPLETED_ID = fixtureId('02');
const NOTE = 'بيانات تجريبية · حجز تاريخي للعرض';

interface Target {
  confirmation: string | undefined;
  database: string | undefined;
}

interface Balance {
  available: number;
  held: number;
}

type Movement = Pick<
  WalletTransaction,
  'id' | 'type' | 'userId' | 'availableChange' | 'heldChange' | 'createdAt'
> &
  Partial<Pick<WalletTransaction, 'bookingId' | 'createdBy' | 'note'>>;

export function verifyDemoBookingHistoryTarget(target: Target): string {
  if (target.confirmation !== 'yes') {
    throw new Error(
      'Set DEMO_BOOKING_HISTORY_CONFIRM=yes to confirm the dedicated demo database.',
    );
  }
  const database = target.database?.trim();
  if (!database) {
    throw new Error(
      'Set DEMO_BOOKING_HISTORY_DATABASE to the exact database name from the demo environment.',
    );
  }
  return database;
}

async function findDemoService(
  manager: EntityManager,
  providerId: string,
  key: 'linaLogo' | 'linaFigma',
) {
  const fixture = SERVICES.find((service) => service.key === key);
  if (!fixture)
    throw new Error(`The demo content does not define service fixture ${key}.`);
  const matches = await manager.findBy(Service, {
    providerId,
    title: fixture.title,
    type: fixture.type,
    status: 'ACTIVE',
  });
  if (matches.length !== 1) {
    throw new Error(
      `Expected exactly one active service for the demo fixture ${key}. Check the existing demo seed.`,
    );
  }
  return matches[0];
}

/** An inserted sequence must fit between existing entries and leave both balances unchanged. */
async function openingBalances(
  manager: EntityManager,
  members: readonly User[],
  firstAt: Date,
  lastAt: Date,
): Promise<Map<string, Balance>> {
  const rows = await manager.query<
    Array<{
      userId: string;
      available: string;
      held: string;
      availableTotal: string;
      heldTotal: string;
      consistent: boolean;
      overlaps: boolean;
    }>
  >(
    `WITH ledger AS (
       SELECT t.*, sum(available_change) OVER account AS running_available,
              sum(held_change) OVER account AS running_held
       FROM wallet_transactions t WHERE user_id = ANY($1::uuid[])
       WINDOW account AS (PARTITION BY user_id ORDER BY created_at, id ROWS UNBOUNDED PRECEDING)
     )
     SELECT u.id AS "userId",
            coalesce(sum(t.available_change) FILTER (WHERE t.created_at < $2), 0)::text AS available,
            coalesce(sum(t.held_change) FILTER (WHERE t.created_at < $2), 0)::text AS held,
            coalesce(sum(t.available_change), 0)::text AS "availableTotal",
            coalesce(sum(t.held_change), 0)::text AS "heldTotal",
            coalesce(bool_and(t.available_after = t.running_available AND t.held_after = t.running_held), true) AS consistent,
            coalesce(bool_or(t.created_at BETWEEN $2 AND $3), false) AS overlaps
     FROM users u LEFT JOIN ledger t ON t.user_id = u.id
     WHERE u.id = ANY($1::uuid[])
     GROUP BY u.id`,
    [members.map(({ id }) => id), firstAt, lastAt],
  );
  const balances = new Map<string, Balance>();
  for (const member of members) {
    const row = rows.find(({ userId }) => userId === member.id);
    if (
      !row?.consistent ||
      Number(row.availableTotal) !== member.pointsAvailable ||
      Number(row.heldTotal) !== member.pointsHeld
    ) {
      throw new Error(
        `The wallet ledger for ${member.email} does not reconcile. No booking history was written.`,
      );
    }
    if (row.overlaps) {
      throw new Error(
        `The planned history overlaps existing wallet entries for ${member.email}. No existing entries were changed.`,
      );
    }
    balances.set(member.id, {
      available: Number(row.available),
      held: Number(row.held),
    });
  }
  return balances;
}

function walletRows(
  movements: readonly Movement[],
  opening: ReadonlyMap<string, Balance>,
) {
  const balances = new Map(opening);
  const entries = movements.map((movement) => {
    const balance = balances.get(movement.userId)!;
    const available = balance.available + movement.availableChange;
    const held = balance.held + movement.heldChange;
    if (available < 0 || held < 0)
      throw new Error(
        'Demo booking history would create a negative historical balance.',
      );
    balances.set(movement.userId, { available, held });
    return { ...movement, availableAfter: available, heldAfter: held };
  });
  for (const [userId, start] of opening) {
    const end = balances.get(userId)!;
    if (start.available !== end.available || start.held !== end.held) {
      throw new Error(
        'Demo booking history would change an existing wallet balance.',
      );
    }
  }
  return entries;
}

export async function seedDemoBookingHistory(
  source: DataSource,
  target: Target,
  now = new Date(),
): Promise<number> {
  const expectedDatabase = verifyDemoBookingHistoryTarget(target);
  return source.transaction(async (manager) => {
    const [connection] = await manager.query<Array<{ name: string }>>(
      'SELECT current_database() AS name',
    );
    if (connection?.name !== expectedDatabase) {
      throw new Error(
        'Connected database does not match DEMO_BOOKING_HISTORY_DATABASE. Check the demo env file.',
      );
    }
    // Serialize manual runs. The stable primary keys also protect the inserts.
    await manager.query(
      "SELECT pg_advisory_xact_lock(hashtext('skillloop.demo.booking-history.v1')::bigint)",
    );
    const demoEmails = MEMBERS.map(
      ({ email }) => `${email}@${DEMO_EMAIL_DOMAIN}`,
    );
    if (
      (await manager.countBy(User, { email: In(demoEmails), role: 'USER' })) !==
      demoEmails.length
    ) {
      throw new Error(
        'The normal demo-server account fixtures are missing. Run seed-demo-server on the dedicated demo database first.',
      );
    }
    const receiverEmail = `samer@${DEMO_EMAIL_DOMAIN}`;
    const providerEmail = `lina@${DEMO_EMAIL_DOMAIN}`;
    const users = await manager.find(User, {
      where: {
        email: In([receiverEmail, providerEmail]),
        role: 'USER',
        status: 'ACTIVE',
      },
      order: { id: 'ASC' },
      lock: { mode: 'pessimistic_write' },
    });
    const receiver = users.find(({ email }) => email === receiverEmail);
    const provider = users.find(({ email }) => email === providerEmail);
    if (
      !receiver?.emailVerifiedAt ||
      !receiver.phone ||
      !provider?.emailVerifiedAt ||
      !provider.phone
    ) {
      throw new Error(
        'The two demo booking participants must be active and verified with a phone.',
      );
    }
    const cancelledService = await findDemoService(
      manager,
      provider.id,
      'linaFigma',
    );
    const completedService = await findDemoService(
      manager,
      provider.id,
      'linaLogo',
    );
    if (completedService.deliveryDays === null)
      throw new Error('The logo fixture must have a delivery duration.');
    const admin = await manager.findOne(User, {
      where: { role: 'ADMIN', status: 'ACTIVE' },
      order: { createdAt: 'ASC', id: 'ASC' },
    });
    if (!admin)
      throw new Error(
        'The demo database has no active admin for the history ledger.',
      );

    const existing = await manager.findBy(Booking, {
      id: In([CANCELLED_ID, COMPLETED_ID]),
    });
    if (existing.length > 0) {
      const matches = (
        id: string,
        service: Service,
        status: 'CANCELLED' | 'COMPLETED',
      ) =>
        existing.some(
          (booking) =>
            booking.id === id &&
            booking.serviceId === service.id &&
            booking.receiverId === receiver.id &&
            booking.providerId === provider.id &&
            booking.status === status &&
            booking.note === NOTE,
        );
      if (
        !matches(CANCELLED_ID, cancelledService, 'CANCELLED') ||
        !matches(COMPLETED_ID, completedService, 'COMPLETED')
      ) {
        throw new Error(
          'The stable booking-history IDs already exist but their records do not match the demo fixtures.',
        );
      }
      return 0;
    }

    const keys = [
      BOOKING_SETTINGS.pendingExpiryHours,
      BOOKING_SETTINGS.autoCompleteHours,
    ];
    const settings = await manager.findBy(Setting, { key: In(keys) });
    const hours = (key: string) => {
      const value = settings.find((setting) => setting.key === key)?.value;
      if (
        typeof value !== 'number' ||
        !Number.isSafeInteger(value) ||
        value < 1
      ) {
        throw new Error(
          `The required booking setting ${key} is missing or invalid.`,
        );
      }
      return value;
    };
    const expiry = hours(BOOKING_SETTINGS.pendingExpiryHours) * HOUR_MS;
    const autoCompletion = hours(BOOKING_SETTINGS.autoCompleteHours) * HOUR_MS;
    const baseline = dashboardTrendBaseline(now).getTime();
    const cancelledCreated = new Date(baseline - 2 * DAY_MS);
    const cancelledAt = new Date(cancelledCreated.getTime() + 15 * MINUTE_MS);
    const completedCreated = new Date(baseline - 36 * HOUR_MS);
    const acceptedAt = new Date(completedCreated.getTime() + 15 * MINUTE_MS);
    const deliveredAt = new Date(acceptedAt.getTime() + 12 * HOUR_MS);
    const completedAt = new Date(deliveredAt.getTime() + 15 * MINUTE_MS);
    const firstAt = new Date(cancelledCreated.getTime() - 1);
    const lastAt = new Date(completedAt.getTime() + 1);

    const opening = await openingBalances(manager, users, firstAt, lastAt);
    const funding = Math.max(
      cancelledService.pricePoints,
      completedService.pricePoints,
    );
    const unused = funding - completedService.pricePoints;
    const adjustment = (
      id: string,
      userId: string,
      amount: number,
      createdAt: Date,
    ): Movement => ({
      id: fixtureId(id),
      userId,
      type: 'ADMIN_ADJUSTMENT',
      availableChange: amount,
      heldChange: 0,
      createdAt,
      createdBy: admin.id,
      note: NOTE,
    });
    const movements = walletRows(
      [
        adjustment('31', receiver.id, funding, firstAt),
        {
          id: fixtureId('32'),
          bookingId: CANCELLED_ID,
          userId: receiver.id,
          type: 'BOOKING_HOLD',
          availableChange: -cancelledService.pricePoints,
          heldChange: cancelledService.pricePoints,
          createdAt: cancelledCreated,
        },
        {
          id: fixtureId('33'),
          bookingId: CANCELLED_ID,
          userId: receiver.id,
          type: 'BOOKING_REFUND',
          availableChange: cancelledService.pricePoints,
          heldChange: -cancelledService.pricePoints,
          createdAt: cancelledAt,
        },
        {
          id: fixtureId('34'),
          bookingId: COMPLETED_ID,
          userId: receiver.id,
          type: 'BOOKING_HOLD',
          availableChange: -completedService.pricePoints,
          heldChange: completedService.pricePoints,
          createdAt: completedCreated,
        },
        {
          id: fixtureId('35'),
          bookingId: COMPLETED_ID,
          userId: receiver.id,
          type: 'BOOKING_PAYMENT',
          availableChange: 0,
          heldChange: -completedService.pricePoints,
          createdAt: completedAt,
        },
        {
          id: fixtureId('36'),
          bookingId: COMPLETED_ID,
          userId: provider.id,
          type: 'BOOKING_EARNING',
          availableChange: completedService.pricePoints,
          heldChange: 0,
          createdAt: completedAt,
        },
        adjustment('37', provider.id, -completedService.pricePoints, lastAt),
        ...(unused > 0 ? [adjustment('38', receiver.id, -unused, lastAt)] : []),
      ],
      opening,
    );

    const snapshot = (id: string, service: Service, createdAt: Date) => ({
      id,
      serviceId: service.id,
      receiverId: receiver.id,
      providerId: provider.id,
      categoryId: service.categoryId,
      serviceTitle: service.title,
      serviceType: service.type,
      durationMinutes: service.durationMinutes,
      deliveryDays: service.deliveryDays,
      pricePoints: service.pricePoints,
      note: NOTE,
      createdAt,
      expiresAt: new Date(createdAt.getTime() + expiry),
    });
    await manager.insert(Booking, [
      {
        ...snapshot(CANCELLED_ID, cancelledService, cancelledCreated),
        status: 'CANCELLED',
        cancelledAt,
        cancelledBy: 'RECEIVER',
        cancelReason: NOTE,
        updatedAt: cancelledAt,
      },
      {
        ...snapshot(COMPLETED_ID, completedService, completedCreated),
        status: 'COMPLETED',
        acceptedAt,
        deliveredAt,
        completedAt,
        updatedAt: completedAt,
        deliveryNote: NOTE,
        dueAt: new Date(
          acceptedAt.getTime() + completedService.deliveryDays * DAY_MS,
        ),
        autoCompleteAt: new Date(deliveredAt.getTime() + autoCompletion),
      },
    ]);
    const event = (
      id: string,
      booking: string,
      action: BookingEvent['action'],
      fromStatus: BookingEvent['fromStatus'],
      toStatus: BookingEvent['toStatus'],
      actorRole: 'RECEIVER' | 'PROVIDER',
      createdAt: Date,
    ) => ({
      id: fixtureId(id),
      bookingId: booking,
      action,
      fromStatus,
      toStatus,
      actorRole,
      createdAt,
      actorId: actorRole === 'RECEIVER' ? receiver.id : provider.id,
    });
    await manager.insert(BookingEvent, [
      event(
        '11',
        CANCELLED_ID,
        'CREATED',
        null,
        'PENDING',
        'RECEIVER',
        cancelledCreated,
      ),
      {
        ...event(
          '12',
          CANCELLED_ID,
          'CANCELLED',
          'PENDING',
          'CANCELLED',
          'RECEIVER',
          cancelledAt,
        ),
        note: NOTE,
      },
      event(
        '21',
        COMPLETED_ID,
        'CREATED',
        null,
        'PENDING',
        'RECEIVER',
        completedCreated,
      ),
      event(
        '22',
        COMPLETED_ID,
        'ACCEPTED',
        'PENDING',
        'ACCEPTED',
        'PROVIDER',
        acceptedAt,
      ),
      {
        ...event(
          '23',
          COMPLETED_ID,
          'DELIVERED',
          'ACCEPTED',
          'DELIVERED',
          'PROVIDER',
          deliveredAt,
        ),
        note: NOTE,
      },
      event(
        '24',
        COMPLETED_ID,
        'CONFIRMED',
        'DELIVERED',
        'COMPLETED',
        'RECEIVER',
        completedAt,
      ),
    ]);
    await manager.insert(WalletTransaction, movements);
    // Match BookingTransitions.complete for the two derived counters. Wallet balances are untouched.
    await manager.increment(
      Service,
      { id: completedService.id },
      'completedCount',
      1,
    );
    await manager.increment(
      User,
      { id: provider.id },
      'completedBookingsCount',
      1,
    );
    return 2;
  });
}
