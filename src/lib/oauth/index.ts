/**
 * OAuth Module Entry Point
 *
 * Provides a registry of available OAuth providers and helper functions.
 */

export * from "./types";
export * from "./pkce";
export * from "./config";
export { googleProvider } from "./google";
export { facebookProvider } from "./facebook";

import { OAuthProvider } from "./types";
import { googleProvider } from "./google";
import { facebookProvider } from "./facebook";
import { isProviderConfigured } from "./config";

/**
 * Registry of all available OAuth providers
 */
const providers: Record<string, OAuthProvider> = {
  google: googleProvider,
  facebook: facebookProvider,
};

/**
 * Get an OAuth provider by name.
 * Returns undefined if provider doesn't exist or isn't configured.
 */
export function getProvider(name: string): OAuthProvider | undefined {
  const provider = providers[name];
  if (!provider) return undefined;
  if (!isProviderConfigured(name)) return undefined;
  return provider;
}

/**
 * Get list of configured provider names
 */
export function getConfiguredProviders(): string[] {
  return Object.keys(providers).filter(isProviderConfigured);
}
