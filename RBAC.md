# Role-based access control

The API verifies the bearer JWT, loads the active user by its subject, and checks every permission declared by the endpoint. Public routes opt out explicitly. An unauthenticated protected request receives 401. An authenticated request with missing metadata or grants receives 403.

| Role | Grants |
| --- | --- |
| `USER` | All member permissions in the endpoint matrix. The server assigns this role during registration. |
| `ADMIN` | All member permissions plus the admin permissions in the endpoint matrix. |

The database stores each user's role. The application defines the grants in [permissions.ts](src/auth/permissions.ts). The admin seed command already lets a trusted operator with database access provision admins. There is no HTTP role or grant editor. Deploying a changed grant matrix takes effect on upgraded instances. A committed database role change takes effect on the next request, including requests using an existing access token. Requests already authorized can finish with the grants they received at their start.

The existing `users.role` constraint and defaults cover both roles. Existing assignments carry forward without a migration or backfill. Deploy the build to all backend instances. The refactor uses the current JWT signing configuration and session format.

Member records are scoped to the current user's ID or booking participation. An unowned record and a missing record both return 404 on member routes. Admin authority applies on explicitly granted admin routes. Verification, booking-side rules and state transitions still apply. The schema has no organization or tenant identifier. User and nested response fields use the existing explicit mappers.

## Endpoint matrix

Routes below are under `/api/v1`. The two development-only documentation URLs, `/api/docs` and `/api/docs/openapi.json`, are explicitly served by the HTTP adapter outside the Nest controller router. The simulated checkout URLs exist only in simulated mode. Signed file links, checkout references and webhook signatures still have their existing checks on those public routes.

| Method | Path | Permission | Access |
| --- | --- | --- | --- |
| POST | `/auth/forgot-password` | `@Public()` | Public |
| POST | `/auth/login` | `@Public()` | Public |
| POST | `/auth/refresh` | `@Public()` | Public |
| POST | `/auth/register` | `@Public()` | Public |
| POST | `/auth/reset-password` | `@Public()` | Public |
| POST | `/auth/verify-email` | `@Public()` | Public |
| GET | `/categories` | `@Public()` | Public |
| GET | `/files/{folder}/{name}` | `@Public()` | Public |
| GET | `/health` | `@Public()` | Public |
| GET | `/health/ready` | `@Public()` | Public |
| GET | `/payments/simulated-checkout/{reference}` | `@Public()` | Public |
| POST | `/payments/simulated-checkout/{reference}/fail` | `@Public()` | Public |
| POST | `/payments/simulated-checkout/{reference}/pay` | `@Public()` | Public |
| POST | `/payments/webhook` | `@Public()` | Public |
| GET | `/point-packages` | `@Public()` | Public |
| GET | `/services` | `@Public()` | Public |
| GET | `/services/{id}` | `@Public()` | Public |
| GET | `/services/{id}/reviews` | `@Public()` | Public |
| GET | `/users/{id}` | `@Public()` | Public |
| GET | `/users/{id}/reviews` | `@Public()` | Public |
| POST | `/auth/logout` | `session:revoke-own` | USER, ADMIN |
| POST | `/auth/resend-verification` | `account:resend-verification` | USER, ADMIN |
| GET | `/bookings` | `booking:read-own` | USER, ADMIN |
| POST | `/bookings` | `booking:create` | USER, ADMIN |
| GET | `/bookings/{id}` | `booking:read-own` | USER, ADMIN |
| POST | `/bookings/{id}/accept` | `booking:accept` | USER, ADMIN |
| POST | `/bookings/{id}/cancel` | `booking:cancel` | USER, ADMIN |
| POST | `/bookings/{id}/confirm` | `booking:confirm` | USER, ADMIN |
| POST | `/bookings/{id}/decline` | `booking:decline` | USER, ADMIN |
| POST | `/bookings/{id}/deliver` | `booking:deliver` | USER, ADMIN |
| POST | `/bookings/{id}/dispute` | `dispute:open` | USER, ADMIN |
| POST | `/bookings/{id}/request-changes` | `booking:request-changes` | USER, ADMIN |
| POST | `/bookings/{id}/review` | `review:create` | USER, ADMIN |
| PATCH | `/bookings/{id}/schedule` | `booking:schedule` | USER, ADMIN |
| GET | `/disputes/{id}` | `dispute:read-own` | USER, ADMIN |
| POST | `/disputes/{id}/response` | `dispute:respond` | USER, ADMIN |
| GET | `/matches` | `match:read-own` | USER, ADMIN |
| GET | `/me` | `profile:read-own` | USER, ADMIN |
| PATCH | `/me` | `profile:update-own` | USER, ADMIN |
| GET | `/me/categories` | `profile-category:read-own` | USER, ADMIN |
| POST | `/me/categories` | `profile-category:create` | USER, ADMIN |
| DELETE | `/me/categories/{id}` | `profile-category:delete-own` | USER, ADMIN |
| POST | `/me/change-password` | `account:change-password` | USER, ADMIN |
| GET | `/me/links` | `profile-link:read-own` | USER, ADMIN |
| POST | `/me/links` | `profile-link:create` | USER, ADMIN |
| DELETE | `/me/links/{id}` | `profile-link:delete-own` | USER, ADMIN |
| PATCH | `/me/links/{id}` | `profile-link:update-own` | USER, ADMIN |
| DELETE | `/me/photo` | `profile-photo:delete-own` | USER, ADMIN |
| PUT | `/me/photo` | `profile-photo:update-own` | USER, ADMIN |
| GET | `/me/services` | `service:read-own` | USER, ADMIN |
| GET | `/me/verification` | `verification:read-own` | USER, ADMIN |
| POST | `/me/verification` | `verification:create` | USER, ADMIN |
| GET | `/notifications` | `notification:read-own` | USER, ADMIN |
| POST | `/notifications/read-all` | `notification:mark-all-read` | USER, ADMIN |
| GET | `/notifications/unread-count` | `notification:count-unread` | USER, ADMIN |
| POST | `/notifications/{id}/read` | `notification:mark-read` | USER, ADMIN |
| GET | `/payments` | `payment:read-own` | USER, ADMIN |
| POST | `/payments` | `payment:create` | USER, ADMIN |
| GET | `/payments/{id}` | `payment:read-own` | USER, ADMIN |
| GET | `/pricing/quote` | `pricing:quote` | USER, ADMIN |
| POST | `/services` | `service:create` | USER, ADMIN |
| PATCH | `/services/{id}` | `service:update-own` | USER, ADMIN |
| PATCH | `/services/{id}/status` | `service:change-own-status` | USER, ADMIN |
| GET | `/wallet` | `wallet:read-own` | USER, ADMIN |
| GET | `/wallet/transactions` | `wallet-transaction:read-own` | USER, ADMIN |
| GET | `/admin/bookings` | `booking:read-any` | ADMIN |
| GET | `/admin/bookings/{id}` | `booking:read-any` | ADMIN |
| GET | `/admin/categories` | `category:read-any` | ADMIN |
| POST | `/admin/categories` | `category:create` | ADMIN |
| PATCH | `/admin/categories/{id}` | `category:update` | ADMIN |
| GET | `/admin/category-suggestions` | `category-suggestion:read` | ADMIN |
| POST | `/admin/category-suggestions/{id}/approve` | `category-suggestion:approve` | ADMIN |
| POST | `/admin/category-suggestions/{id}/merge` | `category-suggestion:merge` | ADMIN |
| POST | `/admin/category-suggestions/{id}/reject` | `category-suggestion:reject` | ADMIN |
| GET | `/admin/dashboard` | `admin-dashboard:read` | ADMIN |
| GET | `/admin/disputes` | `dispute:read-any` | ADMIN |
| GET | `/admin/disputes/{id}` | `dispute:read-any` | ADMIN |
| POST | `/admin/disputes/{id}/resolve` | `dispute:resolve` | ADMIN |
| GET | `/admin/payments` | `payment:read-any` | ADMIN |
| GET | `/admin/payments/{id}` | `payment:read-any` | ADMIN |
| GET | `/admin/point-packages` | `point-package:read-any` | ADMIN |
| POST | `/admin/point-packages` | `point-package:create` | ADMIN |
| PATCH | `/admin/point-packages/{id}` | `point-package:update` | ADMIN |
| PATCH | `/admin/reviews/{id}` | `review:moderate` | ADMIN |
| GET | `/admin/services` | `service:read-any` | ADMIN |
| POST | `/admin/services/{id}/archive` | `service:archive-any` | ADMIN |
| GET | `/admin/settings` | `settings:read` | ADMIN |
| PATCH | `/admin/settings` | `settings:update` | ADMIN |
| GET | `/admin/users` | `member:read` | ADMIN |
| GET | `/admin/users/{id}` | `member:read` | ADMIN |
| POST | `/admin/users/{id}/points-adjustment` | `member:adjust-points` | ADMIN |
| POST | `/admin/users/{id}/remove-badge` | `member:remove-badge` | ADMIN |
| POST | `/admin/users/{id}/suspend` | `member:suspend` | ADMIN |
| POST | `/admin/users/{id}/unsuspend` | `member:unsuspend` | ADMIN |
| GET | `/admin/verification-requests` | `verification:read-any` | ADMIN |
| GET | `/admin/verification-requests/{id}` | `verification:read-any` | ADMIN |
| POST | `/admin/verification-requests/{id}/approve` | `verification:approve` | ADMIN |
| POST | `/admin/verification-requests/{id}/reject` | `verification:reject` | ADMIN |
