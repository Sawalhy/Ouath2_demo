# Run Instructions

This file contains only the run/test steps for the Dockerized setup.

## Prerequisites

- Docker + Docker Compose

## Quick Start with Makefile

A `Makefile` is provided to simplify common operations. Run `make doctor` to verify all dependencies:

```bash
make doctor    # Check Docker, Docker Compose, daemon status, and .env file
```

| Command | Description |
|---------|-------------|
| `make doctor` | Check all dependencies and prompt for installation if missing |
| `make deps` | Alias for doctor + ready message |
| `make up` | Start database and app services |
| `make down` | Stop all services and remove volumes |
| `make test` | Run integration tests in separate container |
| `make test-ci` | CI-style test (builds and exits with status code) |
| `make restart` | Restart app (useful after `.env` changes) |
| `make logs` | View app logs (follow mode) |

**Typical workflow:**
```bash
make deps     # Verify prerequisites
make up       # Start services
make test     # Run tests
make down     # Clean up when done
```

> **Note:** On Windows without WSL, you can run the equivalent `docker compose` commands directly (see sections below).

## Environment

The `.env` file is included with demo credentials for reviewer convenience.

> ⚠️ **Note:** In production, `.env` should never be committed to version control. Use environment variables, a secrets manager, or `.env.local` instead.

## Start the services

```
docker compose up -d db app
```

The `app` service exposes `/healthz` for readiness checks.

## Run integration tests (separate container)

```
docker compose run --rm test
```

Alternative CI-style command:

```
docker compose up --build --exit-code-from test test
```

The `test` container waits for `/healthz` (or uses Compose healthcheck) and exits
with the pass/fail status code.

---

## OAuth Providers

Google OAuth credentials are pre-configured in the `.env` file for demo purposes.

---

## Testing Google OAuth Flow

### Happy Path Scenarios

#### Scenario 1: New User Signs Up with Google

1. Open in browser:
   ```
   http://localhost:3000/auth/oauth/google/start
   ```

2. Complete Google consent flow

3. **Expected result** (HTTP 201):
   ```json
   {
     "accessToken": "eyJ...",
     "refreshToken": "...",
     "user": {
       "id": "uuid",
       "email": "your@email.com",
       "name": "Your Name",
       "pictureUrl": "https://..."
     },
     "isNewUser": true
   }
   ```

#### Scenario 2: Existing User Logs In Again

1. Repeat the OAuth flow from Scenario 1

2. **Expected result** (HTTP 200):
   ```json
   {
     "accessToken": "eyJ...",
     "refreshToken": "...",
     "user": {
       "id": "same-uuid-as-before",
       "email": "your@email.com",
       "name": "Your Name",
       "pictureUrl": "https://..."
     },
     "isNewUser": false
   }
   ```

#### Scenario 3: Access Protected Resource with Token

```bash
curl http://localhost:3000/me \
  -H "Authorization: Bearer <accessToken>"
```

**Expected result** (HTTP 200):
```json
{
  "id": "uuid",
  "email": "your@email.com",
  "name": "Your Name",
  "pictureUrl": "https://..."
}
```

#### Scenario 4: Refresh Token After Google Login

```bash
curl -X POST http://localhost:3000/auth/refresh \
  -H "Content-Type: application/json" \
  -d '{"refreshToken": "<refreshToken>"}'
```

**Expected result** (HTTP 200):
```json
{
  "accessToken": "eyJ...(new)",
  "refreshToken": "...(new, rotated)"
}
```

#### Scenario 5: Logout

```bash
curl -X POST http://localhost:3000/auth/logout \
  -H "Content-Type: application/json" \
  -d '{"refreshToken": "<refreshToken>"}'
```

**Expected result** (HTTP 200):
```json
{
  "ok": true
}
```

After logout, refreshing with the same token should fail with `INVALID_REFRESH`.

---


### OAuth Flow Endpoints Reference

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/auth/oauth/google/start` | GET | Initiates Google OAuth flow, redirects to Google |
| `/auth/oauth/google/callback` | GET | Handles Google's callback, returns tokens |

---

## Testing Facebook OAuth Flow

### Happy Path Scenarios

#### Scenario 1: New User Signs Up with Facebook

1. Open in browser:
   ```
   http://localhost:3000/auth/oauth/facebook/start
   ```

2. Complete Facebook consent flow

3. **Expected result** (HTTP 201):
   ```json
   {
     "accessToken": "eyJ...",
     "refreshToken": "...",
     "user": {
       "id": "uuid",
       "email": "your@email.com",
       "name": "Your Name",
       "pictureUrl": "https://..."
     },
     "isNewUser": true
   }
   ```

#### Scenario 2: Existing User Logs In Again

1. Repeat the OAuth flow from Scenario 1

2. **Expected result** (HTTP 200):
   ```json
   {
     "accessToken": "eyJ...",
     "refreshToken": "...",
     "user": {
       "id": "same-uuid-as-before",
       "email": "your@email.com",
       "name": "Your Name",
       "pictureUrl": "https://..."
     },
     "isNewUser": false
   }
   ```

#### Scenario 3: Access Protected Resource with Token

```bash
curl http://localhost:3000/me \
  -H "Authorization: Bearer <accessToken>"
```

**Expected result** (HTTP 200):
```json
{
  "id": "uuid",
  "email": "your@email.com",
  "name": "Your Name",
  "pictureUrl": "https://..."
}
```

#### Scenario 4: Refresh Token After Facebook Login

```bash
curl -X POST http://localhost:3000/auth/refresh \
  -H "Content-Type: application/json" \
  -d '{"refreshToken": "<refreshToken>"}'
```

**Expected result** (HTTP 200):
```json
{
  "accessToken": "eyJ...(new)",
  "refreshToken": "...(new, rotated)"
}
```

#### Scenario 5: Logout

```bash
curl -X POST http://localhost:3000/auth/logout \
  -H "Content-Type: application/json" \
  -d '{"refreshToken": "<refreshToken>"}'
```

**Expected result** (HTTP 200):
```json
{
  "ok": true
}
```

After logout, refreshing with the same token should fail with `INVALID_REFRESH`.


### Facebook OAuth Endpoints Reference

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/auth/oauth/facebook/start` | GET | Initiates Facebook OAuth flow, redirects to Facebook |
| `/auth/oauth/facebook/callback` | GET | Handles Facebook's callback, returns tokens |

### Troubleshooting

#### Google Issues

**"Provider 'google' is not configured"**
- Ensure `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are set in `.env`
- Restart the app container after changing env vars

**"redirect_uri_mismatch" from Google**
- Verify the redirect URI in Google Console matches exactly:
  `http://localhost:3000/auth/oauth/google/callback`
- Check for trailing slashes or http vs https mismatches

**"Invalid state parameter"**
- Cookies may have been cleared or expired (10 minute timeout)
- Try starting a fresh OAuth flow

**Google returns "access_denied"**
- User declined consent
- App may need to be verified for production use

#### Facebook Issues

**"Provider 'facebook' is not configured"**
- Ensure `FACEBOOK_CLIENT_ID` and `FACEBOOK_CLIENT_SECRET` are set in `.env`
- Restart the app container after changing env vars

**"redirect_uri_mismatch" or "URL blocked" from Facebook**
- Verify the redirect URI in Facebook Developer Console matches exactly:
  `http://localhost:3000/auth/oauth/facebook/callback`
- Make sure "Valid OAuth Redirect URIs" is configured in Facebook Login settings
- Check for trailing slashes or http vs https mismatches

**"App not active"**
- In Facebook Developer Console, make sure your app is in "Live" mode (toggle at top of dashboard)
- Or add yourself as a test user in Roles → Test Users

**Facebook returns "access_denied"**
- User declined consent
- App may require App Review for certain permissions

**"Invalid state parameter"**
- Cookies may have been cleared or expired (10 minute timeout)
- Try starting a fresh OAuth flow

**No email returned from Facebook**
- User may have signed up without email or declined email permission
- This is handled gracefully; user will be created without email
