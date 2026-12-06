# Performance optimization

This page lists the performance decisions that are **in the code today**, with where to find them. The last section lists what is **not** done yet. Most of this work is about the database, because almost every request is one or a few PostgreSQL queries.

## 1. Indexes designed for the real queries

Migrations in `src/database/migrations/` create indexes for these query paths. Each entry describes an implemented index, rather than a measured query plan.

| Query | Index |
|---|---|
| A member's bookings, newest first (`GET /bookings`) | `idx_bookings_receiver_created (receiver_id, created_at)`, `idx_bookings_provider_created (provider_id, created_at)` |
| Jobs: expire / auto-complete / remind | `idx_bookings_status_expires`, `idx_bookings_status_auto_complete`, `idx_bookings_status_scheduled` |
| Service search and a provider's services | `idx_services_status_category`, `idx_services_status_created`, `idx_services_provider_status` |
| Wallet history | `idx_wallet_user_created (user_id, created_at)` |
| Payments list and expiry job | `idx_payments_user_created`, `idx_payments_status_expires` |
| Booking history | `idx_booking_events_booking_created` |
| Notification feed and unread count | `idx_notifications_user_created`, partial `idx_notifications_user_unread` |
| Admin queues | `idx_disputes_status_created`, `idx_verification_requests_status_created`, `idx_admin_actions_admin`, `idx_admin_actions_target` |
| Visible reviews of a member or a service | **partial** indexes `idx_reviews_reviewee_visible … WHERE is_hidden = false` and `idx_reviews_service_visible … WHERE is_hidden = false AND reviewer_role = 'RECEIVER'` |

The partial indexes include only the rows the public pages read, so they stay smaller than a full index. Composite indexes put the equality column first and the sort column second, so PostgreSQL can read a page in order without sorting.

## 2. Bounded member feeds

Member feeds such as services, bookings, wallet history, reviews, matches, payments and notifications use `?page=&pageSize=` with a default of 20 and a **maximum of 50** (`src/common/pagination.ts`). Paged results expose `data` and `meta`. The feeds use offset pagination, which can shift under concurrent writes. Categories and point packages have full-list endpoints for catalog management. The schema does not cap those catalog sizes.

## 3. Joined lists and aggregated reads

- **Lists load their relations in the same query.** For example, bookings load both sides with `relations: { receiver: true, provider: true }`, services load provider and category, and reviews load the reviewer. TypeORM turns this into SQL joins instead of one query per row.
- **"Find a swap" (`GET /matches`) is one SQL query** (`src/matching/matching.service.ts`). It filters candidates, matches keywords, detects past swaps, computes the balanced price band and orders the results, with `LIMIT/OFFSET` in the database. Nothing is ranked in JavaScript and nothing is stored for matching.
- **The admin dashboard runs its ~10 independent counts in parallel** (`Promise.all` in `admin-dashboard.service.ts`). Member numbers come from **one** query using `count(*) FILTER (WHERE …)` instead of three.

## 4. Stored counters instead of counting on every read

Values that public pages show often are stored on the row and updated in the same transaction as the change that affects them:

- **Ratings:** `users.rating_avg` / `rating_count` and `services.rating_avg` / `rating_count` are recalculated from the visible reviews when a review is written or hidden (`src/reviews/ratings.service.ts`). They are never incremented, so they can't drift. A transaction-scoped advisory lock (`pg_advisory_xact_lock`) per member and per service makes two reviews written at once count correctly.
- **Completion counts:** `users.completed_bookings_count` and `services.completed_count` are incremented when a booking completes.
- **Balances:** `users.points_available` and `points_held` are changed only by the wallet service.

So a profile or service card is one row read, not an aggregate over reviews or the wallet ledger. The ledger (`wallet_transactions`) still records every change with the balance after it, so the stored balance can always be checked.

## 5. Short transactions and precise locking

- **One-statement balance update** (`src/wallet/wallet.service.ts`): `UPDATE users SET points_available = points_available + $1 … WHERE id = $2 AND points_available + $1 >= 0 RETURNING …`. The check and the change happen in one round trip. The row lock lasts only for that statement's transaction, and there is no read-then-write race.
- **Row locks only where a row changes** (`pessimistic_write` on the booking, service or payment being updated). Reads that don't change anything take no lock.
- **Unique and partial unique indexes enforce rules without extra queries or locks.** Examples:
  - one open booking per member and service
  - one review per booking and reviewer
  - a payment credited once
  - a bonus given once

  A second concurrent request fails on the index and is answered with a clear `409`.
- **Concurrency tests exercise these rules.** The E2E suite checks duplicate bookings, wallet balances, and one-time payment credits under concurrent requests. See [Testing](testing/README.md).

## 6. Background jobs in small batches

The scheduled jobs (`src/bookings/bookings-jobs.service.ts`, `payments-expiry.job.ts`, `auth-cleanup.job.ts`) run every 5 minutes, or daily for token cleanup.

Booking jobs:

- **Batches of 100.** The next run takes the rest, so a backlog never produces one huge transaction.
- **`FOR UPDATE SKIP LOCKED`.** A job skips a booking that a user request is changing at that moment, instead of waiting for it. Two app instances never process the same row.
- **One transaction per booking.** Each booking rolls back independently. A failed operation can end the current batch, with remaining due work eligible on later runs.
- **Session reminders are claimed with one conditional `UPDATE … RETURNING`.** This prevents duplicate claims for the same schedule. Delivery after the claim is best-effort.

Other jobs:

- **Unpaid payments are expired with one set-based `UPDATE`** (`status = 'PENDING' AND expires_at <= now`), not row by row.
- Expired tokens are deleted in bulk a week after they expire, so the token tables don't grow without limit.

## 7. Slow work kept out of the request

- **Email delivery attempts run after commit without blocking the request** (`void this.mail.send…`, `booking-notifier.service.ts`). A process restart or SMTP failure can lose delivery because there is no durable queue yet.
- **Files are streamed** from disk (`StreamableFile(createReadStream(…))` in `files.controller.ts`), not loaded into memory.
- **Public images are cached by browsers.** A public file never changes, because a new upload gets a new random name. So it is served with `Cache-Control: public, max-age=31536000, immutable`. Private files use `private, no-store`.

## 8. Cheap protection against abuse

In-memory sliding-window rate limiters (`src/common/rate-limiter.ts`) return `429` with `Retry-After` on these routes:

- login attempts (5 per 15 minutes per email + IP)
- registration
- forgot password
- payment creation
- verification requests

They reject floods before any expensive work such as password hashing or an email. The limiter cleans up old entries when it holds more than 10,000 keys.

## 9. Start-up and configuration

- Entities and migrations are **imported, not globbed** (`src/database/entities.ts`, `migrations/index.ts`), so start-up doesn't scan the file system.
- **Migrations never run at boot** (`migrationsRun: false`). Instances start fast, and several of them never race on the schema.
- The production image contains only `dist/` and production dependencies (multi-stage `Dockerfile`).

## What is not done yet

| Not in the code | Why / what would trigger it |
|---|---|
| No cache server (no Redis, no in-process cache of query results) | Data volume is small. Balances and booking states must always be read fresh. Settings are read from the database on use. A cache becomes worth it when profiling shows hot read paths. |
| Rate limiters are per process | Correct for one instance. They must move to a shared store before running several instances. |
| No response compression middleware | Expected at the reverse proxy (gzip/brotli). |
| No load tests and no production metrics yet | There are no measured latency numbers to report. `npx @nestjs/observe link` would add tracing and metrics. |
| The JWT guard reads the user row on every request | Kept on purpose: one primary-key lookup makes suspensions and role changes take effect immediately. |
