import { renderNotification } from './notification-templates.js';
import { NOTIFICATION_TYPES } from './notification-types.js';

describe('notification rendering', () => {
  it.each(NOTIFICATION_TYPES)(
    'renders %s in both languages with empty data',
    (type) => {
      const ar = renderNotification(type, {}, 'ar');
      const en = renderNotification(type, {}, 'en');
      expect(ar.title).toMatch(/[\u0600-\u06ff]/);
      expect(ar.body).toMatch(/[\u0600-\u06ff]/);
      expect(en.title).toMatch(/[A-Za-z]/);
      expect(en.body).toMatch(/[A-Za-z]/);
      expect(ar.target).toEqual(en.target);
      expect(ar.target.id).toBeNull();
    },
  );

  it('renders the saved snapshot and returns a stable link', () => {
    const result = renderNotification(
      'BOOKING_ACCEPTED',
      {
        bookingId: 'booking-id',
        serviceTitle: 'Piano',
        otherPartyName: 'Omar',
      },
      'en',
    );
    expect(result.body).toContain('Omar');
    expect(result.body).toContain('Piano');
    expect(result.target).toEqual({ kind: 'BOOKING', id: 'booking-id' });
  });
});
