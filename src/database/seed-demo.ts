import './load-env.js'; // first: .env must be loaded before the checks below
import { PasswordHasher } from '@nestjs/authentication';
import { NestFactory } from '@nestjs/core';
import { DataSource } from 'typeorm';
import { DemoSeedModule } from './demo/demo-seed.module.js';
import { BookingsService } from '../bookings/bookings.service.js';
import { Category } from '../categories/category.entity.js';
import { DisputesService } from '../disputes/disputes.service.js';
import { MailTransport } from '../mail/mail.transport.js';
import { PricingService } from '../pricing/pricing.service.js';
import { ReviewsService } from '../reviews/reviews.service.js';
import { Service } from '../services/service.entity.js';
import type { CreateServiceInput } from '../services/services.schemas.js';
import { ServicesService } from '../services/services.service.js';
import { User } from '../users/user.entity.js';
import { WalletService } from '../wallet/wallet.service.js';
import { WelcomeService } from '../wallet/welcome.service.js';
import {
  DEMO_ADMIN,
  DEMO_MEMBERS,
  DEMO_PASSWORD,
  DEMO_SERVICES,
  NOTES,
  TEXT,
  type DemoService,
} from './seed-demo.data.js';

/**
 * Demo data for development: `SEED_DEMO_CONFIRM=yes npm run seed:demo`.
 * No email is sent while it runs (no mail server is needed).
 *
 * Everything goes through the app's own services (wallet, pricing, bookings,
 * reviews, disputes), so balances, ledgers and rules are the real ones. Safe to
 * run twice: it stops when the demo members already exist.
 */

const TOP_UP_POINTS = 500;
const DAY_MS = 24 * 60 * 60 * 1000;

function assertSafeTarget(): string {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('seed:demo never runs with NODE_ENV=production');
  }
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set');
  const name = new URL(url).pathname.slice(1);
  if (name.endsWith('_test')) {
    throw new Error(
      `"${name}" is the e2e test database (the tests empty it): use your development database`,
    );
  }
  if (process.env.SEED_DEMO_CONFIRM !== 'yes') {
    throw new Error(
      `This adds demo data to the database "${name}". Run again with SEED_DEMO_CONFIRM=yes to confirm.`,
    );
  }
  return name;
}

const databaseName = assertSafeTarget();
const app = await NestFactory.createApplicationContext(DemoSeedModule, {
  logger: ['error', 'warn'],
});

let failures = 0;
/** One scenario must not stop the others: a failure is reported and the seed goes on. */
async function scenario(name: string, run: () => Promise<void>): Promise<void> {
  try {
    await run();
    console.log(`  ok   ${name}`);
  } catch (error) {
    failures += 1;
    console.warn(`  FAIL ${name}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

try {
  const dataSource = app.get(DataSource, { strict: false });
  const bookings = app.get(BookingsService, { strict: false });
  const disputes = app.get(DisputesService, { strict: false });
  const pricing = app.get(PricingService, { strict: false });
  const reviews = app.get(ReviewsService, { strict: false });
  const servicesService = app.get(ServicesService, { strict: false });
  const wallet = app.get(WalletService, { strict: false });
  const welcome = app.get(WelcomeService, { strict: false });

  // The app mails members when services and bookings change: switch that off here.
  app.get(MailTransport, { strict: false }).send = async () => { };

  const userRepo = dataSource.getRepository(User);
  const passwordHash = await new PasswordHasher().hash(DEMO_PASSWORD);
  if (await userRepo.existsBy({ email: DEMO_MEMBERS[0].email })) {
    console.log(`Demo data is already in "${databaseName}": nothing to do.`);
  } else {
    console.log(`Seeding demo data into "${databaseName}"...`);

    // Admin.
    const adminInsert = await userRepo.insert({
      fullName: DEMO_ADMIN.fullName,
      email: DEMO_ADMIN.email,
      passwordHash,
      role: 'ADMIN',
      language: 'ar',
      emailVerifiedAt: new Date(),
    });
    const adminId = (adminInsert.identifiers[0] as { id: string }).id;

    // Members: verified, with the welcome gift and a test top-up, both through the wallet.
    const memberId = new Map<string, string>();
    for (const member of DEMO_MEMBERS) {
      if (member.verified === false) continue; // added below, with no gift and no top-up
      const inserted = await userRepo.insert({
        fullName: member.fullName,
        email: member.email,
        phone: member.phone,
        passwordHash,
        city: member.city,
        bio: member.bio,
        language: 'ar',
        emailVerifiedAt: new Date(),
      });
      const id = (inserted.identifiers[0] as { id: string }).id;
      memberId.set(member.key, id);
      await dataSource.transaction(async (manager) => {
        await welcome.grantIfEligible(manager, id);
        await wallet.apply(manager, {
          userId: id,
          type: 'ADMIN_ADJUSTMENT',
          availableChange: TOP_UP_POINTS,
          createdBy: adminId,
          note: TEXT.topUpNote,
        });
      });
    }
    const member = (key: string): string => {
      const id = memberId.get(key);
      if (!id) throw new Error(`Unknown demo member "${key}"`);
      return id;
    };
    console.log(`  ok   ${memberId.size} verified members and 1 admin`);

    // Members whose email is not verified: no welcome gift, no top-up. Each is added once,
    // so this also tops up a database that was seeded before they existed.
    for (const m of DEMO_MEMBERS.filter((x) => x.verified === false)) {
      if (await userRepo.existsBy({ email: m.email })) continue;
      await userRepo.insert({
        fullName: m.fullName,
        email: m.email,
        phone: m.phone,
        passwordHash,
        city: m.city,
        bio: m.bio,
        language: 'ar',
        emailVerifiedAt: null,
      });
      console.log(`  ok   ${m.email}  (${m.fullName}, ${m.city}): email not verified`);
    }

    // Services: priced with the app's own quote, so every price is allowed.
    const categories = new Map(
      (await dataSource.getRepository(Category).find()).map((c) => [c.slug, c]),
    );
    const serviceId = new Map<string, string>();
    const createService = async (demo: DemoService): Promise<void> => {
      const category = categories.get(demo.category);
      if (!category) throw new Error(`Category "${demo.category}" not found (did migrations run?)`);
      const quote = await pricing.quote(
        demo.type === 'SESSION'
          ? { categoryId: category.id, type: 'SESSION', durationMinutes: demo.durationMinutes, level: demo.level }
          : { categoryId: category.id, type: 'DELIVERABLE', complexity: demo.complexity },
      );
      const base = {
        categoryId: category.id,
        title: demo.title,
        description: demo.description,
        pricePoints: quote.suggested,
      };
      const input: CreateServiceInput =
        demo.type === 'SESSION'
          ? { ...base, type: 'SESSION', durationMinutes: demo.durationMinutes, level: demo.level, mode: demo.mode }
          : { ...base, type: 'DELIVERABLE', deliveryDays: demo.deliveryDays, complexity: demo.complexity };
      const created = await servicesService.create(member(demo.provider), input);
      serviceId.set(demo.key, created.id);
      if (demo.paused) {
        await dataSource.getRepository(Service).update({ id: created.id }, { status: 'PAUSED' });
      }
    };
    for (const demo of DEMO_SERVICES) {
      await scenario(`service: ${demo.title}`, () => createService(demo));
    }
    const service = (key: string): string => {
      const id = serviceId.get(key);
      if (!id) throw new Error(`Service "${key}" was not created`);
      return id;
    };

    // Bookings: one in each state, moved only by the people who may move them.
    const book = async (receiver: string, serviceKey: string, note: string, provider: string) => ({
      id: (await bookings.create(member(receiver), { serviceId: service(serviceKey), note })).id,
      receiver: member(receiver),
      provider: member(provider),
    });
    const deliver = (b: { id: string; provider: string }) =>
      bookings.deliver(b.provider, b.id, { note: TEXT.deliveryNote, links: [TEXT.deliveryLink] });

    await scenario('booking PENDING', async () => {
      await book('sara', 'codeReview', NOTES.pending, 'ahmad');
    });
    await scenario('booking ACCEPTED (scheduled)', async () => {
      const b = await book('ahmad', 'english', NOTES.accepted, 'sara');
      await bookings.accept(b.provider, b.id);
      await bookings.schedule(b.provider, b.id, { scheduledAt: new Date(Date.now() + 3 * DAY_MS) });
    });
    await scenario('booking DECLINED', async () => {
      const b = await book('youssef', 'logo', NOTES.declined, 'layla');
      await bookings.decline(b.provider, b.id, { reason: TEXT.declineReason });
    });
    await scenario('booking CANCELLED', async () => {
      const b = await book('noureddine', 'marketingPlan', NOTES.cancelled, 'mariam');
      await bookings.cancel(b.receiver, b.id, { reason: TEXT.cancelReason });
    });
    await scenario('booking DELIVERED', async () => {
      const b = await book('mariam', 'automation', NOTES.delivered, 'khaled');
      await bookings.accept(b.provider, b.id);
      await deliver(b);
    });
    await scenario('booking COMPLETED + review (voice-over)', async () => {
      const b = await book('khaled', 'voiceover', NOTES.completedA, 'hana');
      await bookings.accept(b.provider, b.id);
      await deliver(b);
      await bookings.confirm(b.receiver, b.id);
      await reviews.create(b.receiver, b.id, TEXT.reviews.voiceover);
    });
    await scenario('booking COMPLETED + review (landing page)', async () => {
      const b = await book('layla', 'landing', NOTES.completedB, 'ahmad');
      await bookings.accept(b.provider, b.id);
      await deliver(b);
      await bookings.confirm(b.receiver, b.id);
      await reviews.create(b.receiver, b.id, TEXT.reviews.landing);
    });
    await scenario('booking COMPLETED + review (logo)', async () => {
      const b = await book('hana', 'logo', NOTES.completedC, 'layla');
      await bookings.accept(b.provider, b.id);
      await deliver(b);
      await bookings.confirm(b.receiver, b.id);
      await reviews.create(b.receiver, b.id, TEXT.reviews.logo);
    });
    await scenario('booking DISPUTED', async () => {
      const b = await book('youssef', 'landing', NOTES.disputed, 'ahmad');
      await bookings.accept(b.provider, b.id);
      await deliver(b);
      await disputes.open(b.receiver, b.id, TEXT.dispute, []);
    });

    console.log('');
    console.log(`Sign in with any of these (password ${DEMO_PASSWORD}):`);
    console.log(`  admin   ${DEMO_ADMIN.email}`);
    for (const m of DEMO_MEMBERS) {
      const note = m.verified === false ? ' - email NOT verified' : '';
      console.log(`  member  ${m.email}  (${m.fullName}, ${m.city})${note}`);
    }
    if (failures > 0) {
      console.warn(`\n${failures} step(s) failed (see FAIL lines above); the rest was seeded.`);
      process.exitCode = 1;
    }
  }

  // Notifications are fire-and-forget: let them finish before the database closes.
  await new Promise((resolve) => setTimeout(resolve, 1500));
} finally {
  await app.close();
}
