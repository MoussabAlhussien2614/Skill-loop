# Testing

The tests live with the code:

- **unit tests** beside the file they test, as `src/**/*.spec.ts`
- **end-to-end tests** in [`test/`](../../test), as `test/*.e2e-spec.ts`, with shared helpers in `test/helpers/`

Both run on **Vitest** and in CI on every pull request (see [CI-CD.md](../CI-CD.md)).

## Latest run

Run on **2026-12-03** at commit `0f5ad8a` (`dev`), using the same steps and environment values as the CI job `check`.

| Step | Command | Result |
|---|---|---|
| Lint | `npm run lint` (oxlint, type-aware) | ✅ no errors |
| Build | `npm run build` (TypeScript compile) | ✅ |
| Unit tests | `npm test` | ✅ **41 files, 305 tests passed**, 0 failed (8.2 s) |
| Migrations | `npm run migration:run` on the test database | ✅ all 18 applied |
| E2E tests | `npm run test:e2e` | ✅ **38 files, 399 tests passed**, 0 failed (136.6 s) |

**Total: 704 tests, all passing.**

Local machine: Node 22.23.4 and PostgreSQL 18.6. CI runs the same suite on Node 24 and PostgreSQL 17 (`.github/workflows/ci.yml`).

## Test types

### 1. Unit tests (`src/**/*.spec.ts`, 305 tests)

These are fast and need no database. They cover code whose result depends only on its input, plus services with their dependencies replaced by `vi.fn()` mocks.

| Kind | What it proves | Examples |
|---|---|---|
| Validation schemas | Every request shape: required fields, limits, strict objects (unknown fields refused), coercion of query strings | `categories.schemas.spec.ts` (27), `profile.schemas.spec.ts` (27), `settings.schemas.spec.ts` (15), `auth.schemas.spec.ts` (14), `payments.schemas.spec.ts` (14) |
| Business rules | Pure functions with no I/O: the booking state machine and cancellation windows, the pricing formula | `booking-rules.spec.ts` (20), `pricing.spec.ts` (21) |
| Services with mocks | Logic around settings, mail, storage, payments and the dashboard | `settings.service.spec.ts` (11), `local-storage.service.spec.ts` (11), `fake-payment-gateway.spec.ts` (8), `mail.service.spec.ts` (3) |
| Security pieces | Guards, token hashing, login attempts, forgot-password and register limits | `guards.spec.ts` (5), `token.util.spec.ts`, `login-attempts.service.spec.ts`, `rate-limiter.spec.ts` |
| Infrastructure | Env validation refuses bad configuration, the error filter's response shape, every migration is registered, database options | `env.validation.spec.ts` (14), `http-error.filter.spec.ts` (7), `migrations/index.spec.ts`, `database.options.spec.ts` |
| Email content | Arabic and English templates and date formatting | `mail-templates.spec.ts` (8), `booking-mail-templates.spec.ts` (7), `mail-dates.spec.ts` (4) |

### 2. End-to-end tests (`test/*.e2e-spec.ts`, 399 tests)

These start the **real Nest application** (`Test.createTestingModule` with `AppModule`). They send HTTP requests with **Supertest** and run against a **real PostgreSQL** database. Nothing is mocked except outgoing email (an in-memory inbox, `test/helpers/memory-mail.ts`), so the tests can read verification and reset links.

Two styles:

- **`*-http.e2e-spec.ts`**: the HTTP contract. Status codes, error codes (`VALIDATION_ERROR`, `FORBIDDEN`, `NOT_FOUND`, …), response shapes, `401` without a token.
- **`<feature>.e2e-spec.ts`**: business behaviour with the real database. Points held, paid and refunded; state changes; history rows; emails; what the database contains afterwards.

| Area | Files (tests) |
|---|---|
| Auth and sessions | `auth-register` (6), `auth-session` (9), `auth-password` (10), `auth-guards` (4), `auth-auto-verify` (4), `trust-proxy` (2) |
| Profile | `profile-me` (8), `profile-photo` (8), `profile-links` (8), `profile-categories` (9), `profile-public` (5), `profile-tables` (5) |
| Catalog and pricing | `categories` (8), `category-suggestions` (4), `pricing` (5) |
| Services and matching | `services` (38), `services-http` (15), `matching` (21), `matching-http` (9) |
| Bookings and wallet | `bookings` (30), `bookings-http` (22), `gifts` (13) |
| Disputes and reviews | `disputes` (16), `disputes-http` (8), `reviews` (15), `reviews-http` (8) |
| Payments and verification | `payments` (27), `payments-http` (9), `verification` (12), `verification-http` (10) |
| Files | `files` (5) |
| Admin | `admin-users` (11), `admin-categories` (12), `admin-settings` (6), `admin-bookings` (5), `admin-services` (4), `admin-dashboard` (3) |
| App basics | `app` (5) |

## What the tests cover

- **Authorization:** more than 50 e2e tests are about who may call what. Admin routes are checked to answer `403` to members. Booking and dispute routes answer `403` to anyone who is not a side of the booking. Unverified members get `EMAIL_NOT_VERIFIED` / `PHONE_REQUIRED`. A suspended member's old access token stops working at once.
- **Concurrency:** 17 e2e tests send the same request several times at once (`Promise.all`) and check that exactly one wins. Examples:
  - the same booking sent 5 times gives one booking and one hold
  - bookings worth more than the balance never push it below 0
  - two payment webhooks add the points once
  - two dispute decisions give one payout
  - two reviews from the same side give one review
  - eleven service creates fill the 10th slot once
  - two bookings in opposite roles complete without a deadlock
- **Transactions:** tests force a failure halfway (for example a refund that fails during a suspension) and check that nothing was saved.
- **Background jobs:** the tests move a booking's deadline into the past, call the job service directly (`expireDue`, `autoCompleteDue`, reminders) and check the database and the emails.
- **Database rules:** migrations are applied before the suite. Constraints and partial unique indexes are exercised through the API.

## Scope and limits

- **Not covered:** load or performance tests, browser tests of the frontend (another repository), and a real SMTP server or payment gateway (both are replaced by test doubles).
- **No coverage percentage is enforced.** `npm run test:cov` produces a V8 coverage report on demand.

## How to run

```bash
npm test                 # unit tests, no database needed
npm run test:e2e         # e2e tests, need PostgreSQL and a database whose name ends in _test
```

E2E setup, once:

```bash
docker compose up -d postgres
docker compose exec postgres psql -U skillloop -d postgres -c "CREATE DATABASE skill_loop_test;"
cp .env.test.example .env.test   # set DATABASE_URL to .../skill_loop_test
```

Safety rules built into the suite:

- `test/global-setup.ts` **refuses any database whose name does not end in `_test`**, because the tests empty its tables.
- It applies pending migrations once before the run.
- E2E files run one at a time (`fileParallelism: false`) because they share one database. Each test uses unique emails and phone numbers.
