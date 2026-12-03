# Roles and permissions

![Roles and permissions](roles-permissions.svg)

## What is implemented today

**Two roles**, stored in `users.role`:

| Role | Who | How they get it |
|---|---|---|
| `USER` | Every member | Default on registration |
| `ADMIN` | Platform staff | Only the `seed:admin` script (run on the server) creates one or promotes an existing account; no API endpoint can make a member an admin |

The database allows nothing else (`CHECK ("role" IN ('USER', 'ADMIN'))`).

**"Verified member" is a state of a `USER`, not a role:** the email is verified **and** a phone number is added. It is needed to create or edit services, book, buy points and request the verified badge.

### How a request is authorized

Every request goes through these checks, in order:

1. **`@Public()`?** If the route is marked public (from `@nestjs/authentication`), no login is needed. There are 19 such endpoints: browsing, register/login/refresh/reset, health, the payment webhook and signed file links.
   - The **payment webhook** checks an HMAC signature on the raw body instead of a login.
   - **`/files/...` links** check an HMAC-signed, expiring URL.
2. **Global JWT guard** (`src/auth/jwt-auth.provider.ts`). It reads the Bearer access token: 15 minutes, signed with `JWT_SECRET`, `sub` = user id.
   - It **loads the user from PostgreSQL on every request**, so a suspension or a role change takes effect immediately. A token issued before the change can't outlive it.
   - No token → `401 UNAUTHENTICATED`. Expired or invalid token, or the user is no longer `ACTIVE` → `401 INVALID_TOKEN`.
3. **Route guards** (`src/auth/guards/`), applied with decorators:
   - `@RequireAdmin()`: `role === 'ADMIN'`, otherwise `403 FORBIDDEN`. It sits on every admin controller (33 endpoints).
   - `@RequireVerified()`: email verified and phone present, otherwise `403 EMAIL_NOT_VERIFIED` or `403 PHONE_REQUIRED`.
4. **Ownership checks in the services**, inside the database transaction. The row is read, with a lock when it will change, and the service checks that the caller may act on it. Not yours → `403 FORBIDDEN`; unknown or malformed id → `404 NOT_FOUND`.

   | Resource | Rule |
   |---|---|
   | Services | Only the provider edits it or changes its status. Nobody can book their own service (`CANNOT_BOOK_OWN_SERVICE`). |
   | Bookings | Only the two sides can read or act. Each action belongs to one side: the provider accepts, declines, schedules and delivers; the receiver confirms, asks for changes and opens a dispute. |
   | Disputes | The receiver opens it, the provider responds, both can read it. Only an admin resolves it. |
   | Payments | A member reads only their own payments. Points are credited by the signed webhook, once per payment. |
   | Profile | Links, photo and skill categories are always read and changed through the logged-in member's id. |
   | Admin limits | An admin cannot be suspended and cannot adjust their own points. |

5. **Audit:** every admin write (18 action types: categories, suggestions, services, settings, disputes, reviews, badges, point packages, suspensions, point adjustments) is recorded in `admin_actions` with the admin, the target and the changed fields.

The current member is read in controllers with `@CurrentAuthUser()`, which returns `{ id, role, emailVerified, phone }` (`src/auth/auth-user.ts`).

### Who can call what

| Access level | Rule in code | Endpoints |
|---|---|---|
| Anyone | `@Public()` | 19 |
| Member (any logged-in account) | global JWT guard | 36 |
| Verified member | `@RequireVerified()`, or the same check in the service | 5 |
| Admin | `@RequireAdmin()` | 33 |
| **Total implemented** | | **93** |

The full list comes from the controllers' decorators:

<details>
<summary><b>Anyone (`@Public()`)</b> (19)</summary>

- `POST /api/v1/auth/forgot-password`
- `POST /api/v1/auth/login`
- `POST /api/v1/auth/refresh`
- `POST /api/v1/auth/register`
- `POST /api/v1/auth/reset-password`
- `POST /api/v1/auth/verify-email`
- `GET /api/v1/categories`
- `GET /api/v1/files/{folder}/{name}`
- `GET /api/v1/health`
- `GET /api/v1/payments/simulated-checkout/{reference}`
- `POST /api/v1/payments/simulated-checkout/{reference}/fail`
- `POST /api/v1/payments/simulated-checkout/{reference}/pay`
- `POST /api/v1/payments/webhook`
- `GET /api/v1/point-packages`
- `GET /api/v1/services`
- `GET /api/v1/services/{id}`
- `GET /api/v1/services/{id}/reviews`
- `GET /api/v1/users/{id}`
- `GET /api/v1/users/{id}/reviews`

</details>

<details>
<summary><b>Member: any logged-in account</b> (36)</summary>

- `POST /api/v1/auth/logout`
- `POST /api/v1/auth/resend-verification`
- `GET /api/v1/bookings`
- `GET /api/v1/bookings/{id}`
- `POST /api/v1/bookings/{id}/accept`
- `POST /api/v1/bookings/{id}/cancel`
- `POST /api/v1/bookings/{id}/confirm`
- `POST /api/v1/bookings/{id}/decline`
- `POST /api/v1/bookings/{id}/deliver`
- `POST /api/v1/bookings/{id}/dispute`
- `POST /api/v1/bookings/{id}/request-changes`
- `POST /api/v1/bookings/{id}/review`
- `PATCH /api/v1/bookings/{id}/schedule`
- `GET /api/v1/disputes/{id}`
- `POST /api/v1/disputes/{id}/response`
- `GET /api/v1/matches`
- `GET /api/v1/me`
- `PATCH /api/v1/me`
- `GET /api/v1/me/categories`
- `POST /api/v1/me/categories`
- `DELETE /api/v1/me/categories/{id}`
- `POST /api/v1/me/change-password`
- `GET /api/v1/me/links`
- `POST /api/v1/me/links`
- `DELETE /api/v1/me/links/{id}`
- `PATCH /api/v1/me/links/{id}`
- `DELETE /api/v1/me/photo`
- `PUT /api/v1/me/photo`
- `GET /api/v1/me/services`
- `GET /api/v1/me/verification`
- `GET /api/v1/payments`
- `GET /api/v1/payments/{id}`
- `GET /api/v1/pricing/quote`
- `PATCH /api/v1/services/{id}/status`
- `GET /api/v1/wallet`
- `GET /api/v1/wallet/transactions`

</details>

<details>
<summary><b>Verified member</b> (5)</summary>

The first three use `@RequireVerified()`. `POST /payments` and `POST /me/verification` check the same rule inside the service, on the locked user row.

- `POST /api/v1/bookings`
- `POST /api/v1/me/verification`
- `POST /api/v1/payments`
- `POST /api/v1/services`
- `PATCH /api/v1/services/{id}`

</details>

<details>
<summary><b>Admin (`@RequireAdmin()`)</b> (33)</summary>

- `GET /api/v1/admin/bookings`
- `GET /api/v1/admin/bookings/{id}`
- `GET /api/v1/admin/categories`
- `POST /api/v1/admin/categories`
- `PATCH /api/v1/admin/categories/{id}`
- `GET /api/v1/admin/category-suggestions`
- `POST /api/v1/admin/category-suggestions/{id}/approve`
- `POST /api/v1/admin/category-suggestions/{id}/merge`
- `POST /api/v1/admin/category-suggestions/{id}/reject`
- `GET /api/v1/admin/dashboard`
- `GET /api/v1/admin/disputes`
- `GET /api/v1/admin/disputes/{id}`
- `POST /api/v1/admin/disputes/{id}/resolve`
- `GET /api/v1/admin/payments`
- `GET /api/v1/admin/payments/{id}`
- `GET /api/v1/admin/point-packages`
- `POST /api/v1/admin/point-packages`
- `PATCH /api/v1/admin/point-packages/{id}`
- `PATCH /api/v1/admin/reviews/{id}`
- `GET /api/v1/admin/services`
- `POST /api/v1/admin/services/{id}/archive`
- `GET /api/v1/admin/settings`
- `PATCH /api/v1/admin/settings`
- `GET /api/v1/admin/users`
- `GET /api/v1/admin/users/{id}`
- `POST /api/v1/admin/users/{id}/points-adjustment`
- `POST /api/v1/admin/users/{id}/remove-badge`
- `POST /api/v1/admin/users/{id}/suspend`
- `POST /api/v1/admin/users/{id}/unsuspend`
- `GET /api/v1/admin/verification-requests`
- `GET /api/v1/admin/verification-requests/{id}`
- `POST /api/v1/admin/verification-requests/{id}/approve`
- `POST /api/v1/admin/verification-requests/{id}/reject`

</details>

### Tests

- `src/auth/guards/guards.spec.ts` unit-tests both guards.
- `test/auth-guards.e2e-spec.ts` checks the guards end to end:
  - login is required by default
  - the email is asked for first, then the phone
  - only admins get into admin routes, with the role read fresh from the database
- Every admin e2e file checks that members get `403`.
- The booking, dispute and review e2e files check that strangers get `403`.

## Planned: RBAC (not implemented)

> **Planned, not built.** Nothing in this section exists in the code or the database yet. Today's system is the two-role design described above.

The plan is to replace the fixed `USER` / `ADMIN` check with permissions stored in the database. Roles can then be added or changed without code changes.

**Tables:**

| Table | Columns | Notes |
|---|---|---|
| `roles` | `id` PK, `name` UQ, `description` | e.g. `USER`, `MODERATOR`, `ADMIN` |
| `permissions` | `id` PK, `key` UQ, `description` | e.g. `disputes:resolve`, `reviews:hide`, `users:suspend` |
| `role_permissions` | `role_id` FK → roles, `permission_id` FK → permissions, PK (`role_id`, `permission_id`) | many-to-many between roles and permissions |
| `users` (existing) | `role_id` FK → roles | replaces the `role` text column |

**Guards:** `@RequirePermissions('disputes:resolve')` on a route, checked by a `PermissionsGuard`. The guard reads the permissions of the user's role, loaded together with the user on each request as today, so a change still takes effect immediately.

**Roles:**

- `USER` keeps today's member rights.
- `ADMIN` gets every permission.
- `MODERATOR` is a new, limited role, for example disputes and reviews only.

**Migration path:**

1. Add the tables and seed `USER` and `ADMIN` with exactly today's rights.
2. Move the `@RequireAdmin()` routes to permissions one module at a time, keeping the existing e2e `403` tests green.
3. Add `MODERATOR`.
