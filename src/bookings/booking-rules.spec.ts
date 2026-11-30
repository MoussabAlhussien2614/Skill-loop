import {
  allowedActions,
  canCancel,
  canDeliver,
  type RuleBooking,
  type RuleSettings,
} from './booking-rules.js';

const NOW = new Date('2026-12-01T12:00:00Z');
const HOUR = 60 * 60 * 1000;
const at = (hoursFromNow: number) =>
  new Date(NOW.getTime() + hoursFromNow * HOUR);
const SETTINGS: RuleSettings = {
  receiverFreeCancelHours: 24,
  maxChangeRequests: 2,
};

const session = (overrides: Partial<RuleBooking> = {}): RuleBooking => ({
  status: 'PENDING',
  serviceType: 'SESSION',
  scheduledAt: null,
  dueAt: null,
  acceptedAt: null,
  deliveredAt: null,
  changeRequestsCount: 0,
  ...overrides,
});
const deliverable = (overrides: Partial<RuleBooking> = {}): RuleBooking =>
  session({ serviceType: 'DELIVERABLE', ...overrides });

const actions = (booking: RuleBooking, role: 'RECEIVER' | 'PROVIDER') =>
  allowedActions(booking, role, NOW, SETTINGS);

describe('allowedActions (SRS 9.6, BOOKING-FLOW §6)', () => {
  it('PENDING: receiver can cancel, provider can accept or decline', () => {
    expect(actions(session(), 'RECEIVER')).toEqual(['CANCEL']);
    expect(actions(session(), 'PROVIDER')).toEqual(['ACCEPT', 'DECLINE']);
  });

  describe('ACCEPTED session', () => {
    const accepted = (scheduledAt: Date | null) =>
      session({ status: 'ACCEPTED', acceptedAt: at(-1), scheduledAt });

    it('no agreed date: receiver can cancel; provider can schedule, deliver, cancel', () => {
      expect(actions(accepted(null), 'RECEIVER')).toEqual(['CANCEL']);
      expect(actions(accepted(null), 'PROVIDER')).toEqual([
        'CANCEL',
        'SET_SCHEDULE',
        'DELIVER',
      ]);
    });

    it('agreed date in the future: receiver can still cancel, provider cannot deliver yet', () => {
      expect(actions(accepted(at(5)), 'RECEIVER')).toEqual(['CANCEL']);
      expect(actions(accepted(at(5)), 'PROVIDER')).toEqual([
        'CANCEL',
        'SET_SCHEDULE',
      ]);
    });

    it('agreed date passed: receiver can no longer cancel (dispute comes later), provider can deliver', () => {
      expect(actions(accepted(at(-1)), 'RECEIVER')).toEqual([]);
      expect(actions(accepted(at(-1)), 'PROVIDER')).toEqual([
        'CANCEL',
        'SET_SCHEDULE',
        'DELIVER',
      ]);
    });
  });

  describe('ACCEPTED deliverable (9.4)', () => {
    it('within 24h of acceptance: receiver can cancel', () => {
      const booking = deliverable({
        status: 'ACCEPTED',
        acceptedAt: at(-23),
        dueAt: at(48),
      });
      expect(actions(booking, 'RECEIVER')).toEqual(['CANCEL']);
      expect(actions(booking, 'PROVIDER')).toEqual(['CANCEL', 'DELIVER']);
    });

    it('after 24h and before the due date: receiver cannot cancel', () => {
      const booking = deliverable({
        status: 'ACCEPTED',
        acceptedAt: at(-25),
        dueAt: at(48),
      });
      expect(actions(booking, 'RECEIVER')).toEqual([]);
    });

    it('due date passed and never delivered: receiver can cancel', () => {
      const booking = deliverable({
        status: 'ACCEPTED',
        acceptedAt: at(-100),
        dueAt: at(-1),
      });
      expect(actions(booking, 'RECEIVER')).toEqual(['CANCEL']);
    });

    it('delivered once (back after a change request): receiver cannot cancel even when late', () => {
      const booking = deliverable({
        status: 'ACCEPTED',
        acceptedAt: at(-100),
        dueAt: at(-1),
        deliveredAt: at(-80),
        changeRequestsCount: 1,
      });
      expect(actions(booking, 'RECEIVER')).toEqual([]);
    });
  });

  describe('DELIVERED', () => {
    it('receiver of a deliverable can confirm or request changes while some are left', () => {
      const booking = deliverable({ status: 'DELIVERED', deliveredAt: at(-1) });
      expect(actions(booking, 'RECEIVER')).toEqual([
        'CONFIRM',
        'REQUEST_CHANGES',
      ]);
      expect(
        actions({ ...booking, changeRequestsCount: 2 }, 'RECEIVER'),
      ).toEqual(['CONFIRM']);
    });

    it('receiver of a session can only confirm; the provider waits', () => {
      const booking = session({ status: 'DELIVERED', deliveredAt: at(-1) });
      expect(actions(booking, 'RECEIVER')).toEqual(['CONFIRM']);
      expect(actions(booking, 'PROVIDER')).toEqual([]);
    });
  });

  it('final and disputed statuses have no actions in this phase (no DISPUTE / REVIEW yet)', () => {
    for (const status of [
      'DECLINED',
      'CANCELLED',
      'COMPLETED',
      'DISPUTED',
      'RESOLVED',
    ] as const) {
      expect(actions(session({ status }), 'RECEIVER')).toEqual([]);
      expect(actions(session({ status }), 'PROVIDER')).toEqual([]);
    }
  });
});

describe('time edges', () => {
  it('cancel: the free window ends exactly at 24h, the agreed date counts as passed when equal to now', () => {
    const justInside = deliverable({
      status: 'ACCEPTED',
      acceptedAt: new Date(NOW.getTime() - 24 * HOUR + 1),
    });
    const exactly = deliverable({ status: 'ACCEPTED', acceptedAt: at(-24) });
    expect(canCancel(justInside, 'RECEIVER', NOW, SETTINGS)).toBe(true);
    expect(canCancel(exactly, 'RECEIVER', NOW, SETTINGS)).toBe(false);

    const scheduledNow = session({ status: 'ACCEPTED', scheduledAt: NOW });
    expect(canCancel(scheduledNow, 'RECEIVER', NOW, SETTINGS)).toBe(false);
    expect(canDeliver(scheduledNow, 'PROVIDER', NOW)).toBe(true);
  });

  it('reads the free window from the setting', () => {
    const booking = deliverable({ status: 'ACCEPTED', acceptedAt: at(-30) });
    expect(
      canCancel(booking, 'RECEIVER', NOW, { receiverFreeCancelHours: 48 }),
    ).toBe(true);
  });
});
