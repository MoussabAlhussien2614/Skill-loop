/**
 * Demo data for the demo server: members, services and bookings in every
 * state, so the whole system can be shown and tried (see README, "Demo data").
 *
 * Everything goes through the app's own services, as if the members and the
 * admin had clicked: balances, holds, the wallet ledger, ratings, gifts and
 * the admin log stay consistent. Raw SQL is used only to move dates for the
 * states that need time to pass; the jobs are then called here, in order.
 *
 * Never run it where real users are: the demo accounts share a public password.
 */
import type { IncomingHttpHeaders } from 'node:http';
import { PasswordHasher } from '@nestjs/authentication';
import type { INestApplicationContext } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { AdminSuggestionsService } from '../../admin-suggestions/admin-suggestions.service.js';
import { AdminUsersService } from '../../admin-users/admin-users.service.js';
import { BookingsJobsService } from '../../bookings/bookings-jobs.service.js';
import { BookingsService } from '../../bookings/bookings.service.js';
import {
  cancelBookingSchema,
  createBookingSchema,
  declineBookingSchema,
  deliverBookingSchema,
  requestChangesSchema,
  scheduleBookingSchema,
} from '../../bookings/bookings.schemas.js';
import {
  approveSuggestionSchema,
  mergeSuggestionSchema,
} from '../../categories/categories.schemas.js';
import { Category } from '../../categories/category.entity.js';
import { CategorySuggestion } from '../../categories/category-suggestion.entity.js';
import { normalizeName } from '../../categories/category-suggestions.service.js';
import { DEMO_EMAIL_DOMAIN } from '../../common/demo-email-domain.js';
import type { Env } from '../../config/env.validation.js';
import { AdminDisputesService } from '../../disputes/admin-disputes.service.js';
import type { DisputeReason } from '../../disputes/disputes.constants.js';
import {
  disputeResponseSchema,
  openDisputeSchema,
  resolveDisputeSchema,
} from '../../disputes/disputes.schemas.js';
import { DisputesService } from '../../disputes/disputes.service.js';
import {
  FAKE_SIGNATURE_HEADER,
  FakePaymentGateway,
} from '../../payments/gateway/fake-payment-gateway.js';
import { Payment } from '../../payments/payment.entity.js';
import { PointPackage } from '../../payments/point-package.entity.js';
import { createPaymentSchema } from '../../payments/payments.schemas.js';
import { PaymentsService } from '../../payments/payments.service.js';
import { PricingService } from '../../pricing/pricing.service.js';
import { LinksService } from '../../profile/links.service.js';
import { ProfileCategoriesService } from '../../profile/profile-categories.service.js';
import {
  addProfileCategorySchema,
  createLinkSchema,
} from '../../profile/profile.schemas.js';
import { AdminReviewsService } from '../../reviews/admin-reviews.service.js';
import { createReviewSchema } from '../../reviews/reviews.schemas.js';
import { ReviewsService } from '../../reviews/reviews.service.js';
import { AdminServicesService } from '../../services/admin-services.service.js';
import { createServiceSchema } from '../../services/services.schemas.js';
import { Service } from '../../services/service.entity.js';
import { ServicesService } from '../../services/services.service.js';
import { User } from '../../users/user.entity.js';
import { createVerificationSchema } from '../../verification/verification.schemas.js';
import { VerificationService } from '../../verification/verification.service.js';
import { WelcomeService } from '../../wallet/welcome.service.js';
import {
  ACCOUNT_NOTES,
  DEMO_PASSWORD,
  MEMBERS,
  SERVICES,
  SUGGESTION_DECISIONS,
  type DemoCategory,
  type MemberKey,
  type ServiceKey,
} from './demo-content.js';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/**
 * The states that wait for someone (a PENDING request, a delivery to confirm,
 * a PENDING payment) are kept open this long, so the demo can be tried for
 * two weeks before the jobs move them on.
 */
const KEEP_OPEN_DAYS = 14;

export interface DemoAccount {
  email: string;
  fullName: string;
  notes: string;
}

export type SeedDemoResult =
  | { status: 'skipped'; existingAccounts: number }
  | {
      status: 'created';
      password: string;
      accounts: DemoAccount[];
      /** false when PAYMENT_MODE is not simulated: no payments were created. */
      payments: boolean;
    };

const demoEmail = (local: string) => `${local}@${DEMO_EMAIL_DOMAIN}`;

/** Counts the demo accounts (email ends with the demo domain). */
export function countDemoAccounts(dataSource: DataSource): Promise<number> {
  return dataSource
    .getRepository(User)
    .createQueryBuilder('u')
    .where('u.email LIKE :pattern', { pattern: `%@${DEMO_EMAIL_DOMAIN}` })
    .getCount();
}

export async function seedDemo(
  app: INestApplicationContext,
  log: (line: string) => void = () => {},
): Promise<SeedDemoResult> {
  const dataSource = app.get(DataSource);

  const existingAccounts = await countDemoAccounts(dataSource);
  if (existingAccounts > 0) return { status: 'skipped', existingAccounts };

  const admin = await dataSource.getRepository(User).findOne({
    where: { role: 'ADMIN', status: 'ACTIVE' },
    order: { createdAt: 'ASC' },
  });
  if (!admin) {
    throw new Error(
      'No admin account: run seed-admin first (the demo data includes admin decisions)',
    );
  }

  const seeder = new DemoSeeder(app, dataSource, admin.id, log);
  const payments = await seeder.run();
  return {
    status: 'created',
    password: DEMO_PASSWORD,
    payments,
    accounts: MEMBERS.map((m) => ({
      email: demoEmail(m.email),
      fullName: m.fullName,
      notes: ACCOUNT_NOTES[m.key],
    })),
  };
}

class DemoSeeder {
  private readonly members = new Map<MemberKey, string>();
  private readonly services = new Map<ServiceKey, string>();
  private readonly bookingIds: string[] = [];
  private readonly categoryIds = new Map<string, string>();
  private otherCategoryId = '';

  private readonly bookings: BookingsService;

  constructor(
    private readonly app: INestApplicationContext,
    private readonly dataSource: DataSource,
    private readonly adminId: string,
    private readonly log: (line: string) => void,
  ) {
    this.bookings = app.get(BookingsService);
  }

  /** Returns whether payments were seeded. */
  async run(): Promise<boolean> {
    await this.loadCategories();
    await this.createMembers();
    await this.fillProfiles();
    const payments = await this.createPayments();
    await this.createServices();
    await this.verificationRequests();
    await this.decideSuggestions();
    await this.createBookings();
    await this.suspendYousef();
    await this.letTimePass();
    await this.writeReviews();
    await this.keepWaitingStatesOpen();
    return payments;
  }

  // ------------------------------------------------------------ helpers

  private member(key: MemberKey): string {
    const id = this.members.get(key);
    if (!id) throw new Error(`Demo member ${key} was not created`);
    return id;
  }

  private service(key: ServiceKey): string {
    const id = this.services.get(key);
    if (!id) throw new Error(`Demo service ${key} was not created`);
    return id;
  }

  private category(slug: string): string {
    const id = this.categoryIds.get(slug);
    if (!id)
      throw new Error(`Category "${slug}" not found: run the migrations first`);
    return id;
  }

  private categoryInput(category: DemoCategory) {
    return 'slug' in category
      ? { categoryId: this.category(category.slug) }
      : { categoryId: this.otherCategoryId, customName: category.other };
  }

  /** Only date columns are ever moved, and only on the demo bookings. */
  private async moveBookingDate(
    bookingId: string,
    column: 'scheduled_at' | 'expires_at' | 'auto_complete_at',
    at: Date,
  ): Promise<void> {
    await this.dataSource.query(
      `UPDATE "bookings" SET "${column}" = $2 WHERE "id" = $1`,
      [bookingId, at],
    );
  }

  /** The admin tops up a member who could not afford a booking (ADMIN_ADJUSTMENT). */
  private async ensurePoints(memberKey: MemberKey, price: number) {
    const userId = this.member(memberKey);
    const user = await this.dataSource
      .getRepository(User)
      .findOneByOrFail({ id: userId });
    if (user.pointsAvailable >= price) return;
    const amount = Math.ceil((price - user.pointsAvailable) / 100) * 100 + 100;
    await this.app.get(AdminUsersService).adjustPoints(this.adminId, userId, {
      amount,
      reason: 'رصيد تجريبي لعرض المنصة (Demo top-up)',
    });
  }

  private async book(
    receiver: MemberKey,
    serviceKey: ServiceKey,
    note: string,
  ): Promise<string> {
    const serviceId = this.service(serviceKey);
    const { pricePoints } = await this.dataSource
      .getRepository(Service)
      .findOneByOrFail({ id: serviceId });
    await this.ensurePoints(receiver, pricePoints);
    const booking = await this.bookings.create(
      this.member(receiver),
      createBookingSchema.parse({ serviceId, note }),
    );
    this.bookingIds.push(booking.id);
    return booking.id;
  }

  private accept(provider: MemberKey, bookingId: string) {
    return this.bookings.accept(this.member(provider), bookingId);
  }

  /** Agrees a date in the future, as the provider would. */
  private schedule(provider: MemberKey, bookingId: string, inMs: number) {
    return this.bookings.schedule(
      this.member(provider),
      bookingId,
      scheduleBookingSchema.parse({
        scheduledAt: new Date(Date.now() + inMs).toISOString(),
      }),
    );
  }

  /** A session that took place: agreed for the future, then its date moved to the past. */
  private async sessionHeld(provider: MemberKey, bookingId: string) {
    await this.schedule(provider, bookingId, DAY_MS);
    await this.moveBookingDate(
      bookingId,
      'scheduled_at',
      new Date(Date.now() - 3 * HOUR_MS),
    );
  }

  private deliver(
    provider: MemberKey,
    bookingId: string,
    note?: string,
    links?: string[],
  ) {
    return this.bookings.deliver(
      this.member(provider),
      bookingId,
      deliverBookingSchema.parse({ note, links }),
    );
  }

  private confirm(receiver: MemberKey, bookingId: string) {
    return this.bookings.confirm(this.member(receiver), bookingId);
  }

  private openDispute(
    receiver: MemberKey,
    bookingId: string,
    reason: DisputeReason,
    description: string,
  ) {
    return this.app
      .get(DisputesService)
      .open(
        this.member(receiver),
        bookingId,
        openDisputeSchema.parse({ reason, description }),
        [],
      );
  }

  private respondToDispute(
    provider: MemberKey,
    disputeId: string,
    response: string,
  ) {
    return this.app
      .get(DisputesService)
      .respond(
        this.member(provider),
        disputeId,
        disputeResponseSchema.parse({ response }),
        [],
      );
  }

  private resolve(
    disputeId: string,
    decision: 'REFUND_RECEIVER' | 'PAY_PROVIDER' | 'SPLIT',
    receiverPercent: number,
    adminNote: string,
  ) {
    return this.app
      .get(AdminDisputesService)
      .resolve(
        this.adminId,
        disputeId,
        resolveDisputeSchema.parse({ decision, receiverPercent, adminNote }),
      );
  }

  // ------------------------------------------------------------- steps

  private async loadCategories() {
    const categories = await this.dataSource.getRepository(Category).find();
    for (const c of categories) {
      this.categoryIds.set(c.slug, c.id);
      if (c.isOther) this.otherCategoryId = c.id;
    }
    if (!this.otherCategoryId) {
      throw new Error(
        'The "Other" category is missing: run the migrations first',
      );
    }
  }

  /**
   * Inserted directly, like seed-admin: the register route would depend on
   * AUTO_VERIFY_EMAIL and the sign-up rate limit. The welcome points then go
   * through WelcomeService, exactly as after a real email confirmation.
   */
  private async createMembers() {
    this.log('Members...');
    const passwordHash = await new PasswordHasher().hash(DEMO_PASSWORD);
    const users = this.dataSource.getRepository(User);
    const welcome = this.app.get(WelcomeService);
    for (const m of MEMBERS) {
      const inserted = await users.insert({
        fullName: m.fullName,
        email: demoEmail(m.email),
        phone: m.phone,
        passwordHash,
        bio: m.bio,
        city: m.city,
        language: m.language,
        emailVerifiedAt: m.emailVerified ? new Date() : null,
      });
      const id = (inserted.identifiers[0] as { id: string }).id;
      this.members.set(m.key, id);
      if (m.emailVerified) {
        await this.dataSource.transaction((manager) =>
          welcome.grantIfEligible(manager, id),
        );
      }
    }
  }

  private async fillProfiles() {
    this.log('Profiles...');
    const links = this.app.get(LinksService);
    const categories = this.app.get(ProfileCategoriesService);
    for (const m of MEMBERS) {
      const userId = this.member(m.key);
      for (const link of m.links) {
        await links.add(userId, createLinkSchema.parse(link));
      }
      for (const category of m.categories) {
        await categories.add(
          userId,
          addProfileCategorySchema.parse(this.categoryInput(category)),
        );
      }
    }
  }

  /**
   * Karim buys points through the simulated gateway: PAID, FAILED, one left
   * PENDING and one EXPIRED (the expiry job runs in letTimePass).
   */
  private async createPayments(): Promise<boolean> {
    const config = this.app.get<ConfigService<Env, true>>(ConfigService);
    const secret = config.get('PAYMENT_WEBHOOK_SECRET', { infer: true });
    if (
      config.get('PAYMENT_MODE', { infer: true }) !== 'simulated' ||
      !secret
    ) {
      this.log('Payments skipped: PAYMENT_MODE is not simulated');
      return false;
    }
    this.log('Payments...');
    const payments = this.app.get(PaymentsService);
    const packages = await this.dataSource
      .getRepository(PointPackage)
      .find({ where: { isActive: true }, order: { sortOrder: 'ASC' } });
    if (packages.length === 0) throw new Error('No active point package');
    const pkg = (i: number) => packages[Math.min(i, packages.length - 1)];
    const karim = this.member('karim');

    const pay = async (
      packageId: string,
      status: 'paid' | 'failed' | null,
    ): Promise<string> => {
      const { payment } = await payments.create(
        karim,
        createPaymentSchema.parse({ packageId, acceptTerms: true }),
      );
      if (status === null) return payment.id;
      const row = await this.dataSource
        .getRepository(Payment)
        .findOneByOrFail({ id: payment.id });
      const raw = Buffer.from(
        JSON.stringify({
          reference: row.gatewayReference,
          paymentId: row.id,
          status,
          amountCents: row.priceCents,
          currency: row.currency,
          failureReason:
            status === 'failed' ? 'Card declined (simulated payment)' : null,
        }),
      );
      const headers: IncomingHttpHeaders = {
        [FAKE_SIGNATURE_HEADER]: FakePaymentGateway.sign(secret, raw),
      };
      await payments.handleWebhook(raw, headers);
      return payment.id;
    };

    await pay(pkg(0).id, 'paid');
    await pay(pkg(1).id, 'failed');
    this.pendingPaymentId = await pay(pkg(2).id, null);
    this.expiringPaymentId = await pay(pkg(0).id, null);
    return true;
  }

  private pendingPaymentId: string | null = null;
  private expiringPaymentId: string | null = null;

  private async createServices() {
    this.log('Services...');
    const services = this.app.get(ServicesService);
    const pricing = this.app.get(PricingService);
    for (const s of SERVICES) {
      const { categoryId, customName } = this.categoryInput(s.category);
      const fields =
        s.type === 'SESSION'
          ? {
              type: s.type,
              durationMinutes: s.durationMinutes,
              level: s.level,
              mode: s.mode,
            }
          : {
              type: s.type,
              deliveryDays: s.deliveryDays,
              complexity: s.complexity,
            };
      const quote = await pricing.quote(
        s.type === 'SESSION'
          ? {
              categoryId,
              type: 'SESSION',
              durationMinutes: s.durationMinutes,
              level: s.level,
            }
          : { categoryId, type: 'DELIVERABLE', complexity: s.complexity },
      );
      const created = await services.create(
        this.member(s.owner),
        createServiceSchema.parse({
          categoryId,
          ...(customName && { customCategoryName: customName }),
          title: s.title,
          description: s.description,
          pricePoints: quote.suggested,
          ...fields,
        }),
      );
      this.services.set(s.key, created.id);
    }

    await services.changeStatus(
      this.member('hala'),
      this.service('halaSweets'),
      'PAUSED',
    );
    await services.changeStatus(
      this.member('hala'),
      this.service('halaCake'),
      'ARCHIVED',
    );
    await this.app
      .get(AdminServicesService)
      .archive(this.adminId, this.service('yousefFollowers'), {
        reason: 'بيع متابعين وهميين مخالف لشروط المنصة',
      });
  }

  /** Badge requests: 2 approved, 1 pending, 1 rejected, 1 approved then removed. */
  private async verificationRequests() {
    this.log('Verification requests...');
    const verification = this.app.get(VerificationService);
    const request = (
      key: MemberKey,
      links: Array<{ name: string; url: string }>,
      note: string,
    ) =>
      verification.request(
        this.member(key),
        createVerificationSchema.parse({ links, note }),
      );

    for (const key of ['samer', 'lina'] as const) {
      const req = await request(
        key,
        MEMBERS.find((m) => m.key === key)!.links,
        'أعمالي المنشورة وروابط حساباتي المهنية.',
      );
      await verification.approve(req.id, this.adminId);
    }

    await request(
      'ziad',
      [{ name: 'YouTube', url: 'https://www.youtube.com/@demo-ziad' }],
      'قناتي فيها تسجيلات لعزفي ودروسي.',
    );

    const noor = await request(
      'noor',
      [{ name: 'Instagram', url: 'https://www.instagram.com/demo.noor' }],
      'هذا حسابي الشخصي.',
    );
    await verification.reject(
      noor.id,
      this.adminId,
      'الرابط لا يُظهر أعمالًا لعملاء. أضيفي أمثلة على خطط محتوى نفّذتِها.',
    );

    const omar = await request(
      'omar',
      [{ name: 'LinkedIn', url: 'https://www.linkedin.com/in/demo-omar' }],
      'My professional profile.',
    );
    await verification.approve(omar.id, this.adminId);
    await verification.removeBadge(
      this.member('omar'),
      this.adminId,
      'The linked profile was taken down; please send a working link to get the badge back.',
    );
  }

  /** The names typed under "Other": approved, merged, rejected; one stays PENDING. */
  private async decideSuggestions() {
    this.log('Category suggestions...');
    const admin = this.app.get(AdminSuggestionsService);
    const suggestionId = async (name: string) =>
      (
        await this.dataSource
          .getRepository(CategorySuggestion)
          .findOneByOrFail({ normalizedName: normalizeName(name) })
      ).id;

    // The new category is priced like Design (a creative skill).
    const design = await this.dataSource
      .getRepository(Category)
      .findOneByOrFail({ slug: 'design' });
    const { approve, merge, reject } = SUGGESTION_DECISIONS;
    await admin.approve(
      this.adminId,
      await suggestionId(approve.name),
      approveSuggestionSchema.parse({
        ...approve.category,
        baseRate: design.baseRate,
        basePoints: design.basePoints,
        minPoints: design.minPoints,
        maxPoints: design.maxPoints,
      }),
    );
    await admin.merge(
      this.adminId,
      await suggestionId(merge.name),
      mergeSuggestionSchema.parse({
        categoryId: this.category(merge.intoSlug),
      }),
    );
    await admin.reject(this.adminId, await suggestionId(reject.name));
  }

  /** One booking per state (and per way of reaching it). */
  private async createBookings() {
    this.log('Bookings...');

    // COMPLETED session: Reem ← Samer.
    const reviewSession = await this.book(
      'reem',
      'samerCodeReview',
      'عندي مشروع صغير بـ TypeScript وأريد رأيك في تنظيمه.',
    );
    await this.accept('samer', reviewSession);
    await this.sessionHeld('samer', reviewSession);
    await this.deliver(
      'samer',
      reviewSession,
      'تمت الجلسة، أرسلت لك ملخص الملاحظات بالبريد.',
    );
    await this.confirm('reem', reviewSession);
    this.reviewable.reviewSession = reviewSession;

    // The swap pair: Samer bought a design deliverable from Lina, Lina a website from Samer.
    const logo = await this.book(
      'samer',
      'linaLogo',
      'أحتاج شعارًا لمدونتي التقنية بألوان هادئة.',
    );
    await this.accept('lina', logo);
    await this.deliver('lina', logo, 'الملفات النهائية مع دليل الهوية.', [
      'https://drive.demo.skillloop.test/lina/samer-logo',
    ]);
    await this.confirm('samer', logo);
    this.reviewable.logo = logo;

    const website = await this.book(
      'lina',
      'samerWebsite',
      'موقع لأعرض فيه أعمالي في التصميم، 4 صفحات.',
    );
    await this.accept('samer', website);
    await this.deliver('samer', website, 'الموقع منشور، ومعه شرح التعديل.', [
      'https://lina-portfolio.demo.skillloop.test',
    ]);
    await this.confirm('lina', website);
    this.reviewable.website = website;

    // COMPLETED by the auto-complete job (Karim never confirmed): see letTimePass.
    this.autoCompleteId = await this.book(
      'karim',
      'noorContentPlan',
      'خطة محتوى لمتجر صغير يبيع الإكسسوارات.',
    );
    await this.accept('noor', this.autoCompleteId);
    await this.deliver(
      'noor',
      this.autoCompleteId,
      'الخطة جاهزة في الملف المرفق.',
      ['https://docs.demo.skillloop.test/noor/content-plan'],
    );

    // PENDING: two requests waiting for the provider.
    await this.book(
      'karim',
      'reemConversation',
      'أريد التدرّب على المحادثة قبل مقابلة عمل بالإنجليزية.',
    );
    await this.book(
      'reem',
      'ziadOud',
      'أحب أن أبدأ تعلّم العود، هل يناسبك يوم السبت؟',
    );

    // ACCEPTED: an upcoming session, a session with no date yet, a deliverable in progress.
    const ielts = await this.book(
      'omar',
      'reemIelts',
      'I have my IELTS exam next month and need a full speaking mock test.',
    );
    await this.accept('reem', ielts);
    await this.schedule('reem', ielts, 3 * DAY_MS);

    const figma = await this.book(
      'hala',
      'linaFigma',
      'أريد تعلّم Figma لتصميم قائمة طعام لمطبخي.',
    );
    await this.accept('lina', figma);

    const gpt = await this.book(
      'reem',
      'omarGpt',
      'An assistant that answers my students about course dates and fees.',
    );
    await this.accept('omar', gpt);

    // DECLINED by the provider.
    const declined = await this.book(
      'karim',
      'samerCodeReview',
      'أريد مراجعة مشروع تخرجي بـ JavaScript.',
    );
    await this.bookings.decline(
      this.member('samer'),
      declined,
      declineBookingSchema.parse({
        reason: 'جدولي ممتلئ هذا الشهر، جرّب الشهر القادم.',
      }),
    );

    // CANCELLED by the receiver (still PENDING), and by the provider (after accepting).
    const byReceiver = await this.book(
      'reem',
      'halaMansaf',
      'أريد تعلّم المنسف لعزومة العائلة.',
    );
    await this.bookings.cancel(
      this.member('reem'),
      byReceiver,
      cancelBookingSchema.parse({ reason: 'تغيّر موعد العزومة.' }),
    );

    const byProvider = await this.book(
      'ziad',
      'omarPython',
      'I want to automate a few spreadsheets with Python.',
    );
    await this.accept('omar', byProvider);
    await this.bookings.cancel(
      this.member('omar'),
      byProvider,
      cancelBookingSchema.parse({
        reason: 'I am travelling for two weeks, sorry.',
      }),
    );

    // CANCELLED by the system: a request nobody answered (expiry job in letTimePass).
    this.expiringBookingId = await this.book(
      'noor',
      'ziadOud',
      'هل تعطي دروسًا في السلط؟',
    );

    // DELIVERED: waiting for confirmation, and delivered again after a change request.
    const posts = await this.book(
      'hala',
      'noorSocialPosts',
      'منشورات لمطبخي البيتي بألوان دافئة.',
    );
    await this.accept('noor', posts);
    await this.deliver('noor', posts, 'المنشورات الستة مع القصص.', [
      'https://drive.demo.skillloop.test/noor/hala-posts',
    ]);

    const changes = await this.book(
      'ziad',
      'linaLogo',
      'شعار لفرقتي الموسيقية، فيه رسم عود بسيط.',
    );
    await this.accept('lina', changes);
    await this.deliver('lina', changes, 'المقترح الأول للشعار.', [
      'https://drive.demo.skillloop.test/lina/ziad-logo-v1',
    ]);
    await this.bookings.requestChanges(
      this.member('ziad'),
      changes,
      requestChangesSchema.parse({
        note: 'أرجو تكبير رسم العود وتغيير اللون إلى الأزرق.',
      }),
    );
    await this.deliver('lina', changes, 'النسخة المعدّلة حسب طلبك.', [
      'https://drive.demo.skillloop.test/lina/ziad-logo-v2',
    ]);

    // DISPUTED: waiting for the provider's response, and answered (ready for the admin).
    const unanswered = await this.book(
      'noor',
      'samerWebsite',
      'موقع لعرض خدماتي في التسويق.',
    );
    await this.accept('samer', unanswered);
    await this.deliver('samer', unanswered, 'الموقع جاهز.', [
      'https://noor-site.demo.skillloop.test',
    ]);
    await this.openDispute(
      'noor',
      unanswered,
      'NOT_AS_DESCRIBED',
      'الموقع صفحة واحدة فقط بينما الخدمة تذكر من 3 إلى 5 صفحات.',
    );

    const noShow = await this.book(
      'omar',
      'halaMansaf',
      'I would love to learn how to cook mansaf for my family.',
    );
    await this.accept('hala', noShow);
    await this.sessionHeld('hala', noShow);
    const noShowDispute = await this.openDispute(
      'omar',
      noShow,
      'PROVIDER_NO_SHOW',
      'I waited at the agreed time for an hour and nobody opened the door.',
    );
    await this.respondToDispute(
      'hala',
      noShowDispute.id,
      'اتصلت به قبل الموعد بساعتين لتأجيل الجلسة بسبب ظرف طارئ ولم يرد.',
    );

    // RESOLVED: full refund, paid to the provider, and split.
    const refund = await this.book(
      'ziad',
      'noorContentPlan',
      'خطة محتوى لصفحة فرقتي الموسيقية.',
    );
    await this.accept('noor', refund);
    await this.deliver('noor', refund, 'الخطة في الملف.', [
      'https://docs.demo.skillloop.test/noor/ziad-plan',
    ]);
    const refundDispute = await this.openDispute(
      'ziad',
      refund,
      'NOT_AS_DESCRIBED',
      'الخطة عامة ومنسوخة ولا تذكر الموسيقى أو فرقتي إطلاقًا.',
    );
    await this.respondToDispute(
      'noor',
      refundDispute.id,
      'استخدمت قالبي المعتاد لكل العملاء.',
    );
    await this.resolve(
      refundDispute.id,
      'REFUND_RECEIVER',
      100,
      'الخطة لا تخص مشروع المستلم، تُعاد النقاط كاملة.',
    );
    this.reviewable.refund = refund;

    const payProvider = await this.book(
      'reem',
      'linaFigma',
      'أريد تصميم صفحة هبوط لدوراتي.',
    );
    await this.accept('lina', payProvider);
    await this.sessionHeld('lina', payProvider);
    await this.deliver('lina', payProvider, 'تمت الجلسة كاملة (60 دقيقة).');
    const payDispute = await this.openDispute(
      'reem',
      payProvider,
      'POOR_QUALITY',
      'توقعت أن نصمم الصفحة كاملة خلال الجلسة، لكننا شرحنا الأساسيات فقط.',
    );
    await this.respondToDispute(
      'lina',
      payDispute.id,
      'الخدمة للمبتدئين ووصفها يذكر الأساسيات وتصميم شاشة واحدة، وهذا ما تم.',
    );
    await this.resolve(
      payDispute.id,
      'PAY_PROVIDER',
      0,
      'الجلسة نُفذت حسب وصف الخدمة، تُصرف النقاط للمزوّدة.',
    );
    this.reviewable.payProvider = payProvider;

    const split = await this.book(
      'hala',
      'omarPython',
      'أريد أن أتعلم بايثون لأحسب مصاريف مطبخي.',
    );
    await this.accept('omar', split);
    await this.sessionHeld('omar', split);
    await this.deliver(
      'omar',
      split,
      'Session done, the notebook is in your email.',
    );
    const splitDispute = await this.openDispute(
      'hala',
      split,
      'OTHER',
      'انقطع الاتصال في منتصف الجلسة ولم نكمل المثال العملي.',
    );
    await this.respondToDispute(
      'omar',
      splitDispute.id,
      'The connection dropped on her side after 35 minutes; I offered a free follow-up.',
    );
    await this.resolve(
      splitDispute.id,
      'SPLIT',
      40,
      'نُفذ أكثر من نصف الجلسة: 40% للمستلمة و60% للمزوّد.',
    );
    this.reviewable.split = split;
  }

  private autoCompleteId = '';
  private expiringBookingId = '';
  /** The finished bookings that get reviews. */
  private reviewable = {
    reviewSession: '',
    logo: '',
    website: '',
    refund: '',
    payProvider: '',
    split: '',
  };

  /** Yousef books, then the admin suspends him: his PENDING booking is cancelled by the system. */
  private async suspendYousef() {
    this.log('Suspension...');
    await this.book(
      'yousef',
      'reemConversation',
      'أريد تحسين لغتي لأتواصل مع عملاء أجانب.',
    );
    await this.app
      .get(AdminUsersService)
      .suspend(
        this.adminId,
        this.member('yousef'),
        'نشر خدمة مخالفة (بيع متابعين وهميين) بعد تنبيه سابق.',
      );
  }

  /**
   * The states that need time: an unanswered request expires, an unconfirmed
   * delivery auto-completes, an unpaid payment expires. Only these rows'
   * dates move; then the jobs run once each, in order.
   */
  private async letTimePass() {
    this.log('Jobs...');
    const past = new Date(Date.now() - 60 * 1000);
    await this.moveBookingDate(this.expiringBookingId, 'expires_at', past);
    await this.moveBookingDate(this.autoCompleteId, 'auto_complete_at', past);
    if (this.expiringPaymentId) {
      await this.dataSource
        .getRepository(Payment)
        .update({ id: this.expiringPaymentId }, { expiresAt: past });
    }
    const jobs = this.app.get(BookingsJobsService);
    await jobs.expireDue();
    await jobs.autoCompleteDue();
    await jobs.sendReminders();
    await this.app.get(PaymentsService).expirePending();
  }

  private async writeReviews() {
    this.log('Reviews...');
    const reviews = this.app.get(ReviewsService);
    const review = (
      author: MemberKey,
      bookingId: string,
      rating: number,
      comment: string,
    ) =>
      reviews.create(
        this.member(author),
        bookingId,
        createReviewSchema.parse({ rating, comment }),
      );
    const { reviewSession, logo, website, refund, payProvider, split } =
      this.reviewable;

    await review(
      'reem',
      reviewSession,
      5,
      'سامر شرح كل ملاحظة بهدوء، استفدت كثيرًا.',
    );
    await review(
      'samer',
      reviewSession,
      5,
      'ريم جاءت بأسئلة واضحة ومشروع جاهز.',
    );
    await review('samer', logo, 5, 'شعار رائع ودليل هوية مرتب جدًا.');
    await review('lina', logo, 4, 'تعامل لطيف ووصف واضح لما يريد.');
    await review(
      'lina',
      website,
      5,
      'الموقع سريع وجميل، وشرح التعديل كان ممتازًا.',
    );
    await review(
      'samer',
      website,
      5,
      'Great client, clear content and quick feedback.',
    );

    // A rude review the admin hid (still stored, no longer public).
    const hidden = await review(
      'karim',
      this.autoCompleteId,
      1,
      'خطة سيئة ومضيعة للوقت، لا أنصح بها أحدًا أبدًا!!!',
    );
    await this.app
      .get(AdminReviewsService)
      .setHidden(this.adminId, hidden.id, true);

    // Reviews after a resolved dispute.
    await review('ziad', refund, 2, 'الخطة كانت عامة جدًا ولا تخص فرقتي.');
    await review(
      'lina',
      payProvider,
      4,
      'ريم متحمسة للتعلم، أنصح بالتعامل معها.',
    );
    await review(
      'omar',
      split,
      3,
      'Kind and patient, but we lost time to connection issues.',
    );
  }

  /**
   * The waiting states stay open for KEEP_OPEN_DAYS so the demo can be tried
   * for a while: PENDING requests, deliveries waiting for confirmation, the
   * PENDING payment. After that the jobs move them on as usual.
   */
  private async keepWaitingStatesOpen() {
    const until = new Date(Date.now() + KEEP_OPEN_DAYS * DAY_MS);
    await this.dataSource.query(
      `UPDATE "bookings" SET "expires_at" = $2 WHERE "id" = ANY($1) AND "status" = 'PENDING'`,
      [this.bookingIds, until],
    );
    await this.dataSource.query(
      `UPDATE "bookings" SET "auto_complete_at" = $2 WHERE "id" = ANY($1) AND "status" = 'DELIVERED'`,
      [this.bookingIds, until],
    );
    if (this.pendingPaymentId) {
      await this.dataSource
        .getRepository(Payment)
        .update(
          { id: this.pendingPaymentId, status: 'PENDING' },
          { expiresAt: until },
        );
    }
  }
}
