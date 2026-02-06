/**
 * PKCE (Proof Key for Code Exchange) Implementation
 *
 * PKCE protects against authorization code interception attacks by:
 * 1. Generating a random code_verifier on the client
 * 2. Sending a code_challenge (hash of verifier) in the auth request
 * 3. Sending the original code_verifier when exchanging the code
 *
 * This ensures only the original requester can exchange the authorization code.
 */

import crypto from "crypto";

/**
 * Generate a cryptographically random code verifier.
 * RFC 7636 requires 43-128 characters from unreserved URI characters.
 */
export function generateCodeVerifier(): string {
  // 32 bytes = 256 bits of entropy, base64url encoded = 43 chars
  return crypto.randomBytes(32).toString("base64url");
}

/**
 * Generate the code challenge from the code verifier.
 * Uses S256 method (SHA-256 hash, base64url encoded).
 */
export function generateCodeChallenge(verifier: string): string {
  const hash = crypto.createHash("sha256").update(verifier).digest();
  return hash.toString("base64url");
}

/**
 * Generate a cryptographically random state parameter for CSRF protection.
 */
export function generateState(): string {
  return crypto.randomBytes(24).toString("base64url");
}
