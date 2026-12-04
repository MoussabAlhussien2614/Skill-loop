import { describe, expect, it } from 'vitest';
import { createBookingSchema } from '../bookings/bookings.schemas.js';
import { openDisputeSchema } from '../disputes/disputes.schemas.js';
import { createReviewSchema } from '../reviews/reviews.schemas.js';
import { createServiceSchema } from '../services/services.schemas.js';
import {
  DEMO_ADMIN,
  DEMO_MEMBERS,
  DEMO_PASSWORD,
  DEMO_SERVICES,
  NOTES,
  TEXT,
} from './seed-demo.data.js';

const ARABIC = /[\u0600-\u06FF]/;
const SOME_ID = '5e0c7a10-0000-4000-8000-000000000001';

describe('demo seed data', () => {
  it('uses a password the app accepts', () => {
    expect(DEMO_PASSWORD.length).toBeGreaterThanOrEqual(8);
    expect(DEMO_PASSWORD.length).toBeLessThanOrEqual(64);
    expect(DEMO_PASSWORD).toMatch(/[A-Za-z]/);
    expect(DEMO_PASSWORD).toMatch(/\d/);
  });

  it('has unique, lowercase emails and unique E.164 phones', () => {
    const emails = [DEMO_ADMIN.email, ...DEMO_MEMBERS.map((m) => m.email)];
    expect(new Set(emails).size).toBe(emails.length);
    for (const email of emails) expect(email).toBe(email.toLowerCase());
    const phones = DEMO_MEMBERS.map((m) => m.phone);
    expect(new Set(phones).size).toBe(phones.length);
    for (const phone of phones) expect(phone).toMatch(/^\+[1-9]\d{7,14}$/);
    const keys = DEMO_MEMBERS.map((m) => m.key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('includes a member whose email is not verified, with a phone', () => {
    const unverified = DEMO_MEMBERS.filter((m) => m.verified === false);
    expect(unverified.length).toBeGreaterThan(0);
    for (const m of unverified) expect(m.phone).toMatch(/^\+[1-9]\d{7,14}$/);
    // The first member is the "already seeded?" marker, so it must be a verified one.
    expect(DEMO_MEMBERS[0].verified).not.toBe(false);
  });

  it('writes the members in Arabic within the column limits', () => {
    for (const m of DEMO_MEMBERS) {
      expect(m.fullName).toMatch(ARABIC);
      expect(m.fullName.length).toBeLessThanOrEqual(100);
      expect(m.city).toMatch(ARABIC);
      expect(m.city.length).toBeLessThanOrEqual(60);
      expect(m.bio).toMatch(ARABIC);
      expect(m.bio.length).toBeLessThanOrEqual(500);
    }
  });

  it('has services that pass the real create-service schema, in Arabic', () => {
    const memberKeys = new Set(DEMO_MEMBERS.map((m) => m.key));
    const keys = DEMO_SERVICES.map((s) => s.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const s of DEMO_SERVICES) {
      expect(memberKeys.has(s.provider)).toBe(true);
      expect(s.title).toMatch(ARABIC);
      expect(s.description).toMatch(ARABIC);
      const base = {
        categoryId: SOME_ID,
        title: s.title,
        description: s.description,
        pricePoints: 50,
      };
      const input =
        s.type === 'SESSION'
          ? { ...base, type: s.type, durationMinutes: s.durationMinutes, level: s.level, mode: s.mode }
          : { ...base, type: s.type, deliveryDays: s.deliveryDays, complexity: s.complexity };
      const parsed = createServiceSchema.safeParse(input);
      expect(parsed.success, `${s.key}: ${JSON.stringify(parsed.error?.issues)}`).toBe(true);
    }
  });

  it('has booking notes, reviews and a dispute that pass the real schemas', () => {
    for (const note of Object.values(NOTES)) {
      expect(note).toMatch(ARABIC);
      expect(createBookingSchema.safeParse({ serviceId: SOME_ID, note }).success).toBe(true);
    }
    for (const review of Object.values(TEXT.reviews)) {
      expect(review.comment).toMatch(ARABIC);
      expect(createReviewSchema.safeParse(review).success).toBe(true);
    }
    expect(openDisputeSchema.safeParse(TEXT.dispute).success).toBe(true);
    expect(TEXT.dispute.description).toMatch(ARABIC);
    expect(TEXT.deliveryLink.startsWith('https://')).toBe(true);
  });
});