# CI/CD pipeline

The backend uses **GitHub Actions** with two workflows:

- **CI** (`.github/workflows/ci.yml`) checks every change before it can merge.
- **CD** (`.github/workflows/docker-image.yml`) builds and publishes the Docker image when `main` changes.

The server runs that image.

```
feature branch ──PR──► dev ──PR──► main ──push──► docker-image.yml ──► GHCR ──► server
   (work)        CI "check"   CI "check"           build + push        :main      pulls :main,
                 required     required                                 :sha-xxx   runs migrations
```

## 1. Branches and rules

| Branch | Purpose | How code gets in |
|---|---|---|
| `feature/*`, `fix/*`, `chore/*`, `docs/*` | One piece of work | Commits by the developer |
| `dev` | Integration: everything finished and reviewed | Pull request from a work branch |
| `main` | Production: what the server runs | Pull request from `dev` (a release) |

`main` and `dev` have **GitHub rulesets** that require the CI job **`check`** to pass. A pull request cannot be merged while `check` is red or still running.

Use **Create a merge commit** for a `dev` → `main` release so Git records the shared history. If a release merge needs reconciliation, merge `main` into a branch based on `dev`, resolve the merge there, and bring it back into `dev` with a merge commit before releasing.

## 2. CI: `ci.yml`, job `check`

**Triggers:**

- every pull request into `dev` or `main`
- every push to `dev`

A newer push cancels the older run on the same branch (`concurrency`).

**Runner:** `ubuntu-latest`, Node 24 with the npm cache, 20-minute timeout, `contents: read` permission only.

**Database:** a `postgres:17` service container with a `pg_isready` health check. The database is named `skill_loop_test`; the e2e setup refuses any database whose name does not end in `_test`.

**Steps, in order.** The first failure stops the job and marks the PR red.

| # | Step | Command | What it catches |
|---|---|---|---|
| 1 | Install | `npm ci` | Lockfile drift; installs exactly `package-lock.json` |
| 2 | Lint | `npm run lint` | oxlint with type information, over `src/` and `test/` |
| 3 | Build | `npm run build` | TypeScript errors (the same compile the Docker image uses) |
| 4 | Unit tests | `npm test` | 305 Vitest tests, no database |
| 5 | Migrations | `npm run migration:run` | Every migration applies cleanly to an empty PostgreSQL |
| 6 | E2E tests | `npm run test:e2e` | 399 tests against the real app and the migrated database |

**Secrets:** none. Every value in the workflow is a fake, CI-only setting:

- `DATABASE_URL`, `JWT_SECRET`, `STORAGE_SIGNING_KEY`
- `APP_URL`, `API_URL`
- `PAYMENT_MODE=disabled`, `MAIL_TIME_ZONE=UTC`, `REGISTER_LIMIT_PER_HOUR=1000`
- a temporary `STORAGE_LOCAL_ROOT`

No production secret is ever available to a pull request.

Test details and the latest results: [testing/README.md](testing/README.md).

## 3. Build: `Dockerfile`

A two-stage build on `node:24-alpine`:

1. **build stage:**
   - `npm ci`
   - `npm run build` (TypeScript → `dist/`)
   - `npm prune --omit=dev` (drops the dev packages)

   The lockfile is copied first, so the install layer is reused until dependencies change.
2. **runtime stage:**
   - copies only `package.json`, the production `node_modules` and `dist/`
   - sets `NODE_ENV=production`
   - creates `/app/storage` for uploads
   - runs as the non-root `node` user with `CMD ["node", "dist/main.js"]` on port 3000

`.dockerignore` keeps `.env`, `.git`, tests and docs out of the image.

## 4. CD: `docker-image.yml`, job `publish`

**Triggers:** a push to `main` (that is, a merged release PR), or by hand from the Actions tab (`workflow_dispatch`).

**Permissions:** `contents: read`, `packages: write`. It logs in to GitHub Container Registry with the built-in `GITHUB_TOKEN`, so no stored password is used.

**Steps:**

1. Checkout.
2. `docker build` with OCI labels (source repository and commit).
3. `docker push` with two tags:
   - `ghcr.io/<owner>/skill-loop:main` moves with every release; the server follows it.
   - `ghcr.io/<owner>/skill-loop:sha-<7 chars>` never moves; pin the server to it to roll back.

The workflow **never connects to the server**. The server checks GHCR for a new `:main` image and restarts on it.

## 5. Deployment (release runbook)

1. **CI is green** on the PR `dev` → `main` (required by the ruleset).
2. **The server's env file is ready.** The app validates its environment with Zod at startup and refuses to start if something is missing. The values are:
   - `DATABASE_URL`, `JWT_SECRET` (32+ bytes), `STORAGE_SIGNING_KEY`
   - `APP_URL` (also the only CORS origin), `API_URL`
   - `MAIL_*`, `TRUST_PROXY_HOPS`
   - `PAYMENT_MODE` (+ `PAYMENT_WEBHOOK_SECRET` when it is `simulated`)

   They live only on the server, never in the repository.
3. **Merge** `dev` → `main`. The `docker-image.yml` run publishes the new image.
4. **Run migrations from the new image** before it serves traffic. The app never migrates on startup, because several instances would race:
   ```bash
   docker run --rm --env-file .env.production ghcr.io/<owner>/skill-loop:main npm run typeorm -- migration:run
   ```
   On the first release only, create the first admin with `node dist/database/seed-admin.js` (it takes `ADMIN_EMAIL` and `ADMIN_PASSWORD`).
5. **Start the new image**, with the persistent volume mounted at `/app/storage`.
6. **Check:** `GET /api/v1/health` answers `200`, and the log shows no configuration errors.

## 6. Rollback

| Problem | Action |
|---|---|
| Bad release | Point the server at the previous `:sha-<commit>` tag, or revert the merge on `main` (a new image is built) |
| Bad migration | `npm run typeorm -- migration:revert` from the image; each run undoes one migration. Take a database backup before step 4 |

## 7. Running the CI steps locally

```bash
npm ci
npm run lint
npm run build
npm test
npm run migration:run    # against a *_test database
npm run test:e2e
```

`docker compose up -d` starts PostgreSQL 17 and Mailpit (a local SMTP inbox at http://localhost:8025) for development.

## 8. Known gaps

- `docker-image.yml` does not wait for `check` itself. It relies on the ruleset: only a PR with a green `check` can reach `main`.
- Migrations are a manual release step (step 4), not part of the workflow.
- There is no staging environment. `dev` is tested in CI, and `main` is the demo/production server.
