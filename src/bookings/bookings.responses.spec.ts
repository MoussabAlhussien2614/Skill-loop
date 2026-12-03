import type { BookingEvent } from './booking-event.entity.js';
import {
  toAdminBookingDetails,
  toAdminBookingListItem,
  type BookingWithSides,
} from './bookings.responses.js';

const person = (id: string, fullName: string, phone: string | null) => ({
  id,
  fullName,
  email: `${fullName.toLowerCase()}@example.com`,
  phone,
  photoUrl: null,
  ratingAvg: 4.5,
  ratingCount: 2,
  verifiedBadgeAt: null,
});

const at = new Date('2026-12-01T10:00:00Z');
const booking = {
  id: 'b1',
  status: 'CANCELLED',
  serviceId: 's1',
  serviceTitle: 'IELTS speaking practice',
  serviceType: 'SESSION',
  categoryId: 'c1',
  durationMinutes: 60,
  deliveryDays: null,
  pricePoints: 100,
  note: 'A note from the receiver.',
  scheduledAt: null,
  dueAt: null,
  deliveryNote: null,
  deliveryLinks: [],
  changeRequestsCount: 0,
  lastChangeRequestNote: null,
  declineReason: null,
  cancelledBy: 'SYSTEM',
  cancelReason: 'The member was suspended',
  expiresAt: at,
  autoCompleteAt: null,
  acceptedAt: null,
  deliveredAt: null,
  completedAt: null,
  cancelledAt: at,
  createdAt: at,
  updatedAt: at,
  receiverId: 'u1',
  providerId: 'u2',
  receiver: person('u1', 'Samer', '+962790000001'),
  provider: person('u2', 'Reem', null),
} as unknown as BookingWithSides;

describe('admin booking mappers (ADM-09)', () => {
  it('list item: both sides as UserSummary, no contacts', () => {
    const item = toAdminBookingListItem(booking);
    expect(Object.keys(item).sort()).toEqual(
      [
        'createdAt',
        'id',
        'pricePoints',
        'provider',
        'receiver',
        'serviceTitle',
        'serviceType',
        'status',
        'updatedAt',
      ].sort(),
    );
    expect(item.receiver).toEqual({
      id: 'u1',
      fullName: 'Samer',
      photoUrl: null,
      ratingAvg: 4.5,
      ratingCount: 2,
      hasVerifiedBadge: false,
    });
  });

  it('details: the booking fields, both sides with email and phone, dispute, history; no allowedActions', () => {
    const event = {
      id: 'e1',
      action: 'CANCELLED',
      fromStatus: 'PENDING',
      toStatus: 'CANCELLED',
      actorRole: 'ADMIN',
      actor: person('a1', 'Boss', null),
      note: 'The member was suspended',
      createdAt: at,
    } as unknown as BookingEvent;
    const details = toAdminBookingDetails(booking, [event], 'd1');

    expect(details).toMatchObject({
      id: 'b1',
      status: 'CANCELLED',
      cancelledBy: 'SYSTEM',
      cancelReason: 'The member was suspended',
      disputeId: 'd1',
      receiver: {
        id: 'u1',
        email: 'samer@example.com',
        phone: '+962790000001',
      },
      provider: { id: 'u2', email: 'reem@example.com', phone: null },
      events: [
        { action: 'CANCELLED', actorRole: 'ADMIN', actor: { id: 'a1' } },
      ],
    });
    expect(details).not.toHaveProperty('allowedActions');
    expect(details).not.toHaveProperty('otherParty');
    expect(details).not.toHaveProperty('receiverId');
  });
});
