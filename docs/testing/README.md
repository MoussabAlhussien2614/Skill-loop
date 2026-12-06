# Testing

The tests live with the code:

- **unit tests** beside the file they test, as `src/**/*.spec.ts`
- **end-to-end tests** in [`test/`](../../test), as `test/*.e2e-spec.ts`, with shared helpers in `test/helpers/`

Both run on **Vitest** and in CI on pull requests into `dev` and `main` (see [CI-CD.md](../CI-CD.md)).

## Latest run

Run on **2026-12-06** on the submission review changes based on `dev`. The checks used Node 24, Windows and an isolated PostgreSQL 18.6 database. GitHub CI uses Node 24 and PostgreSQL 17 on Linux.

| Step | Command | Result |
| --- | --- | --- |
| Lint | `npm run lint` | Passed |
| Type-check | `tsc --noEmit --incremental false` | Passed |
| Build | `npm run build` | Passed |
| Unit tests | `npm test` | 45 files, 343 tests passed |
| Migrations | `npm run migration:run` | All 20 applied to an empty test database |
| E2E tests | `npm run test:e2e` | 41 files, 426 tests passed |

**Total: 769 tests passed.**

## Test types

### 1. Unit tests (`src/**/*.spec.ts`)

These are fast and need no database. They cover code whose result depends only on its input, plus services with their dependencies replaced by `vi.fn()` mocks.

| Kind | What it proves | Examples |
|---|---|---|
| Validation schemas | Every request shape: required fields, limits, strict objects (unknown fields refused), coercion of query strings | `categories.schemas.spec.ts`, `profile.schemas.spec.ts`, `settings.schemas.spec.ts`, `auth.schemas.spec.ts`, `payments.schemas.spec.ts` |
| Business rules | Pure functions with no I/O: the booking state machine and cancellation windows, the pricing formula | `booking-rules.spec.ts`, `pricing.spec.ts` |
| Services with mocks | Logic around settings, mail, storage, payments and the dashboard | `settings.service.spec.ts`, `local-storage.service.spec.ts`, `fake-payment-gateway.spec.ts`, `mail.service.spec.ts` |
| Security pieces | Guards, token hashing, login attempts, forgot-password and register limits | `guards.spec.ts`, `token.util.spec.ts`, `login-attempts.service.spec.ts`, `rate-limiter.spec.ts` |
| Infrastructure | Env validation refuses bad configuration, the error filter's response shape, every migration is registered, database options | `env.validation.spec.ts`, `http-error.filter.spec.ts`, `migrations/index.spec.ts`, `database.options.spec.ts` |
| Email content | Arabic and English templates and date formatting | `mail-templates.spec.ts`, `booking-mail-templates.spec.ts`, `mail-dates.spec.ts` |

### 2. End-to-end tests (`test/*.e2e-spec.ts`)

These use a real PostgreSQL database. HTTP suites start the Nest application with Supertest, while service-oriented suites call the feature services directly. External boundaries such as email and the payment gateway use test substitutes where needed.

Two styles:

- **`*-http.e2e-spec.ts`**: the HTTP contract. Status codes, error codes (`VALIDATION_ERROR`, `FORBIDDEN`, `NOT_FOUND`, …), response shapes, `401` without a token.
- **`<feature>.e2e-spec.ts`**: business behaviour with the real database. Points held, paid and refunded; state changes; history rows; emails; what the database contains afterwards.

| Area | Representative files |
|---|---|
| Auth and sessions | `auth-register`, `auth-session`, `auth-password`, `auth-guards`, `auth-auto-verify`, `trust-proxy` |
| Profile | `profile-me`, `profile-photo`, `profile-links`, `profile-categories`, `profile-public`, `profile-tables` |
| Catalog and pricing | `categories`, `category-suggestions`, `pricing` |
| Services and matching | `services`, `services-http`, `matching`, `matching-http` |
| Bookings and wallet | `bookings`, `bookings-http`, `gifts` |
| Disputes and reviews | `disputes`, `disputes-http`, `reviews`, `reviews-http` |
| Payments and verification | `payments`, `payments-http`, `verification`, `verification-http` |
| Files | `files` |
| Admin | `admin-users`, `admin-categories`, `admin-settings`, `admin-bookings`, `admin-services`, `admin-dashboard` |
| App basics | `app` |

## What the tests cover

- **Authorization:** more than 50 e2e tests are about who may call what. Admin routes are checked to answer `403` to members. Private booking, dispute, payment and notification routes return `404` for missing or unowned IDs. The RBAC tests also assert revocation with an existing token. Unverified members get `EMAIL_NOT_VERIFIED` / `PHONE_REQUIRED`. A suspended member's old access token stops working at once.
- **Concurrency:** E2E tests send the same request several times at once (`Promise.all`) and check that exactly one wins. Examples:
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
