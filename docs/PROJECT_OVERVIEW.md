# Project overview: Mahara bi Mahara (Skill Loop)

## What the project is

**Mahara bi Mahara** ("skill for skill", code name **Skill Loop**) is a skill-exchange platform. Members offer what they know as services and book each other. They pay with **points**, not money: points earned by teaching one person are spent on learning from another. This repository is the **backend REST API**. The web app (React + Vite) lives in a separate frontend repository and calls this API.

**Goal:** let people trade skills fairly without money changing hands between them. The platform keeps the exchange safe:

- points are held while a booking is in progress and released only when it completes
- disputes have an admin decision
- reviews come from both sides
- a verified badge marks trusted members

Members can also buy point packages. Points never turn back into money.

## Main features

| Area | What a member or admin can do |
|---|---|
| Accounts | Register, verify email, log in, refresh sessions, reset password, change password |
| Profile | Edit profile, upload a photo, add links and skill categories, public profile page |
| Catalog | Browse skill categories; suggest a new one ("Other"); admins approve, merge or reject suggestions |
| Pricing | Price quote for a service from category rates, duration/level or delivery time/complexity |
| Services | Offer a live **session** or a **deliverable**, pause or edit it, search the catalog |
| Matching | "Find a swap": services in a wanted category ranked by keyword, past swaps and a balanced price |
| Bookings | Request, accept/decline, schedule, deliver, ask for changes, confirm, cancel; an 8-state machine |
| Wallet | Available and held points, full transaction history, welcome and first-service bonuses, gifts |
| Disputes | The receiver opens one with images, the provider answers, an admin splits the points by percent |
| Reviews | Both sides rate each other after completion; averages on members and services |
| Payments | Point packages and checkout (simulated gateway, no real money in this version), signed webhook |
| Verification | Request a verified badge; admins approve, reject or remove it (bonus points on approval) |
| Notifications | Read localized in-app notifications, count unread items and mark one or all as read |
| Admin | Dashboard numbers, members (suspend, adjust points), catalog, services, bookings, disputes, payments, reviews, settings |

## Architecture

**Modular monolith:** one NestJS 12 application and one PostgreSQL database, deployed as one Docker image. Each business area is a Nest module in `src/<module>/` with its own controller, service, Zod schemas, entities and tests. Modules call each other's exported services in the same process. There is no message broker, no cache server and no second service. This keeps transactions simple: a booking, its points hold and its history row are saved in one database transaction.

![System design](system-design.svg)

### Request path

1. **CORS:** only `APP_URL` (the frontend) is allowed.
2. **Prefix:** everything lives under `/api/v1`.
3. **JWT guard:** `JwtAuthGuard` uses `@nestjs/authentication` and loads the active user on each protected request. Role changes and suspensions take effect on the next request.
4. **Authorization:** `PermissionsGuard` checks all grants declared by `@Permissions()`. Public routes use `@Public()`. Verified-member and ownership checks still apply where the action requires them. See the [endpoint matrix](../RBAC.md).
5. **Validation:** strict Zod schemas through `StandardSchemaValidationPipe`. Unknown fields are rejected with `400 VALIDATION_ERROR`.
6. **Controller → service:** business rules, TypeORM queries, transactions and row locks.
7. **Error filter:** every error has the same shape: `{ "error": { "code", "message", "details"? } }`.

### Main components

| Component | Where | Role |
|---|---|---|
| Feature modules | `src/auth`, `users`, `profile`, `categories`, `pricing`, `services`, `matching`, `bookings`, `disputes`, `reviews`, `wallet`, `payments`, `verification`, `notifications`, `admin-*` | Business areas listed above |
| Core | `src/core`, `src/config` | `@nestjs/config` with Zod env validation (the app refuses to start on bad config), TypeORM connection, `@nestjs/schedule` |
| Wallet service | `src/wallet/wallet.service.ts` | The only code that changes a balance; always writes a ledger row in the caller's transaction |
| Settings | `src/settings` | Business values (limits, timers, bonuses) in the `settings` table, editable by admins without a deploy |
| Mail | `src/mail` | Arabic and English templates. Delivery attempts run after the transaction commits. Production without SMTP disables outgoing mail without logging its contents. |
| Storage | `src/storage` | Private files on a disk volume, served through HMAC-signed, expiring links |
| Scheduled jobs | `bookings.jobs.ts`, `payments-expiry.job.ts`, `auth-cleanup.job.ts`, `notifications-cleanup.job.ts` | Expiry, auto-completion, reminders, token cleanup and notification retention |
| Common | `src/common` | `AppException`, error filter, pagination, in-memory rate limiter, language |
| Database | `src/database` | Entity list, data source, 20 migrations, the `seed:admin` script |

### Booking lifecycle

```
PENDING ──accept──► ACCEPTED ──deliver──► DELIVERED ──confirm / auto-complete──► COMPLETED
   │                   │      ◄─request changes─┘ │
   ├──decline──► DECLINED                          └──dispute──► DISPUTED ──admin decision──► RESOLVED
   └──cancel / expire──► CANCELLED ◄──cancel───┘
                    (from PENDING)   (from ACCEPTED, within the cancellation rules)
```

When a member books, the price moves from their available points to held points. Completion pays the provider. Decline, cancel or expiry refunds the receiver. A dispute decision splits the held points by percent. Every change is recorded in `booking_events`.

## Database

PostgreSQL has 20 application tables. TypeORM migrations own the schema (`synchronize: false`). The release process applies migrations before starting the new version.

![Database ERD](database/erd.svg)

What the database itself enforces, beyond what the drawing shows:

- **CHECK constraints** on every status and enum column, on `users.role` (`USER`/`ADMIN`), and on balances (`points_available >= 0`, `points_held >= 0`)
- **Partial unique indexes** for business rules that must hold under concurrent requests:
  - one open booking per member and service
  - one pending verification request per member
  - each one-time bonus once per member
  - one wallet row per booking, type and member
  - one review per booking and reviewer
- **Ledger:** `wallet_transactions` stores every change with `available_after` / `held_after`, so a balance can always be explained.
- **Snapshots:** a booking copies the service title, type and price when it is created, so later edits to the service don't change past bookings.

## Technology

| Concern | Choice |
|---|---|
| Runtime / language | Node.js 24, TypeScript, native ESM |
| Framework | NestJS 12 (`@nestjs/core`, `@nestjs/platform-express`) |
| Auth | `@nestjs/authentication` (JWT access tokens, 15 min) + our own hashed, rotating refresh tokens |
| Database | PostgreSQL 17, TypeORM, `pg` |
| Validation | Zod (request bodies, query strings, environment) |
| Jobs | `@nestjs/schedule` (cron, in the same process) |
| Email | Nodemailer (SMTP; Mailpit locally) |
| Tests | Vitest, Supertest, `@nestjs/testing` |
| Quality | oxlint (type-aware), Prettier |
| Delivery | Docker, GitHub Actions, GitHub Container Registry |

## Project documents

| Document | What it shows |
|---|---|
| [system-design.svg](system-design.svg) | Components and how they talk |
| [swagger.json](swagger.json) | OpenAPI 3.0 contract of the API |
| [database/erd.svg](database/erd.svg) | Database design (ERD) |
| [testing/README.md](testing/README.md) | Test types, scope and the latest results |
| [CI-CD.md](CI-CD.md) | Build, test and deployment pipeline |
| [PERFORMANCE.md](PERFORMANCE.md) | Performance work that is in the code |
| [roles-permissions.md](roles-permissions.md) · [svg](roles-permissions.svg) | Roles, permissions and how authorization works |
| [AI_TOOLS.md](AI_TOOLS.md) | AI tools used during development |

## Current limits (honest status)

- **Payments are simulated.** No real gateway has been chosen. With `PAYMENT_MODE=simulated` our own checkout page completes the purchase; otherwise buying is switched off.
- **Google login is not built.** `POST /auth/google` is in the contract (marked "not implemented yet" in `swagger.json` since contract 1.4.5), but the backend has no route for it.
- **Demo email verification.** The `AUTO_VERIFY_EMAIL` demo flag verifies new accounts at registration and grants welcome points when eligible. Production also requires `ALLOW_AUTO_VERIFY_IN_PRODUCTION=true` to enable that flag. Use SMTP for email verification and password reset in production.
- **Rate limiters live in memory.** They are correct for one instance. With several instances they must move to a shared store.
- **Error messages are English.** Clients translate by the stable `code`.
