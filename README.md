# Mahara bi Mahara (Skill Loop): API

Backend of a skill-exchange platform. Members offer skills as services (a live session or a deliverable), book each other, and pay with **points** instead of money. The API covers accounts, services and bookings, a points wallet, disputes, reviews, point purchases and verified badges.

**Stack:** NestJS 12 (ESM) · TypeScript · PostgreSQL 17 + TypeORM · Zod validation · Vitest · oxlint · Docker.

| | |
|---|---|
| API base URL | `http://localhost:3000/api/v1` |
| API contract | `openapi.yaml` (shared with the frontend) |
| Business rules | the SRS (rule ids like `AUTH-04`, `WAL-R4` appear in code comments) |

## Project documents

| # | Document | What it shows |
|---|---|---|
| 1 | [Project overview](docs/PROJECT_OVERVIEW.md) | Goal, main features, architecture, components, database, technology |
| 2 | [System design](docs/system-design.svg) | Components of the system and how they communicate |
| 3 | [swagger.json](docs/swagger.json) | OpenAPI 3.0 documentation of the API (also served at `/api/docs` outside production) |
| 4 | [Database design (ERD)](docs/database/erd.svg) | All 20 application tables, columns and foreign keys, drawn from the migrated schema |
| 5 | [Testing](docs/testing/README.md) | Test types, scope and latest results. Tests are in [`test/`](test) and `src/**/*.spec.ts` |
| 6 | [CI/CD](docs/CI-CD.md) | The CI checks, the Docker build, image publishing and the release steps |
| 7 | [Performance optimization](docs/PERFORMANCE.md) | Performance work that is in the code, and what is not done yet |
| 8 | [Roles and permissions](docs/roles-permissions.md) ([diagram](docs/roles-permissions.svg)) | USER/ADMIN grants, global guards and service-level ownership |
| 9 | [AI tools](docs/AI_TOOLS.md) | AI tools used during development and how their output was checked |

Source code: [`src/`](src) (one folder per module), tests: [`test/`](test), pipelines: [`.github/workflows/`](.github/workflows).

---

## 1. Quick start

You need **Node.js 24**, **npm** and **Docker** (for PostgreSQL and a fake mail inbox).

```bash
# 1. dependencies
npm install

# 2. PostgreSQL (port 5432) and Mailpit (SMTP 1025, inbox http://localhost:8025)
docker compose up -d

# 3. configuration
cp .env.example .env          # Windows PowerShell: Copy-Item .env.example .env
#    then edit .env: at least set JWT_SECRET (see section 2)

# 4. create the tables and the reference data
npm run migration:run

# 5. create your first admin (see section 5)
#    bash:        ADMIN_EMAIL=you@example.com ADMIN_PASSWORD='a-long-password' npm run seed:admin
#    PowerShell:  $env:ADMIN_EMAIL="you@example.com"; $env:ADMIN_PASSWORD="a-long-password"; npm run seed:admin

# 6. (optional) Arabic demo data to click through: members, services, bookings (section 5.2)
#    bash:        SEED_DEMO_CONFIRM=yes npm run seed:demo
#    PowerShell:  $env:SEED_DEMO_CONFIRM="yes"; npm run seed:demo

# 7. run with auto-reload
npm run start:dev
```

Check liveness at `GET http://localhost:3000/api/v1/health` and database readiness at `GET http://localhost:3000/api/v1/health/ready`. Each returns `{"status":"ok"}` when its check passes.

If you already have PostgreSQL installed locally on port 5432, either stop it or start only Mailpit (`docker compose up -d mailpit`) and put your own connection string in `DATABASE_URL`.

---

## 2. Environment variables

Variables are validated at startup (`src/config/env.validation.ts`). A missing or malformed value stops the app with a clear message before it serves anything. Production reads real environment variables; `.env` is only for development.

| Variable | Default | Notes |
|---|---|---|
| `NODE_ENV` | `development` | `development`, `test` or `production`. Production turns on extra checks (below). |
| `PORT` | `3000` | |
| `DATABASE_URL` | required | `postgres://user:pass@host:5432/dbname` |
| `JWT_SECRET` | required | At least 32 bytes. Generate: `openssl rand -base64 32`. Changing it invalidates every access token (15 min), but refresh tokens keep working. |
| `APP_URL` | `http://localhost:5173` | The **frontend's** public URL. Used in email links, payment returns, and as the **only allowed CORS origin**. No trailing slash needed. |
| `API_URL` | `http://localhost:3000` | This API's public URL (used for file links and the fake checkout page). |
| `TRUST_PROXY_HOPS` | `0` | Number of reverse proxies in front of the API. See [section 9.4](#94-reverse-proxy-and-client-ips). |
| `REGISTER_LIMIT_PER_HOUR` | `10` | Registrations allowed per IP per hour. The e2e tests set it to 1000. |
| `MAIL_FROM` | `Mahara bi Mahara <no-reply@localhost>` | |
| `MAIL_HOST` | empty | Blank logs messages in development and disables outgoing mail in production. For local SMTP use Mailpit. |
| `MAIL_PORT` | `1025` | |
| `MAIL_USER`, `MAIL_PASSWORD` | empty | Leave empty for Mailpit. |
| `MAIL_TIME_ZONE` | `UTC` | IANA zone for dates written inside emails (for example `Asia/Amman`). The API itself always uses UTC. |
| `PAYMENT_MODE` | `disabled` | `disabled`: no gateway, buying fails closed. `simulated`: our own checkout page with Pay and Fail buttons, **no real money**; allowed in production for the demo. |
| `PAYMENT_WEBHOOK_SECRET` | empty | Required when `PAYMENT_MODE=simulated`. At least 16 characters, at least 32 in production (`openssl rand -base64 32`). |
| `AUTO_VERIFY_EMAIL` | `false` | **Temporary demo setting.** `true` marks every new member's email as verified at registration (no verification email; the welcome points are given at once; a phone is still required). Works in production too, and the startup log warns while it is on. Only for a server without SMTP: **set it back to `false` as soon as real SMTP works** (section 9.6). |
| `STORAGE_LOCAL_ROOT` | `./storage` | Private folder for uploaded files (dispute screenshots). Keep it outside the code. |
| `STORAGE_SIGNING_KEY` | empty | Signs file links. **Required in production** (at least 32 characters). In development a random key is used per start, so old links stop working after a restart. |

`ADMIN_EMAIL` and `ADMIN_PASSWORD` are not app settings. Only `npm run seed:admin` reads them (section 5).

---

## 3. Scripts

| Command | What it does |
|---|---|
| `npm run start:dev` | Run with auto-reload |
| `npm run build` | Compile to `dist/` |
| `npm run start:prod` | Run the compiled build (`node dist/main`) |
| `npm run lint` | oxlint with type-aware rules |
| `npm run format` | Prettier on `src/` and `test/` |
| `npm test` | Unit tests |
| `npm run test:e2e` | End-to-end tests against the `_test` database (section 6) |
| `npm run test:cov` | Unit tests with coverage |
| `npm run migration:run` | Build, then apply pending migrations |
| `npm run migration:generate -- src/database/migrations/Name` | Build, then write a migration from entity changes |
| `npm run migration:revert` / `migration:show` | Undo the last migration / list them |
| `npm run seed:admin` | Create or promote the first admin (section 5.1) |
| `npm run seed:demo` | Add Arabic demo data: members, services, bookings (section 5.2, development only) |
| `npm run seed:demo-server` | **Demo server only:** demo members, services, bookings, payments and admin decisions in every state (section 5.3) |
| `npm run seed:demo-booking-history` | **Demo server only:** historical bookings for the admin dashboard after the demo-server seed |
| `npm run typeorm -- <command>` | The raw TypeORM CLI on the compiled build (used in production) |

Before opening a pull request: `npm run build && npm run lint && npm test && npm run test:e2e`.

---

## 4. Database and migrations

**The app never changes the schema when it starts.** Apply migrations as a separate step, once per release.

```bash
# development: builds, then applies what is pending
npm run migration:run

# production: from the new build, before starting the new version
npm run typeorm -- migration:run
```

Rules for adding a migration:

1. Change the entity, then run `npm run migration:generate -- src/database/migrations/ShortName`. Review the SQL it wrote.
2. **The class name must not end in a digit.** The file name carries a timestamp and the registry test reads the trailing digits of the class name, so `SyncSpecV13` becomes `SyncSpecV131795979335650` and the test fails. End the name in a letter (`GiftGrantsSync`).
3. Add the class to `src/database/migrations/index.ts`. `index.spec.ts` fails if a migration file is not registered, or the order is wrong.
4. Foreign keys that the entities declare as plain `uuid` columns are added by hand in the migration.
5. Never edit a migration that has already run on another machine; add a new one.

Reference data is created by migrations, so `migration:run` is also the seed for it: **categories, settings** (such as `welcome_points`, `gifts.first_service_points`, `gifts.verified_badge_points`) and **point packages**. Admins can change settings later; do not hard-code those numbers.

---

## 5. Seeding

Reference data (categories, settings, point packages) comes from migrations (section 4). Two scripts add the rest: the first admin, and, for development only, demo data.

### 5.1 The first admin

There is no admin sign-up in the API. The first admin is created with a script that reads two variables.

```bash
# bash
ADMIN_EMAIL=you@example.com ADMIN_PASSWORD='a-long-password' npm run seed:admin

# PowerShell
$env:ADMIN_EMAIL="you@example.com"; $env:ADMIN_PASSWORD="a-long-password"; npm run seed:admin
```

What it does:

- Needs `ADMIN_EMAIL` and an `ADMIN_PASSWORD` of **at least 12 characters**; otherwise it refuses to run.
- **Creates** the account, or, if the email is already registered, **promotes** it: role `ADMIN`, the password is replaced by the one you gave, and the email is marked verified.
- It is safe to run again. That is also how you reset an admin password or promote a test account.
- An admin created this way has no phone number. Admin routes only need the `ADMIN` role, but routes that need an activated member (creating services, booking) also need a verified email **and** a phone, so add a phone if the admin should use those.
- It uses `DATABASE_URL` from `.env` or the environment, and prints `Admin ready: <email>` when done.

Notes:

- **Pass the credentials on the command line; do not keep them in `.env` or `.env.example`.** If you do put them in `.env`, delete them after seeding.
- In production run it from the built image (section 9.2). It does not need the source code, only the compiled `dist/`.
- Promoting by SQL also works (`UPDATE users SET role = 'ADMIN' WHERE email = '...'`), and the new role applies on the very next request because the member is read from the database each time.

### 5.2 Demo data (development only)

Fills a development database with Arabic demo data, so you can click through the app without creating everything by hand. Run `npm run migration:run` first: the script needs the categories and settings the migrations create.

```bash
# bash
SEED_DEMO_CONFIRM=yes npm run seed:demo

# PowerShell
$env:SEED_DEMO_CONFIRM="yes"; npm run seed:demo
```

What it creates (all names, bios, cities, titles and descriptions are in Arabic):

| What | Details |
|---|---|
| Admin | `demo.admin@example.com` |
| 8 verified members | each has a phone, the welcome gift and 500 test points |
| 1 member with an unverified email | `demo.unverified@example.com` (has a phone; no gift, no points, no services) |
| 11 services | across the categories, mixed sessions and deliverables, one paused; every price comes from the app's own price quote |
| 9 bookings | pending, accepted and scheduled, declined, cancelled, delivered, 3 completed with a review, and 1 disputed |

Every demo account uses the password `Demo12345`. The script prints all the logins when it finishes.

How it works and what protects you:

- It calls the app's own services (wallet, pricing, bookings, reviews, disputes), so balances, the wallet ledger and all rules are the real ones.
- It refuses to run with `NODE_ENV=production`, and it refuses a database whose name ends in `_test` (the e2e tests empty that one).
- It will not run without `SEED_DEMO_CONFIRM=yes`, and it prints the name of the database it writes to.
- It sends no email while it runs, so Mailpit is not needed.
- It is safe to run twice: when the demo members already exist it stops without changing anything. To start from scratch, recreate the database and run the migrations again.
- Each booking scenario runs on its own. If one fails you see a `FAIL` line with the reason, the others still run, and the exit code is 1.

To change the data, edit `src/database/seed-demo.data.ts`. Add `verified: false` to a member to make one with an unverified email. `npm test` checks that data against the real validation rules, so a typo fails the tests instead of the seed. To test the verify-by-email flow itself, register through the API with Mailpit running.

### 5.3 Demo data on the demo server

For presenting the system on the demo server before there are real users, and for the frontend team to try every screen there: 10 demo members with services, bookings, payments, disputes, reviews and admin decisions **in every state**, so each screen has something to show.

```bash
# after the migrations and seed-admin (it needs an admin)
DEMO_SERVER_SEED_CONFIRM=yes npm run seed:demo-server

# demo server, from the image
docker run --rm --env-file .env.production -e DEMO_SERVER_SEED_CONFIRM=yes \
  skill-loop-api node dist/database/seed-demo-server.js
```

- **Every demo account has the same public password, `Demo12345`**, and an email ending in `@demo.skillloop.test`. The script prints the accounts and what each one shows. **Never run it on a server with real users** (section 9.6).
- It refuses to run without `DEMO_SERVER_SEED_CONFIRM=yes`, without an admin, or when demo accounts already exist (then it changes nothing). To start over: empty the database, run the migrations, `seed-admin`, then `seed-demo-server`.
- It uses the app's own services, as if the members and the admin had clicked, so balances, holds, the wallet ledger, ratings and the admin log are consistent. The admin decisions are made by the oldest active admin.
- It sends no email: it forces `MAIL_HOST` empty for its own run, so even with SMTP configured, nothing leaves.
- It does not depend on `AUTO_VERIFY_EMAIL`: the data is the same either way. Payments need `PAYMENT_MODE=simulated`; otherwise they are skipped and the script says so.
- It runs without the scheduler: states that need time to pass (an expired request, an auto-completed delivery, an expired payment) get their dates moved, then the script calls the jobs itself, in order.
- The states that wait for someone (pending requests, deliveries to confirm, the pending payment) stay open for **14 days**; after that the normal jobs move them on. Re-seed for a later presentation.
- Not included: profile photos and dispute images.
- The content is in `src/database/demo/demo-content.ts`.
- How it differs from `seed:demo` (5.2, local development): it runs with `NODE_ENV=production` (as in the image), creates **no admin** (a public-password admin on a public server would let anyone in), and covers every module and state, payments included.

### 5.4 Booking history for the demo dashboard

After the normal demo-server seed, run this once against the dedicated demo database using a published image that includes `seed-demo-booking-history.js`:

```bash
IMAGE='ghcr.io/moussabalhussien2614/skill-loop:sha-<full-release-commit>'
DEMO_DB='<database-name-from-the-demo-DATABASE_URL>'
docker run --rm --env-file .env.production \
  --network '<backend-network>' \
  -e DEMO_BOOKING_HISTORY_CONFIRM=yes \
  -e DEMO_BOOKING_HISTORY_DATABASE="$DEMO_DB" \
  "$IMAGE" node dist/database/seed-demo-booking-history.js
```

Use the demo deployment's env file and omit `--network` if the database is reachable on Docker's default network. The script verifies the connected database name, the normal demo accounts, the two participants, and their service and wallet fixtures before inserting data. It adds one cancelled and one completed booking, their events, and balanced wallet entries without changing the existing wallet balances. The initial run creates two bookings. Later runs create zero.

Refresh `/admin` as an admin. **الحجوزات الجديدة** and **نسبة الإتمام** should show charts with a 30-day comparison. The fixture dates remain fixed after the first run, so the booking-count comparison eventually moves past them.

---

## 6. Tests

```bash
npm test             # unit tests: no database needed
npm run test:e2e     # end-to-end: needs PostgreSQL and a test database
```

**E2E setup (once):**

```bash
docker compose exec postgres psql -U skillloop -d postgres -c "CREATE DATABASE skill_loop_test;"
cp .env.test.example .env.test       # then set DATABASE_URL to .../skill_loop_test
```
`.env.test.example` ships with `USER:PASSWORD` placeholders. With the compose database, use `postgres://skillloop:skillloop@localhost:5432/skill_loop_test`.

Things to know:

- **The e2e tests empty the tables of their database.** `test/global-setup.ts` refuses to run unless the database name ends in `_test`. Never point it at your development database.
- It applies pending migrations to the test database before the tests run, so you do not have to.
- E2E files run one at a time (they share one database).
- Tests use an in-memory mail inbox (`test/helpers/memory-mail.ts`) so they can read the verification and reset links, and a cheaper password hash cost to run fast.
- Unique emails and phone numbers per test avoid collisions; do not rely on a clean database inside a file.
- When a task does not say how to test, cover the behavior you change with focused tests rather than a broad e2e suite.

---

## 7. Project structure

```
src/
  main.ts            starts the app (rawBody on: the payment webhook needs the exact bytes)
  app.setup.ts       global setup: /api/v1 prefix, validation pipe, error filter, CORS, proxy
  config/            environment validation
  core/              global modules (config, database, scheduler; a variant without the scheduler for scripts)
  common/            error filter, AppException, rate limiter, language, pagination
  database/          data source, entities list, migrations, seed-admin, seed-demo and seed-demo-server scripts (demo/: the demo server data)
  auth/              register, login, tokens, password recovery, guards
  users/ admin-users/  member accounts and admin member management
  categories/ pricing/ matching/   skill categories, price quotes, matches between members
  services/ bookings/ disputes/ reviews/   the exchange itself
  wallet/ payments/ verification/  points, gifts, point purchases, verified badges
  settings/          values admins can change (stored in the settings table)
  mail/              email transport, templates (ar/en) and the mail service
  storage/           private file storage and signed file links
test/                e2e tests and helpers
```

Conventions:

- **ESM project:** relative imports end in `.js`; there is no `__dirname` (use `import.meta.dirname`).
- **Validation uses Zod** with `@Body({ schema })` from `StandardSchemaValidationPipe`. Schemas are strict: unknown fields are rejected.
- Request bodies and the API use `camelCase`; database columns use `snake_case`.
- Points are always integers.
- Money-like changes (points, gifts, purchases) run inside the caller's database transaction, so a gift and the action that earned it are saved together.

---

## 8. API conventions

**Prefix and format.** Everything lives under `/api/v1`. Errors always look like:

```json
{ "error": { "code": "EMAIL_TAKEN", "message": "...", "details": [{ "field": "email", "message": "..." }] } }
```
`details` appears only for validation errors (`VALIDATION_ERROR`). Messages are English for now; the `code` is the stable part.

**Authentication and authorization are on by default.** Add `@Permissions()` from `src/auth/authorization.decorators.ts` to a protected endpoint. Explicitly public endpoints use `@Public()` from the same file.

**Guards and the current member.**

```typescript
@Post()
@Permissions(Permission.SERVICE_CREATE)
@RequireVerified()                                   // verified email AND a phone
create(@CurrentAuthUser() user: AuthUser) { ... }    // { id, role, emailVerified, phone }
```
Each declared permission must be granted. A missing grant is `403 FORBIDDEN`. The verification check returns `EMAIL_NOT_VERIFIED` or `PHONE_REQUIRED`, also with status 403. Services that re-check verification inside a transaction use `assertVerifiedMember`. See [RBAC.md](RBAC.md) for role grants and record ownership.

**Two different 401 codes.** `UNAUTHENTICATED` = no token was sent. `INVALID_TOKEN` = the token is expired or bad (the frontend refreshes once and retries).

**Rate limits.** A `429 RATE_LIMITED` carries a `Retry-After` header in seconds. CORS exposes it to the browser. Limiters are in memory (see section 9.5).

**Throwing errors.** Use `new AppException(status, 'CODE', 'Message')`. The code must exist in the OpenAPI error table.

---

## 9. Deployment

### 9.1 What you need

- A PostgreSQL 17 database (managed, or your own with backups).
- A reverse proxy that terminates HTTPS (nginx, Caddy, a cloud load balancer).
- An SMTP account for real email.
- A persistent folder for uploaded files (section 9.3).

### 9.2 Docker

The `Dockerfile` builds in two stages (compile, then production packages only) and runs `node dist/main.js` as the `node` user on port 3000.

Use the [GitHub release runbook](docs/CI-CD.md#3-production-release) for published images. The example below builds and runs a local image.

```bash
docker build -t skill-loop-api .
```

**Each release, in this order:**

```bash
# 1. migrations, from the new image, BEFORE starting the new version
docker run --rm --env-file .env.production skill-loop-api npm run typeorm -- migration:run

# 2. first release only: create the admin
docker run --rm --env-file .env.production \
  -e ADMIN_EMAIL=you@example.com -e ADMIN_PASSWORD='a-long-password' \
  skill-loop-api node dist/database/seed-admin.js

# 2b. DEMO server only, once: demo data (section 5.3). Never with real users.
docker run --rm --env-file .env.production -e DEMO_SERVER_SEED_CONFIRM=yes \
  skill-loop-api node dist/database/seed-demo-server.js

# 3. start (or replace) the app
docker run -d --name skill-loop-api -p 3000:3000 --env-file .env.production \
  -e STORAGE_LOCAL_ROOT=/data/storage -v skill_loop_storage:/data/storage \
  skill-loop-api
```

Migrations must be backward compatible with the version that is still running while you switch over, or you need a short maintenance window.

### 9.3 Uploaded files

Files are stored on local disk (`STORAGE_LOCAL_ROOT`), outside the web root and served only through signed links.

- **Mount a persistent volume.** A container's own disk is lost on every redeploy, which would delete every uploaded screenshot.
- **The folder must be writable by the `node` user.** The app creates the folder at startup and fails to start if it cannot. `/app` is owned by root, so the `Dockerfile` prepares the default folder before `USER node`:
  ```dockerfile
  RUN mkdir -p /app/storage && chown node:node /app/storage
  ```
  Keep `STORAGE_LOCAL_ROOT` unset (or `./storage`) and mount a named volume at `/app/storage`; the volume inherits that ownership the first time it is created. If you point `STORAGE_LOCAL_ROOT` elsewhere, that folder must also be writable by `node`.
- **One instance, or one shared disk.** Local storage cannot be shared between separate servers. To run several instances you need a shared volume or an S3-style storage class (the storage module is built so another class can replace `LocalStorageService` without touching other modules).
- **Set the same `STORAGE_SIGNING_KEY` on every instance and keep it stable.** Changing it makes every existing file link stop working.
- Back up the volume together with the database.

### 9.4 Reverse proxy and client IPs

**This is the setting most likely to break production quietly.** Behind a proxy the API sees the proxy's address as the client, so the rate limiters (login, register, forgot-password) treat the whole world as one visitor:

- registration is capped for the entire site (`REGISTER_LIMIT_PER_HOUR` for everyone);
- anyone can lock any member out of login for 15 minutes with five wrong passwords;
- anyone can use up a member's reset-request quota.

Development and tests do not show it, because every request there comes from `127.0.0.1`.

**Setup:**

1. Set `TRUST_PROXY_HOPS` to the exact number of proxies in front of the API: `1` for one nginx or one load balancer, `2` for Cloudflare in front of nginx. It is a number, not `true`: a plain `true` trusts a client-supplied header and lets anyone fake their IP.
   - Too low: every client looks like the proxy (the problem above).
   - Too high: a client can invent its own IP with an `X-Forwarded-For` header and dodge every limit.
2. Make the first proxy **overwrite** the header with the real connecting address instead of appending to what the client sent. nginx:
   ```nginx
   server {
     listen 443 ssl;
     server_name api.example.com;
     client_max_body_size 10m;                      # dispute screenshots are uploaded

     location / {
       proxy_pass http://127.0.0.1:3000;
       proxy_set_header Host $host;
       proxy_set_header X-Forwarded-For $remote_addr;
       proxy_set_header X-Forwarded-Proto $scheme;
     }
   }
   ```
3. **Never set `TRUST_PROXY_HOPS` above 0 when the API is reachable directly from the internet.**
4. After deploying, the log says `Trusting N proxy hop(s) for client IPs`. Check it once: send wrong logins from two different networks and confirm they are counted separately.

Do not rewrite or compress request bodies at the proxy for `POST /api/v1/payments/webhook`: its signature is checked on the exact bytes.

### 9.5 Running more than one instance

| Part | Safe with several instances? |
|---|---|
| Background jobs (section 10) | Yes. They are written to be safe when several instances run them at once (idempotent updates, row locking, status re-checks). |
| Rate limiters (login, register, forgot-password) | **No.** Counters live in each process's memory, so the real limit is multiplied by the number of instances and resets on restart. Move them to Redis or a table before scaling out. |
| File storage | Only with a shared volume or another storage class (section 9.3). |
| Everything else | Yes. Sessions are in the database. |

### 9.6 Production checklist

- [ ] `NODE_ENV=production` (the Dockerfile sets it)
- [ ] `DATABASE_URL` points at the production database; backups are scheduled
- [ ] `JWT_SECRET` and `STORAGE_SIGNING_KEY` are long random values, stored as secrets and not in the repository
- [ ] `APP_URL` is the real frontend URL (it is also the only allowed CORS origin) and `API_URL` the real API URL, both `https://`
- [ ] `MAIL_HOST`, `MAIL_PORT`, `MAIL_USER`, `MAIL_PASSWORD`, `MAIL_FROM` are a real SMTP account, `MAIL_TIME_ZONE` is set
- [ ] `TRUST_PROXY_HOPS` matches the number of proxies (section 9.4)
- [ ] `AUTO_VERIFY_EMAIL=false` once `MAIL_*` is a real SMTP account. `true` is only the temporary demo setting for a server without SMTP (the startup log says "Email verification is OFF"); accounts created while it was on stay verified without a confirmed email
- [ ] `PAYMENT_MODE` is what you mean: `simulated` for the demo (with a 32+ character `PAYMENT_WEBHOOK_SECRET`; the startup log warns that payments are simulated), `disabled` otherwise
- [ ] The storage folder is a persistent volume writable by the `node` user (section 9.3)
- [ ] Migrations ran before the new version started; the first admin exists
- [ ] The ADMIN_* variables are not left in any environment file
- [ ] Before real users: empty the database, run the migrations, then seed-admin; never run seed-demo or seed-demo-server there (their accounts share a public password)

### 9.7 Not ready for production yet

- **Buying points does not work in production.** No real payment gateway has been chosen. Without one, checkout fails on purpose and every webhook is refused ("fail closed"). Only the development fake gateway can complete a purchase.
- **Error messages are English only.** Clients translate by `code`.
- **Google login is not built** (`AUTH-06`, `AUTH-07`).
- **There is no health-check endpoint.** `GET /api/v1` answers `200` and can be used until a real one exists.
- **No error tracking or metrics yet.** `npx @nestjs/observe link` adds NestJS Observe if you want it.

---

## 10. Background jobs

Scheduled with `@nestjs/schedule`, started with the app. A failed run is logged and the next run tries again.

| Job | When | What |
|---|---|---|
| `expire-pending-bookings` | every 5 min | Expires bookings the provider never answered |
| `auto-complete-bookings` | every 5 min | Completes delivered bookings the receiver never confirmed |
| `session-reminders` | every 5 min | Sends session reminders |
| `expire-pending-payments` | every 5 min | Expires unpaid point purchases |
| `purge-expired-auth-tokens` | daily 03:00 | Deletes refresh and email tokens a week after they expired |

---

## 11. Development tools

**Email.** With `MAIL_HOST=localhost`, every email lands in Mailpit at http://localhost:8025 (verification and reset links, booking mails). With `MAIL_HOST` empty, emails are printed in the console instead. Sending never fails a request: if mail is down the error is logged.

**Simulated payments.** To try buying points end to end without a real gateway, set in `.env`:
```
PAYMENT_MODE=simulated
PAYMENT_WEBHOOK_SECRET=at-least-16-characters
```
Then start a purchase: `checkoutUrl` opens `API_URL/api/v1/payments/simulated-checkout/{reference}`, a page that says in Arabic and English that no real money is charged, with Pay and Fail buttons. They work only while the payment is PENDING and not expired (`409 INVALID_STATE_TRANSITION` otherwise). Receipts and failure emails say the payment was simulated. The demo server runs this mode too, with a 32+ character secret.

**Reset the development database.** `docker compose down -v` deletes the volume (all data), then `docker compose up -d` and `npm run migration:run` again.

---

## 12. Troubleshooting

| Problem | Cause and fix |
|---|---|
| `port is already allocated` on 5432 | A local PostgreSQL is running. Stop it, or run only `docker compose up -d mailpit` and use your own `DATABASE_URL`. |
| App stops at startup with an env error | Read the message: usually `JWT_SECRET` shorter than 32 bytes, or a missing `DATABASE_URL`. |
| A new public endpoint answers `401` | Add `@Public()`; every route needs login by default. |
| `403 EMAIL_NOT_VERIFIED` / `PHONE_REQUIRED` while testing | The member needs a verified email and a phone. Open the link in Mailpit, or run `UPDATE users SET email_verified_at = now() WHERE email = '...'`. |
| E2E: "Refusing to run ... must end in _test" | `.env.test` is missing or points at the wrong database. Section 6. |
| E2E: `429` on register | Your `.env.test` lacks `REGISTER_LIMIT_PER_HOUR=1000`. |
| Registry test fails after adding a migration | The class is not in `migrations/index.ts`, or its name ends in a digit (section 4). |
| Tests time out (5 or 10 s) on a slow machine | The suite is starved while many files load at once. Run `npx vitest run --maxWorkers=2`, or raise `testTimeout` and `hookTimeout` in `vitest.config.ts`. On Windows, exclude the project folder from antivirus scanning. |
| Emails do not arrive | Is Mailpit up (`docker compose ps`)? Is `MAIL_HOST=localhost`? Look at http://localhost:8025. |
| `seed:demo`: "Run again with SEED_DEMO_CONFIRM=yes" | It is a safety check. Set the variable (section 5.2). |
| `seed:demo` prints `FAIL` lines | One scenario failed, the rest were seeded. Read the reason after `FAIL`; usually the migrations have not run (a category is missing). |
| Uploaded files return an invalid link after a restart | `STORAGE_SIGNING_KEY` is not set, so a random key is used per start. Set a fixed key. |
| In production everyone gets `429` on login or register | `TRUST_PROXY_HOPS` is 0 behind a proxy. Section 9.4. |
| In production the container exits with a permission error | The storage folder is not writable by the `node` user. Section 9.3. |

---

## 13. Working on the project

- Branches: `type/short-description` (`feat/`, `fix/`, `chore/`, `docs/`, `test/`), merged by pull request with a review from your partner.
- Commits: [Conventional Commits](https://www.conventionalcommits.org/), for example `feat(auth): add logout endpoint`.
- Before a pull request: build, lint, unit tests and e2e tests all green.
- When behavior changes, update the doc next to it (`docs/roles-permissions.md` for auth and permissions, `docs/openapi/openapi.yaml` and `docs/swagger.json` for the API) in the same pull request.
- The official NestJS documentation index for this version is https://docs.nestjs.com/llms.txt. Check the first-party packages (`@nestjs/authentication`, `@nestjs/schedule`, and others) before adding another library.
