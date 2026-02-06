# DESIGN.md — Authentication Service (Plan)

Project: **Sales platform** — Authentication Service (email/password + social login + Single Sign-On (SSO) across devices)  
Tech stack (planned): **Node.js + Express**, **PostgreSQL**, **Prisma**, **Zod**, Docker/Compose, integration tests in separate container.

---

## 1) Goals and Non-Goals

### Goals
- Provide authentication via:
  - Email/password (secure password hashing)
  - Social login (OAuth 2.0 / OpenID Connect (OIDC) providers like Google, Facebook, X/Twitter [planned: X/Twitter])
- Provide **SSO across devices** via a robust session model:
  - Access tokens + refresh tokens
  - Session revocation + rotation + basic replay detection
- Basic user profile storage:
  - name, email (if provided), profile picture URL
- Dockerized dev/runtime, DB in Compose
- Integration tests (at least happy-path email/password)
- Security posture documented (Cross-Site Request Forgery (CSRF) / Cross-Site Scripting (XSS) concerns, OAuth 2.0 flow correctness, etc.)
- Observability strategy documented (implementation optional)

### Non-Goals (for this take-home scope)
- Full UI / frontend
- Full account recovery flows (password reset, email verification) — documented as follow-up [planned]
- Full automated end-to-end testing of external OAuth providers (requires real accounts and interactive login)
- Full enterprise Single Sign-On (SSO) with Security Assertion Markup Language (SAML) — out of scope

---

## 2) High-Level Architecture

### Components
- **Auth API service** (Express)
- **PostgreSQL** (user, identities, sessions)
- **Provider adapters** for social login:
  - A common interface so adding new providers is predictable
- **Token service**:
  - Signs/verifies access JSON Web Tokens (JWTs)
  - Generates and rotates opaque refresh tokens
- **Integration test runner container**:
  - Runs tests against the service + DB in Docker Compose

### Client assumptions
- No frontend is required.
- Social login requires a browser redirect step (user-agent) but can be demonstrated with:
  - Browser for OAuth consent/redirect
  - Postman/curl for API calls using returned tokens

---

## 3) Data Model (PostgreSQL)

### Tables

#### `users`
- `id` (uuid, pk)
- `email` (nullable, unique where not null)
- `emailNormalized` (optional, for consistent uniqueness)
- `name` (nullable)
- `pictureUrl` (nullable)
- `createdAt`, `updatedAt`

Notes:
- Email may be missing for some providers or not granted.
- Email uniqueness is enforced when present.
- Indexing beyond required uniqueness/constraints is intentionally deferred; DB performance is not a priority for this take-home.

#### `credentials`
- `userId` (uuid, pk/fk to users)
- `passwordHash` (string)
- `createdAt`, `updatedAt`

Notes:
- Separate table allows users without passwords (social-only accounts).
- Enables later “add credentials” feature without schema hacks.

#### `oauth_accounts`
- `id` (uuid, pk)
- `userId` (uuid, fk to users)
- `provider` (enum/string: `google`, `facebook`, `x`, etc.)
- `providerUserId` (string) — stable id from provider (`sub`, FB id, X id)
- `createdAt`, `updatedAt`

Constraints:
- `UNIQUE(provider, providerUserId)` — prevents one external account being linked to multiple users.

Notes:
- Provider profile data (name, email, picture) is stored on `users` only to avoid duplication.
- For OAuth signups, `users.pictureUrl` can be set to the provider-hosted URL; a dedicated upload endpoint is a future improvement.

#### `sessions`
- `id` (uuid, pk)
- `userId` (uuid, fk)
- `refreshTokenHash` (string) — hash of current refresh token
- `refreshTokenExpiresAt` (timestamp)
- `revokedAt` (timestamp nullable)
- `lastUsedAt` (timestamp nullable)
- `userAgent` (nullable)
- `ip` (nullable)
- `createdAt`, `updatedAt`
- Optional (for replay detection):
  - `replacedByTokenHash` (nullable string)

Notes:
- “SSO across devices” is implemented by having multiple sessions per user.
- Each session corresponds to one device/login.

---

## 4) Authentication and Session Strategy

### Access Token
- **JSON Web Token (JWT)** access token signed by the service.
- Short-lived (e.g., 10–15 minutes).
- Contains minimal claims:
  - `sub` = internal `userId`
  - `exp`, `iat`
  - optionally `sid` (session id) for correlation/audit

Rationale:
- Stateless verification for API endpoints.
- Small payload reduces exposure risk.

### Refresh Token
- **Opaque random token**, long-lived (e.g., 30 days).
- Stored only as a **hash** in DB (like passwords).
- Rotated on every refresh.

Rotation flow:
1. Client calls `POST /auth/refresh` with refresh token.
2. Server hashes it and finds active session.
3. If valid:
   - generate new refresh token
   - update session with new `refreshTokenHash`
   - optionally set `replacedByTokenHash` to enable replay detection
4. Return new access + refresh tokens.

Short overlap window:
- The previous refresh token remains valid for `REFRESH_TOKEN_OVERLAP_SECONDS` (default: 30s) to tolerate retries or parallel requests.
- The session stores `previousRefreshTokenHash` and `previousRefreshTokenExpiresAt` and accepts the old token only within this window.
- If the old token is used after the overlap expires, the session is revoked and `INVALID_REFRESH` is returned.

Replay detection (optional but planned) [planned]:
- Current behavior: using a previous token after the overlap window revokes the **current session**.
- Planned: richer replay detection signals (e.g., tracking replaced token hashes) and optional user-wide revocation.

Revocation:
- `POST /auth/logout` revokes **only** the session that matches the presented refresh token hash (no user-wide revocation).
- Refresh replay beyond the overlap window also revokes **only that session**.
- Optional endpoints to revoke other sessions [planned]:
  - `GET /me/sessions`
  - `DELETE /me/sessions/:id`
  - `POST /me/sessions/revoke-all`

Tradeoff:
- Refresh tokens become stateful (DB lookup required), but it enables immediate logout and session control, which is essential for “across devices”.

---

## 5) Social Login Strategy

### Industry-standard model
- **One internal user** can have **many linked identities**:
  - Credentials (optional)
  - Multiple OAuth accounts (Google/Facebook/X)

### Linking policy (chosen for simplicity + safety)
**Account linking only happens for logged-in users.**  
No auto-linking based on email for unauthenticated flows.

Reasons:
- Avoids account-takeover risks from providers with missing/unreliable email verification.
- Keeps callback logic simple and deterministic across providers.
- Clearly matches “link endpoints require auth” concept.

### Provider login flow (unauthenticated)
OAuth callback decision tree for `/auth/oauth/:provider/callback`:
1. If `(provider, providerUserId)` exists:
   - log in associated `userId` (create session)
2. Else if provider returned an email that matches an existing user:
   - return **409 Conflict** with an actionable message:
     - “Account exists. Log in first and link this provider from settings.”
3. Else:
   - create new `User` + `OAuthAccount`
   - create session and return tokens

### Signed-in provider linking flow (authenticated) [planned]
Link endpoints (require valid access token):
- `GET /me/oauth/:provider/start` → redirect to provider
- `GET /me/oauth/:provider/callback` → link identity

Link callback rules [planned]:
1. If `(provider, providerUserId)` is already linked to another user:
   - **409 Conflict**
2. Else:
   - create `OAuthAccount` for current `userId`
   - optionally sync profile fields (name/picture/email if available)

### Provider adapter interface (conceptual)
Each provider implementation should expose:
- `getAuthorizationUrl(...)`
- `exchangeCodeForTokens(...)`
- `getUserProfile(...)` returning:
  - `providerUserId`
  - `email?`, `emailVerified?`
  - `name?`, `pictureUrl?`

This allows adding more providers without redesigning core logic.

---

## 6) API Endpoints (Planned)

### Auth (credentials)
- `POST /auth/register`
  - body: `{ email, password, name? }`
- `POST /auth/login`
  - body: `{ email, password }`
- `POST /auth/refresh`
  - body: `{ refreshToken }`
- `POST /auth/logout`
  - body: `{ refreshToken }` or uses authenticated session context
- `GET /me`
  - auth: `Authorization: Bearer <accessToken>`

### Social OAuth (login)
- `GET /auth/oauth/:provider/start`
  - redirects to provider consent page
- `GET /auth/oauth/:provider/callback`
  - handles `code` + `state`, exchanges, logs user in, returns tokens

### Social OAuth (linking; requires auth) [planned]
- `GET /me/oauth/:provider/start`
- `GET /me/oauth/:provider/callback`

### Optional add credentials (future or if time allows) [planned]
- `POST /me/credentials`
  - body: `{ password }`

Error shape (consistent):
```json
{ "error": "SOME_CODE", "message": "Human readable message" }
```

Error codes (current):
- `VALIDATION_ERROR` - request validation failed (Zod)
- `BAD_REQUEST`, `UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`, `INTERNAL`
- `RATE_LIMITED` - rate limiter rejection
- `AUTH_REQUIRED`, `AUTH_INVALID`
- `USER_NOT_FOUND`
- `EMAIL_EXISTS`, `INVALID_CREDENTIALS`, `INVALID_REFRESH`
- `PROVIDER_NOT_CONFIGURED`, `UNKNOWN_PROVIDER`, `OAUTH_ERROR`, `INVALID_CALLBACK`
- `INVALID_STATE`, `MISSING_PKCE_VERIFIER`
- `EMAIL_EXISTS_NEEDS_LINKING`

---

## 7) OAuth 2.0 / OpenID Connect (OIDC) Security

### Flow

* Use **Authorization Code** flow with **PKCE (Proof Key for Code Exchange)**.
* Use `state` parameter to protect against **Login CSRF** attacks.

### Security Mechanisms (Implemented)

#### 7.1) Login CSRF Protection (State Parameter)

**Attack:** Login CSRF occurs when an attacker tricks a victim into logging into the attacker's account. The attacker initiates an OAuth flow with their own account, then forces the victim's browser to complete the callback. The victim is now logged into the attacker's account without knowing it.

**Protection:** We use a cryptographically random `state` parameter:

1. **Start endpoint** generates a random 24-byte state and stores it in an HttpOnly cookie
2. State is included in the authorization URL sent to the provider
3. **Callback endpoint** compares the returned state with the cookie value
4. If they don't match, the request is rejected with `INVALID_STATE` error

**Implementation details:**
- State is 24 bytes of cryptographic randomness (192 bits of entropy)
- Stored in HttpOnly cookie (JavaScript cannot access)
- SameSite=Lax allows the OAuth redirect while protecting against most CSRF
- Cookie cleared immediately after verification (single-use)

**Testing Login CSRF protection:**
1. Start an OAuth flow to get valid state cookie
2. Manually craft a callback URL with a different state value
3. The callback should fail with "Invalid state parameter" error

#### 7.2) Authorization Code Interception Protection (PKCE)

**Attack:** Authorization Code Interception occurs when an attacker intercepts the authorization code (e.g., through a malicious browser extension, compromised redirect URI, or network attack). Without PKCE, the attacker could exchange this code for tokens.

**Protection:** We use PKCE (RFC 7636) with S256 challenge method:

1. **Start endpoint** generates a random `code_verifier` (32 bytes, base64url)
2. Computes `code_challenge = SHA256(code_verifier)` (base64url)
3. Sends `code_challenge` to provider in authorization request
4. Stores `code_verifier` in HttpOnly cookie
5. **Callback endpoint** sends original `code_verifier` when exchanging the code
6. Provider verifies that `SHA256(code_verifier) == code_challenge`

**Why this works:** Even if an attacker intercepts the authorization code, they cannot exchange it without the `code_verifier`, which is stored securely in the victim's cookie (inaccessible to the attacker).

**Implementation details:**
- Code verifier is 32 bytes of cryptographic randomness (256 bits)
- Stored in HttpOnly cookie (separate from state)
- Uses S256 method (SHA-256) as recommended by RFC 7636
- Cookie cleared immediately after use

**Testing PKCE protection:**
1. Start an OAuth flow and note the code_challenge in the URL
2. Complete the flow normally through Google
3. Try to replay the callback with a different/missing code_verifier
4. The token exchange will fail at Google's server

### State and Verifier Storage

* Stored in short-lived HttpOnly cookies:
    * `oauth_state` - CSRF state parameter
    * `oauth_pkce_verifier` - PKCE code verifier
* Cookie configuration:
    * `HttpOnly: true` - Not accessible to JavaScript
    * `SameSite: Lax` - Allows OAuth redirects, blocks cross-site POST
    * `Secure: true` in production - Only sent over HTTPS
    * `maxAge: 10 minutes` - Expires if flow not completed
    * `path: /` - Available to callback endpoint

Tradeoff:

* Cookies are simplest for browser-based OAuth callbacks
* No database table or TTL cleanup needed
* Works across server restarts (stateless)

---

## 8) Security Considerations (Compliance Requirement)

### Password security

* Hash passwords using **Argon2** (or bcrypt if needed).
* Enforce password policy (length, complexity as required).
* Never log passwords or hashes.
* Email verification is not required in the current implementation; it should be added for production [planned].

### Token security

* Use HTTPS in production (documented).
* Access tokens are short-lived; refresh tokens are rotated.
* Store refresh tokens only as hashes in DB.
* On suspected replay:
    * revoke session (and optionally all sessions).

### Cross-Site Request Forgery (CSRF)

* OAuth callback: `state` verification prevents CSRF.
* For refresh/logout:
    * If tokens are passed in JSON headers/body (not cookies), CSRF risk is minimal.
    * If later moving refresh tokens to cookies, CSRF mitigation must include SameSite + CSRF tokens.

Explanation:
- Cross-Site Request Forgery (CSRF) is when a malicious site tricks a logged-in browser into sending requests without user intent by reusing existing cookies.

### Cross-Site Scripting (XSS)

* Avoid storing tokens in browser-accessible storage in real apps.
* For the demo, tokens may be returned in JSON; document that production should prefer HttpOnly cookies for refresh tokens.

Explanation:
- Cross-Site Scripting (XSS) is when an attacker injects JavaScript into a page to steal tokens or act as the user.

### Input validation

* Use **Zod** to validate request bodies and query params (especially auth endpoints and OAuth callback inputs).

### SQL injection

* Use **Prisma** ORM (parameterized queries) to avoid raw SQL concatenation.
* Avoid `$queryRaw` unless strictly needed; if used, only with parameter binding.

### Rate limiting / brute force

* Apply rate limiting on:
    * `/auth/login`
    * `/auth/register`
    * `/auth/refresh` (careful not to DoS legitimate users)

Explanation:
- Brute force attacks try many passwords or tokens until one works; rate limiting reduces the speed of guessing.
- Implementation: `express-rate-limit` with a 60s window and `max: 20` requests per IP for auth endpoints. Uses standard rate limit headers and returns `RATE_LIMITED` on violation.

### Secrets management

* Store provider secrets and signing keys in environment variables.
* Avoid committing secrets; provide `.env.example`.

---

## 9) Observability Strategy

### Metrics (Prometheus) [planned]

Instrumentation via `prom-client` exposing a `/metrics` endpoint for Prometheus scraping.

#### Business & Product Metrics
Auth data provides direct insight into user acquisition and engagement:

| Metric | Business Question Answered |
|--------|---------------------------|
| `auth_registrations_total{provider}` | Which signup methods drive acquisition? |
| `auth_registration_started_total` vs `_completed_total` | Where is the signup funnel leaking? |
| `auth_logins_total{type="returning"}` | What's our daily active user count? |
| `auth_logins_total{provider}` | Should we invest in more OAuth providers or deprecate low-usage ones? |
| `auth_password_resets_total` | Is password friction hurting UX? Should we push passwordless? |

These metrics enable **A/B testing** during migrations (e.g., comparing new auth system vs legacy) and data-driven product decisions.

#### Operational Metrics
Standard RED (Rate, Errors, Duration) for system health:

* `auth_request_duration_seconds{endpoint}` — latency histogram (p50/p95/p99)
* `auth_errors_total{endpoint, code}` — error rate by type
* `auth_refresh_success_total` / `auth_refresh_failure_total{reason}`
* `auth_replay_detections_total` — security anomaly signal

#### Infrastructure Metrics
* Node.js defaults via `collectDefaultMetrics()`: heap, event loop lag, GC pauses
* DB connection pool saturation

### Logging (Implemented)

Structured JSON logs via `pino` / `pino-http`.

#### Log Output
Logs are written to **stdout** (standard output). The application doesn't store logs itself—Docker or the hosting platform captures them:

* **Development**: View with `docker compose logs app`
* **Production**: Platform routes logs to a log aggregator (CloudWatch, ELK, Loki, etc.)

#### Request Logging
* Automatic HTTP request/response logging (method, URL, status, response time)
* Request ID generation/propagation (`x-request-id` header) for correlation
* Request ID returned in logs for debugging

#### Error Logging
* All errors logged with full stack traces via `req.log.error()`
* Server errors (5xx) logged at `error` level
* Client errors (4xx) and validation failures logged at `warn` level

#### Redaction
* Never log: tokens, passwords, OAuth codes, cookies, authorization headers

#### Audit Events (Future) [planned]
Security-sensitive operations to be logged with context:
* Login success/failure (with IP, user agent)
* Session refresh / rotation
* Logout
* OAuth provider link/unlink
* Replay detection / suspicious activity

### Error Tracking (Production) [planned]

For production deployments, integrating an error tracking service (e.g., Sentry) would provide:
* Automatic error grouping and deduplication
* Release-based regression detection
* Real-time alerting on new error types

For this implementation, errors are logged via pino with full stack traces.

### Alerting

Alert rules configured in Prometheus Alertmanager or Grafana:
* **Security alerts**: spike in login failures (brute force signal), replay detections, 5xx errors
* **Business alerts**: registration drop-off exceeds threshold, OAuth provider failure rate
* **Operational alerts**: latency p99 exceeds SLO, error budget burn rate

Notifications routed to Slack for warnings, PagerDuty for critical incidents.

---

## 10) Testing Plan

### Integration tests (required)

**Interpretation:** integration tests **must** run in a dedicated **test-runner** container that behaves like an external client. No `docker exec app npm test`. The test container makes real HTTP calls to the API service over the Docker network and exits with a pass/fail code.

**Execution flow (Compose):**
- `docker compose up -d db app`
- `docker compose run --rm test`
  - or `docker compose up --build --exit-code-from test test`

**Readiness requirement:**
- The test container must wait until the **app** (and DB) are ready.
- Use one of:
  - **app healthcheck** (e.g., `GET /healthz`) + `depends_on` with `condition: service_healthy`
  - a **wait script** in the test container that polls `/healthz` before running tests

**Minimum coverage (happy-path email/password):**
- register → login → access `/me` → refresh → access `/me` again → logout → refresh fails

---

## 10.1) Deliverable Checkpoints

### Checkpoint 1: Credential auth flow (dockerized + integration tested)
- Normal email/password auth flow working end-to-end.
- Dockerized and tested from a separate `test` container (no `docker exec`).
- Includes readiness checks (`/healthz`) and Compose test-runner behavior.

### Checkpoint 2: Google auth flow + provider abstraction (stubbed tests) ✅
- Google OAuth flow implemented with required DB tables/fields.
- Provider interface abstracted to support additional providers.
- Integration testing stubbed/mocked (no real Google auth in CI), with documented manual verification steps.

**Implemented Security Features:**
- **Login CSRF Protection**: State parameter stored in HttpOnly cookie, verified on callback
- **Code Interception Protection**: PKCE with S256 challenge method
- **Secure Cookie Configuration**: HttpOnly, SameSite=Lax, Secure in production

**Files Added:**
- `src/lib/oauth/` - OAuth provider abstraction layer
  - `types.ts` - Provider interface definitions
  - `pkce.ts` - PKCE implementation (code verifier/challenge generation)
  - `config.ts` - OAuth environment configuration
  - `google.ts` - Google OIDC provider implementation
  - `index.ts` - Provider registry and exports
- `src/routes/oauth.ts` - OAuth endpoints with security protections
- `prisma/schema.prisma` - Added `OAuthAccount` model

**Endpoints Added:**
- `GET /auth/oauth/:provider/start` - Initiates OAuth flow with CSRF state and PKCE
- `GET /auth/oauth/:provider/callback` - Handles callback, verifies state, exchanges code

**Testing:** See `README.md` for manual testing instructions including security verification steps.

### Checkpoint 3: Facebook auth flow (stubbed tests)
- Facebook OAuth flow implemented using the shared provider abstraction.
- Uses the same DB structures/patterns as the Google flow.
- Integration testing stubbed/mocked, with documented manual verification steps.

### Social login tests

* Not fully automated (interactive third-party OAuth).
* Unit test provider adapter logic where possible (URL building, parsing).
* Document manual verification steps.

---

## 11) Dockerization and Developer Experience

### Docker Compose

* Services:
    * `db` (Postgres)
    * `app` (auth service)
      * exposes `/healthz` for readiness
      * healthcheck configured in Compose
    * `test` (separate test-runner container)
      * runs `npm test` and exits with pass/fail code
      * depends on `app` health or uses a wait script to poll `/healthz`

### Dockerfile

* Multi-stage build (optional).
* Ensure Prisma client generation is included.
* Run migrations on startup or via a dedicated migration command.

### Makefile/justfile (required)

Targets:

* `make deps` / `make doctor` (checks host deps like Docker)
* `make up` / `make down`
* `make migrate`
* `make test` (runs tests in separate container)
* `make lint` (optional)
* `make fmt` (optional)

---

## 12) Tradeoffs and Rationale Summary

### Explicit linking only (no auto-merge by email)

**Pros**

* Simplest and safest across many providers.
* Avoids account takeover via email-based linking.
* Clear 409 behavior for conflicts.

**Cons**

* Slightly more friction when a user first signs up with credentials then tries provider login later (must log in first to link).

### JWT access + opaque refresh

**Pros**

* Fast stateless auth on API calls.
* Strong session control (revoke, rotate, detect replay).
* Easier to reason about “SSO across devices”.

**Cons**

* Requires DB lookup on refresh.
* More moving parts than “all JWT”.

### No frontend requirement

**Pros**

* Matches take-home constraints; Postman/browser demo is sufficient.
* Keeps scope focused on backend correctness.

**Cons**

* OAuth flows still require a browser redirect step for consent.

---

## 13) Assumptions

* The platform is API-first; clients may include web and mobile.
* Provider secrets will be provided via env vars for local demo.
* Redirect URIs will be `http://localhost:<port>/...` for local testing.
* The required integration tests focus on credential flow; OAuth provider flows are validated manually and described in README.

---