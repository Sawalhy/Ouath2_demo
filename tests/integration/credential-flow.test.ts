// Base URL for the API under test (set by docker-compose in the test container).
const baseUrl = process.env.BASE_URL || "http://app:3000";

type Json = Record<string, unknown>;

// Helper to send JSON POST requests and parse JSON responses.
async function post(path: string, body: Json) {
  const res = await fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

// Helper to send authorized GET requests and parse JSON responses.
async function get(path: string, accessToken: string) {
  const res = await fetch(`${baseUrl}${path}`, {
    headers: { authorization: `Bearer ${accessToken}` },
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

// Minimal assertion helper for the integration flow.
function expect(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(message);
  }
}

// End-to-end happy-path with explicit token handoffs between calls:
// register issues access+refresh -> /me uses access -> login issues new refresh ->
// refresh trades refresh for rotated tokens -> /me uses new access -> logout revokes refresh.
async function run() {
  const email = `test-${Date.now()}@example.com`;
  const password = "Passw0rd!123";

  // Register a new user; API hands back access + refresh tokens for this session.
  const register = await post("/auth/register", { email, password, name: "Test" });
  expect(register.status === 201, `register failed: ${JSON.stringify(register)}`);
  const accessToken = register.json.accessToken as string;
  const refreshToken = register.json.refreshToken as string;
  expect(Boolean(accessToken), "register missing access token");
  expect(Boolean(refreshToken), "register missing refresh token");

  // Handoff: use the access token from /auth/register to call /me.
  const me1 = await get("/me", accessToken);
  expect(me1.status === 200, `me1 failed: ${JSON.stringify(me1)}`);
  expect(me1.json.email === email, "me1 email mismatch");

  // Log in again to create a fresh session; this hands back a new refresh token.
  const login = await post("/auth/login", { email, password });
  expect(login.status === 200, `login failed: ${JSON.stringify(login)}`);
  const loginRefreshToken = login.json.refreshToken as string;

  // Handoff: send the login refresh token to /auth/refresh to rotate it and get new tokens.
  const refresh = await post("/auth/refresh", { refreshToken: loginRefreshToken });
  expect(refresh.status === 200, `refresh failed: ${JSON.stringify(refresh)}`);
  const refreshedAccessToken = refresh.json.accessToken as string;
  const refreshedRefreshToken = refresh.json.refreshToken as string;
  expect(Boolean(refreshedAccessToken), "refresh missing access token");
  expect(Boolean(refreshedRefreshToken), "refresh missing refresh token");

  // Handoff: use the refreshed access token to call /me.
  const me2 = await get("/me", refreshedAccessToken);
  expect(me2.status === 200, `me2 failed: ${JSON.stringify(me2)}`);

  // Handoff: send the refreshed refresh token to /auth/logout to revoke it.
  const logout = await post("/auth/logout", { refreshToken: refreshedRefreshToken });
  expect(logout.status === 200, `logout failed: ${JSON.stringify(logout)}`);

  // Handoff check: using the revoked refresh token should now fail.
  const refreshAfterLogout = await post("/auth/refresh", { refreshToken: refreshedRefreshToken });
  expect(refreshAfterLogout.status === 401, "refresh after logout should fail");

  console.log("Integration test passed");
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
