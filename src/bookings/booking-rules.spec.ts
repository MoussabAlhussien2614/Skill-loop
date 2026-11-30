import {
  allowedActions,
  canCancel,
  canDeliver,
  canReview,
  reviewWindowOpen,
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
  autoCompleteAt: null,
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

    it('agreed date passed: receiver can no longer cancel but can dispute, provider can deliver', () => {
      expect(actions(accepted(at(-1)), 'RECEIVER')).toEqual(['DISPUTE']);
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

    it('due date passed and never delivered: receiver can cancel or dispute', () => {
      const booking = deliverable({
        status: 'ACCEPTED',
        acceptedAt: at(-100),
        dueAt: at(-1),
      });
      expect(actions(booking, 'RECEIVER')).toEqual(['CANCEL', 'DISPUTE']);
    });

    it('delivered once (back after a change request): receiver cannot cancel when late, only dispute', () => {
      const booking = deliverable({
        status: 'ACCEPTED',
        acceptedAt: at(-100),
        dueAt: at(-1),
        deliveredAt: at(-80),
        changeRequestsCount: 1,
      });
      expect(actions(booking, 'RECEIVER')).toEqual(['DISPUTE']);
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

describe('dispute actions (9.3 #12, #13; DISP-01, DISP-04)', () => {
  it('DELIVERED: the receiver can dispute until the auto-complete time, never after', () => {
    const delivered = (autoCompleteAt: Date) =>
      deliverable({ status: 'DELIVERED', deliveredAt: at(-1), autoCompleteAt });
    expect(actions(delivered(at(70)), 'RECEIVER')).toEqual([
      'CONFIRM',
      'REQUEST_CHANGES',
      'DISPUTE',
    ]);
    expect(actions(delivered(at(-1)), 'RECEIVER')).toEqual([
      'CONFIRM',
      'REQUEST_CHANGES',
    ]);
    expect(actions(delivered(at(70)), 'PROVIDER')).toEqual([]);
  });

  it('ACCEPTED session: dispute once the agreed date has passed (none without a date)', () => {
    expect(
      actions(session({ status: 'ACCEPTED', scheduledAt: at(-1) }), 'RECEIVER'),
    ).toEqual(['DISPUTE']);
    expect(
      actions(session({ status: 'ACCEPTED', scheduledAt: at(1) }), 'RECEIVER'),
    ).toEqual(['CANCEL']);
    expect(
      actions(session({ status: 'ACCEPTED', scheduledAt: null }), 'RECEIVER'),
    ).toEqual(['CANCEL']);
  });

  it('ACCEPTED deliverable: dispute once the due date has passed', () => {
    const late = deliverable({
      status: 'ACCEPTED',
      acceptedAt: at(-100),
      dueAt: at(-1),
    });
    expect(actions(late, 'RECEIVER')).toEqual(['CANCEL', 'DISPUTE']);
    const onTime = deliverable({
      status: 'ACCEPTED',
      acceptedAt: at(-30),
      dueAt: at(10),
    });
    expect(actions(onTime, 'RECEIVER')).toEqual([]);
  });

  it('DISPUTED: the provider can respond once; the receiver waits', () => {
    const disputed = session({ status: 'DISPUTED' });
    const open = { responded: false };
    expect(allowedActions(disputed, 'PROVIDER', NOW, SETTINGS, open)).toEqual([
      'RESPOND_TO_DISPUTE',
    ]);
    expect(
      allowedActions(disputed, 'PROVIDER', NOW, SETTINGS, { responded: true }),
    ).toEqual([]);
    expect(allowedActions(disputed, 'RECEIVER', NOW, SETTINGS, open)).toEqual(
      [],
    );
    expect(
      allowedActions(
        session({ status: 'RESOLVED' }),
        'PROVIDER',
        NOW,
        SETTINGS,
        open,
      ),
    ).toEqual([]);
  });
});

describe('REVIEW (REV-01..03)', () => {
  const DAY = 24 * HOUR;
  const review = (endedAt: Date | null, submitted = false) => ({
    submitted,
    endedAt,
    windowDays: 14,
  });
  const reviewActions = (
    booking: RuleBooking,
    role: 'RECEIVER' | 'PROVIDER',
    facts: ReturnType<typeof review> | null,
  ) => allowedActions(booking, role, NOW, SETTINGS, null, facts);

  it('COMPLETED or RESOLVED: either side, until they review', () => {
    for (const status of ['COMPLETED', 'RESOLVED'] as const) {
      const done = session({ status });
      expect(reviewActions(done, 'RECEIVER', review(at(-1)))).toEqual([
        'REVIEW',
      ]);
      expect(reviewActions(done, 'PROVIDER', review(at(-1)))).toEqual([
        'REVIEW',
      ]);
      expect(reviewActions(done, 'RECEIVER', review(at(-1), true))).toEqual([]);
    }
  });

  it('the window includes its last instant and closes right after', () => {
    const done = session({ status: 'COMPLETED' });
    const lastInstant = new Date(NOW.getTime() - 14 * DAY);
    expect(reviewActions(done, 'RECEIVER', review(lastInstant))).toEqual([
      'REVIEW',
    ]);
    expect(
      reviewActions(
        done,
        'RECEIVER',
        review(new Date(lastInstant.getTime() - 1)),
      ),
    ).toEqual([]);
    expect(reviewWindowOpen(new Date(lastInstant.getTime() - 1), 14, NOW)).toBe(
      false,
    );
  });

  it('never before the booking is finished, without an end time, or without review facts', () => {
    for (const status of ['DELIVERED', 'DISPUTED', 'CANCELLED'] as const) {
      expect(canReview(session({ status }), review(at(-1)), NOW)).toBe(false);
    }
    expect(canReview(session({ status: 'COMPLETED' }), review(null), NOW)).toBe(
      false,
    );
    expect(canReview(session({ status: 'COMPLETED' }), null, NOW)).toBe(false);
  });
});
