# Roles and permissions

![Roles and permissions](roles-permissions.svg)

The application stores one role in `users.role` and resolves its grants from [permissions.ts](../src/auth/permissions.ts). See [RBAC.md](../RBAC.md) for the endpoint-by-endpoint matrix.

| Role | Grants |
| --- | --- |
| `USER` | 43 member permissions. Public registration assigns this role on the server. |
| `ADMIN` | The 43 member permissions plus 28 admin permissions. A database operator provisions admins with `seed:admin`. |

## Request flow

1. `@Public()` opts a route out of login. The payment webhook still checks its signature, and private file URLs still require a valid signed link.
2. `JwtAuthGuard` verifies the bearer access token and loads the active user by its JWT subject. A role change or suspension applies on the next request, including requests using an existing token.
3. `PermissionsGuard` requires all the grants declared by `@Permissions()`. Protected requests without a token receive `401`. An authenticated caller with missing permission metadata or grants receives `403`.
4. `@RequireVerified()` or a service-level check enforces verified email and phone on the relevant routes. Verification is an account state.
5. The member service scopes records to the actor's ownership or participation. Private missing and unowned IDs both return `404`. Booking participants still have different actions, and admin-wide access is granted on separate endpoints.

The 98 controller handlers comprise 20 public, 45 member and 33 admin handlers. This includes three simulated checkout handlers registered only in simulated mode. The development-only API docs are served separately from the controller router. Role and grant changes are documented in [RBAC.md](../RBAC.md).
