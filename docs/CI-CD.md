# CI/CD pipeline

The backend uses GitHub Actions. Changes reach production through a PR into `dev`, then a release PR from `dev` into `main`.

## 1. Required checks

Both branches require the `check` status. Use **Create a merge commit** for releases so Git keeps the shared history. If a release conflicts, merge `main` into a temporary branch based on `dev`, resolve the conflict there, and bring that branch back into `dev` with a merge commit.

[ci.yml](../.github/workflows/ci.yml) runs on PRs into `dev` or `main` and on pushes to either branch. Jobs use Node 24, the npm download cache, and `npm ci` with `package-lock.json`.

| Job | Work |
| --- | --- |
| `checks` | Lint, TypeScript build and unit tests |
| `integration` | After `checks` passes, start a PostgreSQL 17 service, apply migrations to an empty `skill_loop_test` database, and run E2E tests |
| `check` | Require successful results from both jobs, including when a prerequisite fails or is skipped |

CI uses disposable credentials and storage. See [Testing](testing/README.md) for the suite and local verification.

## 2. Image publication

[docker-image.yml](../.github/workflows/docker-image.yml) waits for CI to succeed on a trusted push to `main`. It builds the commit tested by CI and publishes `ghcr.io/<owner>/skill-loop:sha-<full-commit-sha>` with an OCI revision label. If that commit is still the tip of `main`, the workflow also points `:main` to the same image. Publication uses the built-in GitHub token.

The multi-stage [Dockerfile](../Dockerfile) installs with the lockfile, compiles the app, prunes dev dependencies, and runs `node dist/main.js` as a non-root user. The runtime starts with `NODE_ENV=production`. Production configuration is supplied on the server.

## 3. Production release

1. Merge the green `dev` → `main` PR and wait for the **Docker image** workflow to publish its SHA tag.
2. The production updater follows `:main`, pulls the image and runs migrations from it before switching the API. It keeps serving the previous release if migrations fail. For a manual release, record the running image digest and confirm a restorable database backup is available before proceeding with the SHA tag below.
3. Pull the published image, resolve its digest, and run migrations once from that image with the production env file. Run the migration container on the API's Docker network if PostgreSQL is reachable through that network. If the migration fails, keep serving the previous release and investigate.

   ```bash
   RELEASE_SHA='replace-with-the-full-commit-sha'
   RELEASE_TAG="ghcr.io/<owner>/skill-loop:sha-${RELEASE_SHA}"
   docker pull "$RELEASE_TAG"
   RELEASE_IMAGE="$(docker image inspect --format '{{index .RepoDigests 0}}' "$RELEASE_TAG")"
   docker run --rm --env-file .env.production "$RELEASE_IMAGE" npm run typeorm -- migration:run
   ```

4. Start that same image digest with the existing production env, network and persistent storage volume at `/app/storage`. Configure traffic routing to wait for readiness. `GET /api/v1/health` checks liveness, and `GET /api/v1/health/ready` checks PostgreSQL. Nest shutdown hooks handle process termination.
5. Verify the running image revision, liveness, readiness and a core read through the production proxy. Use the actual container name and API base URL on the server.

   ```bash
   docker inspect --format '{{ index .Config.Labels "org.opencontainers.image.revision" }}' "$API_CONTAINER"
   curl --fail --max-time 5 "$API_URL/api/v1/health"
   curl --fail --max-time 5 "$API_URL/api/v1/health/ready"
   curl --fail --max-time 5 "$API_URL/api/v1/categories"
   ```

Use backwards-compatible schema changes when old and new processes can overlap. For an incompatible upgrade, coordinate a maintenance window. SMTP-less production demos disable outgoing mail without logging its contents. When SMTP is configured, the transport skips recipients at `@demo.skillloop.test`. Set SMTP before offering verification and password reset by email.

## 4. Rollback

For an application failure, restore service with the previous image digest if it is compatible with the upgraded schema. For a database incompatibility, prefer a reviewed forward fix. Restore from backup only through the recovery plan with an explicit data-loss assessment.

## 5. Running the checks locally

```bash
npm ci
npm run lint
npm run build
npm test
npm run migration:run
npm run test:e2e
```

Use a dedicated database ending in `_test` for the migration and E2E commands above. `docker compose up -d` starts PostgreSQL and Mailpit for development.
