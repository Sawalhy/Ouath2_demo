# Integration Tests

## What these tests are for

The integration tests validate the **credential-based authentication flow**
using real HTTP calls against a running API container and a real Postgres
container. This matches the requirement that tests run from a **separate
container** (external client perspective).

## Where the test lives

- Test file: `tests/integration/credential-flow.test.ts`
- Runner container: `test` service in `docker-compose.yml`

## Flow covered (happy path)

1. **Register** a new user (`POST /auth/register`)
2. **Get profile** with the access token (`GET /me`)
3. **Login** with the same credentials (`POST /auth/login`)
4. **Refresh** the session (`POST /auth/refresh`)
5. **Get profile** with the refreshed access token (`GET /me`)
6. **Logout** (`POST /auth/logout`)
7. **Refresh after logout** should fail with 401

These steps verify:

- Access token issuance and usage
- Refresh token rotation
- Session revocation via logout

## How to run

```
docker compose run --rm test
```

Alternative CI-style command:

```
docker compose up --build --exit-code-from test test
```

The test container waits for `/healthz` before running the test.
