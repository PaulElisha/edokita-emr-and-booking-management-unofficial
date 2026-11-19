# OpenEMR Integration Guide

This is the canonical OpenEMR integration guide for this repository. It replaces the
older guide that described an Authorization Code + PKCE browser redirect. The current
implementation is a **server-to-server OIDC broker**:

- the browser only talks to this API;
- this API talks to OpenEMR;
- there is **no redirect to OpenEMR** and no OpenEMR login page in the app flow;
- OpenEMR trusts signed assertions from this backend, not end-user OpenEMR passwords.

If you are looking for the older `authorize` / `callback` flow, it no longer exists in
the current code. The only OpenEMR routes in this API are:

- `POST /api/openemr/refresh`
- `GET /api/openemr/ping`

---

## 1. Architecture at a glance

```text
+-----------+        app JWT         +----------------------+
| Browser / | ---------------------> |  e-dokita API        |
| App       | <--------------------- |  (this repository)   |
+-----------+   { success, data }    +----------+-----------+
                                                |
                        1. service token        |        2. user assertion
                        (client_credentials)    |        (signed JWT)
                                                v
                                     +----------------------+
                                     | OpenEMR OAuth2       |
                                     | token endpoint       |
                                     +----------------------+
                                                |
                                     +----------------------+
                                     | OpenEMR REST / FHIR  |
                                     +----------+-----------+
                                                ^
                                                |
                                     +----------------------+
                                     | oe-module-oidc-      |
                                     | broker (custom PHP)  |
                                     +----------------------+
                                                |
                                     fetches app JWKS from
                                     $EDOKITA_JWKS_URL
```

There are two trust relationships:

1. **Backend identity to OpenEMR**
   The API mints an OpenEMR service token using `client_credentials` and an RFC 7523
   `private_key_jwt` client assertion. OpenEMR verifies the assertion with the OAuth
   client's `jwks` or `jwks_uri`.

2. **End-user identity to OpenEMR**
   The API signs a short-lived RS256 assertion containing the app user id, email,
   role, and site. The custom OpenEMR module verifies it against the app's public
   JWKS (`$EDOKITA_JWKS_URL`, default
   `http://host.docker.internal:8000/.well-known/jwks.json`) and mints an OpenEMR
   access token bound to the matching OpenEMR user UUID.

The term "federated OIDC" is useful conceptually, but this is specifically a
**JWT assertion exchange through a custom broker**, not a full OIDC Authorization Code
flow. If a future integration needs browser-based OpenEMR login, implement a separate
Authorization Code + PKCE flow rather than mixing it into this broker path.

### What the backend does and does not do

| Concern | Current implementation |
| --- | --- |
| Browser redirect to OpenEMR | No |
| OpenEMR password for staff | Not stored; staff password is unusable |
| Staff identity in OpenEMR | Provisioned local OpenEMR user, then exchanged token |
| Patient identity in OpenEMR | Provisioned FHIR patient; clinical calls use the service account |
| OpenEMR service token | `client_credentials` + `private_key_jwt`; legacy password grant fallback |
| User OpenEMR token | Minted by the broker and stored in Postgres |
| Refresh token to OpenEMR | Not requested; tokens are re-exchanged on expiry |
| OpenEMR token revocation on logout | Not called; short-lived token expires naturally |
| Audit attribution for staff | OpenEMR token is bound to the staff user UUID |
| Audit attribution for patients | Service account; app enforces patient ownership |

---

## 2. From-scratch setup

### 2.1 Prerequisites

- OpenEMR running with a reachable Standard API and FHIR API.
- The custom module in this repository:
  `openemr/interface/modules/custom_modules/oe-module-oidc-broker/`
- An OpenEMR OAuth client for this backend.
- An RSA keypair for this backend:
  - `APP_JWT_PRIVATE_KEY` / `APP_JWT_PUBLIC_KEY`, or
  - `private-key.pem` / `public-key.pem` in the process working directory.
- Postgres for this API.
- Network access from OpenEMR to the API JWKS endpoint.
- Network access from this API to OpenEMR's OAuth token and API endpoints.

### 2.2 Keypair and JWKS

The same keypair is used for the app session JWT and for the two integration assertions:

| Assertion | Algorithm | Header `kid` | Audience | Purpose |
| --- | --- | --- | --- | --- |
| App session JWT | RS256 | `edokita-api-key-1` | `e-dokita-api` | Authenticates app users to this API |
| Broker user assertion | RS256 | `edokita-api-key-1` | `openemr-oidc-broker` | Trades an app user for an OpenEMR token |
| OpenEMR client assertion | RS384 | `edokita-api-key-1` | OpenEMR token URL | `private_key_jwt` client authentication |

OpenEMR's backend-services validator requires **RS384** for the client assertion. The
broker user assertion is **RS256** because the custom module parses the JWKS with
`RS256`. Do not use one algorithm for both.

The API exposes the public key at:

```text
GET /.well-known/jwks.json
```

Implementation: `src/config/auth/jwt.ts:getPublicJwks`, mounted in `app.ts`.

### 2.3 Register the OpenEMR OAuth client

Register a confidential client through OpenEMR's registration endpoint, then make
sure it has:

- `is_enabled = 1`
- `is_confidential = 1`
- `grant_types` containing `client_credentials` (and `password` only if you use the
  legacy service-account fallback)
- a `jwks` value or `jwks_uri` pointing at this API's `/.well-known/jwks.json`
- the scopes required by this app

`docker/openemr-init.sh` automates these steps. It:

1. enables the custom broker module;
2. enables the OAuth client and adds `client_credentials`;
3. registers either an inline JWKS (local Docker) or `$EDOKITA_JWKS_URL`;
4. attaches the required system, user, and custom scopes.

Run it with:

```bash
npm run openemr:scopes
# or
npm run provision
```

The init script is intentionally idempotent. It uses the OpenEMR database directly,
so run it only against a database you control.

### 2.4 Install/enable the custom module

The module lives at:

```text
openemr/interface/modules/custom_modules/oe-module-oidc-broker/
```

Important files:

| File | Purpose |
| --- | --- |
| `openemr.bootstrap.php` | Registers custom scopes and REST routes |
| `src/OidcBrokerController.php` | Staff provisioning and token exchange |
| `moduleConfig.php` | Module configuration |
| `info.txt` | Module metadata |

The bootstrap registers:

```text
POST /api/oidc-broker/provision-staff
POST /api/oidc-broker/token-exchange
```

and the scopes:

```text
user/provision-staff.c
user/token-exchange.c
```

The module must be enabled in OpenEMR's module list, and the OAuth client must be
allowed to request those scopes. The init script handles both.

### 2.5 Required environment

Minimum OpenEMR-related values:

```dotenv
OPENEMR_URL=http://localhost:8400
OPENEMR_CLIENT_ID=<oauth client id>
OPENEMR_CLIENT_SECRET=<client secret, only for password-grant fallback>
OPENEMR_DEFAULT_SITE=default
OPENEMR_USERNAME=
OPENEMR_PASSWORD=
OPENEMR_ACCESS_TOKEN=
APP_JWT_PRIVATE_KEY=
APP_JWT_PUBLIC_KEY=
EDOKITA_JWKS_URL=http://host.docker.internal:8000/.well-known/jwks.json
```

Notes:

- `OPENEMR_URL` is the site root, without `/apis` or `/oauth2`.
- Per-site URLs are derived in `env.ts`:
  - token: `$OPENEMR_URL/oauth2/{site}/token`
  - Standard API: `$OPENEMR_URL/apis/{site}`
  - FHIR: `$OPENEMR_URL/apis/{site}/fhir`
- Leave `OPENEMR_USERNAME` and `OPENEMR_PASSWORD` blank to use
  `private_key_jwt`. Set them only when you need the legacy password grant.
- `OPENEMR_REDIRECT_URI` and `OPENEMR_ACCESS_TOKEN` are retained in config for
  compatibility but are not used by the broker flow.
- In Docker, OpenEMR must be able to resolve the JWKS URL. On macOS/Windows,
  `host.docker.internal` reaches the host API. In production use a stable HTTPS URL
  reachable from the OpenEMR container.

### 2.6 Database objects

The API uses Postgres for its own data. The relevant tables are:

| Table | Purpose |
| --- | --- |
| `app_users` | App identity and OpenEMR mapping columns |
| `openemr_tokens` | Cached per-user OpenEMR access token |
| app session/refresh tables | App login sessions |

Relevant `app_users` columns:

- `openemr_subject`
- `openemr_fhir_user`
- `openemr_patient_id`
- `openemr_patient_pid`
- `openemr_practitioner_id`
- `clinic_id`

Relevant `openemr_tokens` columns:

- `user_id` (primary key, foreign key to `app_users`)
- `access_token`
- `expires_at`
- `scope`
- `site`
- `updated_at`

Schema files:

- `src/config/db/schema/user.ts`
- `src/config/db/schema/openemr.ts`

---

## 3. End-to-end flows

### 3.1 Staff signup

Entry point: `POST /api/auth/register` with role `doctor`, `lab`, or `admin`.

1. `AuthService.register` checks for an existing app account.
2. `OpenEMRProvisionService.provisionUser` selects the provisioning path.
3. Staff path:
   - `POST /api/oidc-broker/provision-staff` with the service client.
   - Body: `email`, `firstName`, `lastName`, `npi`, `role`.
   - The custom module creates an OpenEMR `users` row and `users_secure` row, creates
     the UUID if needed, assigns an ACL group, and returns `openemr_user_uuid`.
4. The app stores the returned UUID as `app_users.openemr_practitioner_id`.
5. The app hashes the user's app password and creates the app account.
6. `autoConnectOpenEMR` exchanges the new user for an OpenEMR token. A failure here
   is logged, and login can still succeed; the next staff API call will force a new
   exchange.

Code:

- `src/module/auth/auth.service.ts:register`
- `src/module/openemr/provision.service.ts:provisionUser`
- `src/module/openemr/provision.service.ts:provisionStaff`
- `src/module/openemr/token.helper.ts:exchangeUserToken`
- `openemr/.../OidcBrokerController.php:provisionStaff`

Important: the staff OpenEMR password is not the app password and is not stored. The
broker is the authentication bridge.

### 3.2 Patient signup

Entry point: `POST /api/auth/register` with role `patient`.

1. `OpenEMRProvisionService.provisionPatient` calls `PatientService.create`, which
   sends a FHIR `Patient` through the service client.
2. The app stores the returned patient identifiers in `app_users`.
3. Patients do **not** get a broker token. `resolveUserOAuthToken` rejects the
   `patient` role.
4. Patient clinical requests use the service account via
   `createOpenEMRClient({ kind: "patient" })`.

Code:

- `src/module/openemr/provision.service.ts:provisionPatient`
- `src/module/patient/patient.service.ts`
- `src/module/openemr/client-factory.ts`
- `src/module/openemr/token.helper.ts:resolveUserOAuthToken`

This is a deliberate limitation: OpenEMR's supported patient context is narrower
than the staff context. The app must enforce patient ownership before proxying data.
See section 7 for the audit implications.

### 3.3 Login and token exchange

Entry point: `POST /api/auth/login`.

1. The app verifies the app email/password.
2. `autoConnectOpenEMR(user)` runs before the app session is issued.
3. `OpenEMRTokenService.getUserOAuthToken(userId)` returns the cached token when it is valid for the user's site; otherwise it starts a new exchange.
4. `resolveUserOAuthToken` loads the app user and rejects patients.
5. `exchangeUserToken`:
   - builds scopes from `ROLE_SCOPES[role]` or the doctor default;
   - signs a 60-second assertion with:
     - `iss = e-dokita`
     - `aud = openemr-oidc-broker`
     - `sub = app user id`
     - `email`, `role`, `site`
   - obtains a service token;
   - `POST $OPENEMR_URL/apis/{site}/api/oidc-broker/token-exchange` with
     `Authorization: Bearer <service token>`, `subject_token`, `client_id`, `role`,
     `site`, and `scope`.
6. The custom module:
   - fetches the app JWKS;
   - verifies the JWT signature, issuer, and audience;
   - finds the OpenEMR user by email;
   - resolves the OpenEMR user UUID;
   - ensures an ACL group;
   - mints a 1-hour native OpenEMR access token bound to that UUID;
   - intersects requested scopes with the OAuth client's registered scopes;
   - returns `{ access_token, expires_in, scope }`.
7. The API stores the access token in `openemr_tokens`.
8. The app issues its own session JWT and refresh token.

Code:

- `src/module/auth/helper.ts:autoConnectOpenEMR`
- `src/module/auth/auth.service.ts:login`
- `src/module/openemr/token.helper.ts:exchangeUserToken`
- `src/config/auth/jwt.ts:signOpenEMRAssertion`
- `openemr/.../OidcBrokerController.php:exchangeToken`
- `openemr/.../OidcBrokerController.php:issueNativeEmrToken`

The browser receives only the app session. It never receives an OpenEMR token.

### 3.4 Ongoing delegated requests

Protected clinical routes use `authenticate` and `withOpenEMR`.

`withOpenEMR` selects the actor:

| App user | OpenEMR actor | Token source |
| --- | --- | --- |
| `patient` | `patient` actor, but service account | Service token |
| `admin` without `openemr_practitioner_id` | `service` | Service token |
| `admin` with `openemr_practitioner_id` | `staff` | Cached user token |
| `doctor` | `staff` | Cached user token |
| `lab` | `staff` | Cached user token |

`createOpenEMRClient` binds the matching token provider:

- staff -> `OpenEMRTokenService.getUserOAuthToken(userId)`;
- patient/service -> `OpenEMRTokenService.getServiceAccountToken(site)`.

The request-scoped `openemr` facade resolves the client from AsyncLocalStorage:

```ts
const data = await openemr.fhir.get("/Patient/123");
const version = await openemr.standard.get("/api/version");
```

Code:

- `src/shared/middleware/authenticate.ts:withOpenEMR`
- `src/module/openemr/client-factory.ts:createOpenEMRClient`
- `src/config/openemr-client/context.ts`
- `src/module/openemr/token.service.ts`

Services should use `openemr` or an injected client. Do not fetch tokens inside
services and do not create a new token provider per call.

### 3.5 Token expiry and refresh

User tokens:

- Broker-minted access tokens live for 1 hour.
- The app stores `expires_at` with a 60-second safety skew.
- If the cached token is valid for the current `site`, it is reused.
- If expired or `force = true`, the API re-exchanges the assertion.
- `offline_access` is intentionally not requested, so there is no OpenEMR refresh
  token to rotate.
- Concurrent refreshes for one user are collapsed with `exchangesInFlight`.

Service token:

- cached in memory per site;
- refreshed with the same client assertion flow;
- process-local cache, so each API instance has its own.

`POST /api/openemr/refresh` forces a user token refresh and returns token status.

Code:

- `src/module/openemr/token.helper.ts:resolveUserOAuthToken`
- `src/module/openemr/token.helper.ts:resolveServiceAccountToken`
- `src/module/openemr/token.service.ts:refreshUserOpenEMRToken`
- `src/module/openemr/openemr.controller.ts:refresh`

### 3.6 Logout

Entry point: `POST /api/auth/logout`.

`AuthService.logout` invalidates app sessions and clears the cached OpenEMR token.
`invalidateAllSessions` bumps the session epoch and deletes the row from
`openemr_tokens`.

Current behavior:

- app refresh tokens are revoked;
- existing app access tokens fail because the session epoch changed;
- the OpenEMR token row is deleted;
- the OpenEMR token itself is **not** revoked through OpenEMR's revocation endpoint.

The upstream token expires within an hour. If immediate upstream revocation is a
requirement, add a revocation call in `invalidateAllSessions` and handle OpenEMR
failure explicitly.

Code:

- `src/module/auth/helper.ts:invalidateAllSessions`
- `src/module/auth/helper.ts:revokeSession`
- `src/module/openemr/token.store.ts:clearAccessToken`

---

## 4. Mapping the reference implementation to this repository

The attached reference describes a correct high-level broker pattern. The table below
maps each reference step to the real implementation and notes where the reference is
simplified or different.

| Reference step/code | Actual implementation | Difference / note |
| --- | --- | --- |
| Custom OpenEMR module bootstrap | `openemr/.../oe-module-oidc-broker/openemr.bootstrap.php` | Real module registers routes and scopes through OpenEMR events |
| `provisionStaff()` in PHP | `openemr/.../OidcBrokerController.php:provisionStaff` + `src/module/openemr/provision.service.ts:provisionStaff` | Actual module writes `users`/`users_secure` via OpenEMR services and assigns ACL groups |
| `exchangeToken()` in PHP | `openemr/.../OidcBrokerController.php:exchangeToken` + `src/module/openemr/token.helper.ts:exchangeUserToken` | Same design; actual code verifies issuer/audience and intersects scopes |
| `issueNativeEmrToken()` in PHP | `openemr/.../OidcBrokerController.php:issueNativeEmrToken` | Actual code uses OpenEMR's access-token repository and bearer response, not raw SQL |
| `getSystemAdminToken()` in Node | `src/module/openemr/token.helper.ts:resolveServiceAccountToken` | Actual preferred grant is `private_key_jwt`; password grant is a fallback |
| `POST /auth/register` | `src/module/auth/auth.route.ts` + `src/module/auth/auth.service.ts:register` | Actual app registration provisions OpenEMR first, then creates the app user |
| `POST /auth/session/init` | `src/module/auth/auth.service.ts:login` + `src/module/auth/helper.ts:autoConnectOpenEMR` | No separate session-init route; exchange happens inside login |
| `attachEmrContext` middleware | `src/shared/middleware/authenticate.ts:withOpenEMR` | Actual actor selection is role-based and site-aware |
| Proxying requests with `emrFetch` | `src/module/openemr/client-factory.ts` + `openemr` facade | Actual client resolves the token provider and tenant context automatically |
| Redis token vault | `src/module/openemr/token.store.ts` + `openemr_tokens` | Actual storage is Postgres; do not copy Redis code |
| JWKS endpoint | `app.ts` + `src/config/auth/jwt.ts:getPublicJwks` | Actual `kid` is `edokita-api-key-1` |
| `client_credentials` + client secret | `src/config/openemr/service-account.config.ts` + `signOpenEMRClientAssertion` | OpenEMR requires `private_key_jwt`; shared secret is only the fallback path |
| SLO revokes upstream token | `src/module/auth/helper.ts:invalidateAllSessions` | Actual code deletes the local token and sessions; it does not call upstream revocation |
| Patient per-user audit | Service-account patient actor | Actual code does not mint patient-context tokens; app-side authorization is mandatory |
| Role/site claims | `signOpenEMRAssertion` includes `role` and `site` | Module currently uses email for lookup; it does not use `role`/`site` for authorization decisions |

### Key differences to preserve

1. **Do not reintroduce Redis for OpenEMR tokens.** This app stores them in
   `openemr_tokens`, keyed by app user. Token encryption at rest is not implemented in
   the current store.
2. **Do not restore Authorization Code + PKCE for this flow.** It would require a
   browser redirect and a callback route that this API does not expose.
3. **Do not store the OpenEMR password.** Staff provisioning creates an unusable
   password and uses the broker exchange.
4. **Do not call the broker with a patient user token.** Patients use the service
   account.
5. **Do not assume `role` in the assertion is enforced by OpenEMR.** The app's role
   guard and scope map are the primary authorization boundary; the module mainly
   proves the user's identity and mints a user-bound token.

---

## 5. The custom OpenEMR module in detail

### 5.1 Bootstrap

`openemr.bootstrap.php` listens for:

- `RestApiScopeEvent` to add `user/provision-staff.c` and `user/token-exchange.c`;
- `RestApiCreateEvent` to add the two routes.

The module controller receives `$EDOKITA_JWKS_URL` and expects:

- issuer: `e-dokita`;
- audience: `openemr-oidc-broker`;
- a valid `subject_token`;
- a registered, enabled `client_id`;
- at least one requested scope present on the OAuth client.

### 5.2 Provision staff

Request:

```http
POST /apis/{site}/api/oidc-broker/provision-staff
Authorization: Bearer <service token>
Content-Type: application/json

{
  "email": "doctor@example.com",
  "firstName": "Ada",
  "lastName": "Lovelace",
  "npi": "1234567890",
  "role": "doctor"
}
```

Response:

```json
{
  "openemr_user_uuid": "00000000-0000-0000-0000-000000000000"
}
```

The module is idempotent for an existing username/email: it updates the existing
user and returns the UUID rather than creating a duplicate.

### 5.3 Exchange token

Request:

```http
POST /apis/{site}/api/oidc-broker/token-exchange
Authorization: Bearer <service token>
Content-Type: application/json

{
  "subject_token": "<signed app assertion>",
  "client_id": "<openemr oauth client id>",
  "role": "doctor",
  "site": "default",
  "scope": "openid api:fhir api:oemr user/Patient.read"
}
```

Response:

```json
{
  "access_token": "<openemr access token>",
  "expires_in": 3600,
  "scope": "openid api:fhir api:oemr user/Patient.read",
  "token_type": "Bearer"
}
```

The access token is bound to the resolved OpenEMR user UUID via
`setUserIdentifier($userUuid)`.

### 5.4 Security boundary

The custom module is security-sensitive. Treat changes to it as changes to an
authentication boundary:

- keep the service token requirement on both endpoints;
- verify signature, issuer, audience, and expiry;
- do not trust the email until the JWT is verified;
- keep scope intersection with the OAuth client;
- do not accept a client-supplied OpenEMR UUID without verifying the user mapping;
- do not log subject tokens or access tokens;
- ensure the JWKS URL is HTTPS and reachable only from trusted networks in production;
- fail closed if JWKS retrieval fails.

---

## 6. Scopes and roles

### 6.1 Role scopes

`src/config/openemr/user.config.ts` defines per-role scopes:

| Role | Default scope profile |
| --- | --- |
| `patient` | patient-context read scopes (used only if a patient token is ever added) |
| `doctor` | user-context clinical read/write scopes |
| `admin` | user-context admin/clinical scopes |
| `lab` | user-context lab/observation scopes |

The requested scope is intersected with the OpenEMR OAuth client's registered scope
set. A scope that is not on the client is silently dropped by the module. If the
intersection is empty, the exchange fails with `None of the requested scopes are
registered on the client`.

### 6.2 Service scopes

- `SERVICE_ACCOUNT_SCOPE`: system read scopes for FHIR reads.
- `SERVICE_ACCOUNT_PASSWORD_SCOPE`: user-context scopes plus
  `user/provision-staff.c` and `user/token-exchange.c` for the legacy password-grant
  service account.

The `client_credentials` path only requests system scopes. If you rely on custom
broker routes being scope-guarded by OpenEMR, verify the service token actually has
the custom scopes for your OpenEMR version. The current module code does not itself
inspect the service token's scopes; it trusts that the request reached the endpoint
with a valid service bearer token. Do not weaken that assumption without understanding
OpenEMR's route middleware.

### 6.3 Adding a scope

1. Add it to the role map or service scope list.
2. Attach it to the OpenEMR OAuth client.
3. Restart/redeploy the API if the list is cached.
4. Re-run `npm run openemr:scopes` for Docker setups.
5. Re-login or call `/api/openemr/refresh` to mint a token with the new scope.

---

## 7. Token and audit semantics

### 7.1 Staff

- OpenEMR sees the staff user UUID as the token subject.
- OpenEMR ACLs and audit logs apply to that user.
- The app's role guard and EMR access consent still apply before a request is proxied.
- The app stores the token, so a database compromise exposes bearer tokens until
  expiry. The current store is not encrypted.

### 7.2 Patients

- Clinical requests use the service account.
- OpenEMR audit records the service account, not the patient.
- The app must enforce that the authenticated patient can access only their own
  resources (for example through `patient-scope` middleware and app-level queries).
- Do not describe patient requests as "OpenEMR-audited as the patient" in this
  implementation.

If true per-patient upstream audit is required, add a patient token-exchange path that
OpenEMR supports, and update the module, role scopes, token store keying, and
authorization tests together. Do not simply change `withOpenEMR` to mint patient
tokens; verify OpenEMR's supported patient context and ACL behavior first.

### 7.3 Admin

- An admin with `openemr_practitioner_id` is treated as staff.
- An admin without one uses the service account.
- Provisioning an admin is best-effort; check the returned mapping before assuming
  staff audit.

### 7.4 Logout and revocation

- Local invalidation is immediate.
- Upstream OpenEMR token invalidation is not immediate.
- If the threat model requires immediate upstream revocation, implement it and test
  the failure path. Do not silently ignore a failed revocation.

---

## 8. Multi-site / multi-tenant behavior

`clinicId` on the app user selects the OpenEMR site when present; otherwise
`OPENEMR_DEFAULT_SITE` is used.

Per-site implications:

- OAuth token URL, Standard API base, and FHIR base all change by site.
- User tokens are keyed only by `user_id` in `openemr_tokens`, but the row also stores
  `site`; a site change forces a new exchange.
- Service tokens are cached per site in memory.
- The broker assertion includes `site`, but the current module does not use it for
  lookup or authorization. The site is selected by the API base URL.
- A single OAuth client can be reused across sites only if its scopes and JWKS are
  valid for each site. Otherwise register one client per site and make
  `OPENEMR_CLIENT_ID` site-aware.

If you add true multi-tenant clients, make the token cache key
`(user_id, site)` and update the unique constraint accordingly. The current
`openemr_tokens.user_id` primary key assumes one OpenEMR token per app user.

---

## 9. Integrating this API into another backend application

There are two directions to consider. They are often confused, so decide which one
you are building before writing code.

### 9.1 Another backend calls this API (this API is the resource server)

Current support:

- `authenticate` accepts a bearer app JWT issued by this API.
- The JWT contains `userId`, `role`, `email`, and `sessionEpoch`.
- The user must exist and the session epoch must match.
- `withOpenEMR` then selects the OpenEMR actor.

Current limitation:

- There is no external OAuth client registration, client-credentials grant, consent
  screen, or third-party scope model in this repository.
- Do not tell an external backend to "use client_credentials" against this API
  unless you implement it first.

If another backend needs to call this API on behalf of one of your users, use one of
these patterns:

**Pattern A: backend-for-frontend (recommended for existing app users)**

1. The external backend authenticates its own user.
2. It obtains an app JWT for that user through your normal login flow, or through a
   short-lived delegated token you add.
3. It calls this API with that bearer token.
4. This API applies the same role, EMR access, and patient-scope middleware.
5. `withOpenEMR` proxies to OpenEMR.

Do not let the external backend hold a long-lived first-party user token. Add a
short-lived delegated token with an explicit audience and scope if the integration is
long-lived.

**Pattern B: service integration (only if the external system is trusted)**

1. Add an OAuth client table and client-credentials grant to this API.
2. Add a scope/consent model.
3. Add a middleware that maps the client to an allowed app user or service actor.
4. Bind `withOpenEMR` to that actor.
5. Audit `client_id` and `request_id` on every proxied request.

This is not implemented today. The safest short-term option is Pattern A.

### 9.2 This API calls another third-party backend (this API is the broker)

This is the same shape as the OpenEMR integration. Use the OpenEMR implementation as
the reference architecture.

| OpenEMR concept | Generic third-party concept | Where to plug in |
| --- | --- | --- |
| OpenEMR OAuth client | Provider OAuth client | Provider config module |
| OpenEMR service token | Provider service token | Token helper |
| OpenEMR user mapping columns | Provider account link columns | `app_users` or a link table |
| Broker user assertion | Provider user assertion | JWT signing helper |
| `/oidc-broker/token-exchange` | Provider token exchange | Provider adapter |
| `openemr_tokens` | Provider token vault | New table or provider column |
| `withOpenEMR` | `withProvider` middleware | Request context |
| `openemr` facade | Provider client facade | Client factory |
| `clearAccessToken` on logout | Provider token invalidation | Logout helper |

Recommended steps:

1. **Define the provider contract**
   - authorization/token endpoints;
   - supported grants;
   - whether it supports assertion exchange, authorization code, or only client
     credentials;
   - whether it supports per-user tokens or only a service account;
   - token lifetime and revocation behavior;
   - scopes and consent requirements.

2. **Register the provider client**
   - store client id, secret or key, JWKS URL, scopes, and redirect URI if needed;
   - never hard-code it in the API or the frontend.

3. **Create the user link**
   - add a table such as `provider_accounts(user_id, provider, provider_subject,
     provider_patient_id, site, metadata)`;
   - make the uniqueness constraint explicit: one user per provider per site, or one
     user per provider account, depending on the provider.

4. **Implement service authentication**
   - prefer `private_key_jwt` or mTLS when the provider supports it;
   - use client credentials only for provider-wide resources;
   - cache by `(provider, site)` and collapse concurrent requests.

5. **Implement delegated user authentication**
   - if the provider supports assertion exchange, mirror
     `signOpenEMRAssertion` + `token-exchange`;
   - if it supports authorization code, keep the browser redirect in the provider
     adapter and store the resulting tokens; do not mix redirect state into the
     broker flow;
   - if it supports only a service account, document that user-level upstream audit
     is not available and enforce ownership in your API.

6. **Vault tokens**
   - store access token, expiry, scope, provider, site, and a stable user link;
   - add encryption at rest for production;
   - never return provider tokens to the browser;
   - clear on logout and on link revocation.

7. **Bind request context**
   - implement `withProvider` like `withOpenEMR`;
   - select actor by role and link status;
   - resolve the token provider lazily, not at module import time.

8. **Enforce authorization**
   - provider ACLs are not your app's authorization model;
   - check app role, consent, tenant, and resource ownership before proxying;
   - for patient data, enforce patient ownership even if the upstream token is a
     service account.

9. **Audit**
   - record app user id, provider, provider subject, action, resource id, request id,
     and outcome;
   - never log tokens or assertion strings;
   - make upstream revocation failures visible.

10. **Test the failure paths**
    - provider unavailable;
    - JWKS unavailable;
    - expired token;
    - revoked user link;
    - scope missing;
    - user mapped upstream but not in the app;
    - app user mapped but not upstream;
    - site mismatch.

### 9.3 What not to copy

- Do not copy the reference Redis implementation. This repo uses Postgres.
- Do not copy a raw SQL token insert. Use the provider's token repository if available.
- Do not copy a client-secret-only service token if the provider supports
  `private_key_jwt`.
- Do not assume the provider supports patient-context tokens. Verify it.
- Do not use the same JWT algorithm for every assertion. The OpenEMR integration
  needs RS384 for the client assertion and RS256 for the broker assertion.

---

## 10. Runbook and verification

### 10.1 Start the stack

```bash
docker compose up -d mysql openemr postgres
npm run openemr:scopes
npm run db:migrate
npm run dev
```

The API must be reachable by OpenEMR at the JWKS URL. In local Docker that is usually
`http://host.docker.internal:8000/.well-known/jwks.json`.

### 10.2 Verify JWKS

```bash
curl -s http://localhost:8000/.well-known/jwks.json | jq .
```

Expected: one RSA signing key with `kid = edokita-api-key-1`.

### 10.3 Verify OpenEMR connectivity

After logging in as staff:

```bash
curl -s http://localhost:8000/api/openemr/ping \
  -H "Authorization: Bearer <app session token>" | jq .
```

Expected:

```json
{
  "success": true,
  "data": {
    "version": "..."
  }
}
```

### 10.4 Force a token refresh

```bash
curl -s -X POST http://localhost:8000/api/openemr/refresh \
  -H "Authorization: Bearer <app session token>" | jq .
```

### 10.5 Inspect the token cache

```sql
SELECT user_id, site, expires_at, scope
FROM openemr_tokens;
```

Do not select or log `access_token` in shared environments.

### 10.6 Test exchange directly

This is for local debugging only. Never commit a real assertion or token.

```bash
TOKEN=$(curl -s -X POST "$OPENEMR_URL/oauth2/default/token" \
  -d grant_type=client_credentials \
  -d client_id="$OPENEMR_CLIENT_ID" \
  -d client_assertion_type=urn:ietf:params:oauth:client-assertion-type:jwt-bearer \
  -d client_assertion="$CLIENT_ASSERTION" \
  -d scope="api:fhir api:oemr system/Patient.read" | jq -r .access_token)

curl -s -X POST "$OPENEMR_URL/apis/default/api/oidc-broker/token-exchange" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"subject_token":"'"$SUBJECT_TOKEN"'","client_id":"'"$OPENEMR_CLIENT_ID"'","role":"doctor","site":"default","scope":"api:fhir api:oemr user/Patient.read"}' | jq .
```

If you cannot mint a client assertion by hand, use the API's token helper in a
throwaway script instead of copying production keys into a shell.

---

## 11. Troubleshooting

| Symptom | Likely cause | Check |
| --- | --- | --- |
| Login succeeds, clinical calls fail | Exchange failed at login; `autoConnectOpenEMR` logs and continues | API logs for `autoConnectOpenEMR`; call `/api/openemr/refresh`; inspect `openemr_tokens` |
| `OpenEMR session is not available` | No token row or expired row | Re-login; check `openemr_tokens` for the user |
| `Patients use the service account` | Patient token requested | Use the patient actor/service client, not `resolveUserOAuthToken` |
| Token exchange 401 `Invalid token issuer` | Wrong `JWT_ISSUER` | `src/config/auth/jwt.ts` and module `$expectedIssuer` |
| Token exchange 401 `Invalid token audience` | Wrong audience | Module expects `openemr-oidc-broker` |
| Token exchange 401 `Unable to fetch JWKS` | OpenEMR cannot reach API | `EDOKITA_JWKS_URL`; container DNS; `host.docker.internal`; HTTPS certs |
| Token exchange 404 `Mapped OpenEMR user not found` | Staff not provisioned, or email differs | Check OpenEMR `users`/`users_secure`; re-run provisioning |
| Token exchange 400 `None of the requested scopes...` | Client lacks scopes | `npm run openemr:scopes`; inspect `oauth_clients.scope` |
| Client credentials 401 | Client JWKS not registered | Inline `jwks` or `jwks_uri`; `client_id`; `is_enabled` |
| Client credentials 401 after key rotation | OpenEMR has stale JWKS | Update `oauth_clients.jwks` or wait for `jwks_uri` refresh |
| Standard API 401 with client_credentials | System token used for Standard API | Use a user token or the password-grant fallback for `/api/*` |
| Appointment writes 403 | Scope or role mismatch | Role scope map; OpenEMR ACL; EMR access middleware |
| Logout does not revoke upstream | Revocation not implemented | Add revocation call if required; current behavior is local clear |
| Works locally, fails in production | JWKS URL or TLS trust | Use a public/reachable HTTPS JWKS URL; check egress/firewall |

---

## 12. Code map

| Concern | Main files |
| --- | --- |
| App session JWT / JWKS / assertions | `src/config/auth/jwt.ts`, `app.ts` |
| Auth routes and orchestration | `src/module/auth/auth.route.ts`, `auth.controller.ts`, `auth.service.ts`, `helper.ts` |
| OpenEMR provisioning | `src/module/openemr/provision.service.ts` |
| Service and user token minting | `src/module/openemr/token.helper.ts`, `token.service.ts` |
| Token vault | `src/module/openemr/token.store.ts`, `src/config/db/schema/openemr.ts` |
| Actor selection and request context | `src/module/openemr/client-factory.ts`, `src/config/openemr-client/context.ts` |
| Request middleware | `src/shared/middleware/authenticate.ts` |
| OpenEMR HTTP routes | `src/module/openemr/openemr.route.ts`, `openemr.controller.ts` |
| Role scopes | `src/config/openemr/user.config.ts` |
| Service scopes and grant | `src/config/openemr/service-account.config.ts` |
| OpenEMR configuration and URL derivation | `env.ts` |
| Custom broker module | `openemr/interface/modules/custom_modules/oe-module-oidc-broker/` |
| Local setup automation | `docker/openemr-init.sh`, `docker-compose.yml` |
| DB schema | `src/config/db/schema/user.ts`, `openemr.ts` |
| Transaction decorator | `src/config/db/transaction.ts` |
| Shared utilities | `src/shared/util/openemr.ts`, `string.ts`, `uuid.ts` |

---

## 13. Design invariants

Keep these true when changing the integration:

1. The browser never receives an OpenEMR token.
2. The browser never logs in to OpenEMR for this flow.
3. Staff passwords are not stored for OpenEMR.
4. The broker assertion is short-lived and audience-bound.
5. The service token is not sent to the browser.
6. User tokens are scoped and bound to the OpenEMR user UUID.
7. Patient access is enforced by the app, not assumed from upstream audit.
8. Provider tokens are never logged.
9. A failed exchange must not produce a misleading "connected" state.
10. Site selection is explicit; do not mix tokens across sites.
