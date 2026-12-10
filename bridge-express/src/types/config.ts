/**
 * Feature flag requirement - can be a single flag, any of multiple flags, or all of multiple flags
 */
export type FeatureFlagRequirement =
  | string
  | { any: string[] }
  | { all: string[] };

/**
 * Who may reach a route at all.
 * ANONYMOUS     — no authentication required
 * AUTHENTICATED — any valid credential (user JWT or API token)
 *
 * Anything finer than "signed in" is a flag: set `featureFlag` on the rule
 * and give the flag a rule on a privilege (`privileges contains "USER_WRITE"`),
 * a plan feature (`bridge:billing.entitlement.<key> eq true`) or a rollout.
 * An API token's scope is `bridge.protect({ privilege })` (API tokens only).
 */
export type RoutePrivilege = 'ANONYMOUS' | 'AUTHENTICATED';

/**
 * Route rule for centralized guard configuration.
 * Provide either `path` (REST) or `graphqlOperation` (GraphQL) — or both.
 */
export interface RouteRule {
  /** REST URL wildcard pattern (e.g. "/account/subscription/**") */
  path?: string;
  /** GraphQL operation name, case-sensitive camelCase (e.g. "listUsers") */
  graphqlOperation?: string;
  /** Whether the route needs a signed-in caller: 'ANONYMOUS' or 'AUTHENTICATED'. */
  privilege: RoutePrivilege;
  /**
   * The flag that decides who gets this route. Evaluated for the request's
   * user JWT; the flag's rule says why (privilege, plan feature, rollout).
   * Refuses with 402 `FEATURE_NOT_IN_PLAN` when an upgrade alone would turn it
   * on, otherwise 403 `FEATURE_NOT_PERMITTED` / `FEATURE_OFF` (TBP-756).
   */
  featureFlag?: FeatureFlagRequirement;
}

/**
 * Guard configuration for global or route-based protection
 */
export interface GuardConfig {
  /** Default access level when no rule matches */
  defaultAccess?: 'public' | 'protected';
  /** Route rules for centralized configuration */
  rules?: RouteRule[];
}

/**
 * Bridge configuration
 */
export interface BridgeConfig {
  /**
   * Your Bridge application ID.
   * @default process.env.BRIDGE_APP_ID — required one way or the other
   */
  appId?: string;

  /**
   * Base URL for the Bridge API. All endpoints are derived from this.
   * @default process.env.BRIDGE_API_BASE_URL, else 'https://api.thebridge.dev'
   */
  apiBaseUrl?: string;

  /**
   * Guard configuration
   */
  guard?: GuardConfig;

  /**
   * Enable debug logging
   * @default process.env.BRIDGE_DEBUG === 'true'
   */
  debug?: boolean;

  /**
   * Override the token-introspection URL for API token verification.
   * API tokens are signed with the per-app HS256 secret (which this app never
   * holds), so they are verified by POSTing them to the Bridge rather than
   * locally. Override this in Docker when the container can't reach the public
   * apiBaseUrl.
   * @default {apiBaseUrl}/account/api-token/introspect
   */
  introspectionUrl?: string;

  /**
   * How long (ms) a successful API-token introspection is cached, keyed by
   * token. Trades revocation latency for fewer network calls. `0` disables
   * caching → every request introspects (instant revocation).
   * @default 0
   */
  introspectionCacheTtlMs?: number;

  /**
   * Override the JWKS URL for user JWT verification.
   * Useful in Docker when the container can't reach the public apiBaseUrl.
   * @default {apiBaseUrl}/auth/.well-known/jwks.json
   */
  userJwksUrl?: string;

  /**
   * Billing settings for refusals (TBP-756).
   */
  billing?: BillingConfig;
}

/** Where a refused request tells the user to go to upgrade. */
export interface BillingConfig {
  /**
   * Route of your app's subscription page. Sent as `fix` in a
   * `402 FEATURE_NOT_IN_PLAN` / `402 QUOTA_EXCEEDED` /
   * `403 ENTITLEMENT_REQUIRED` refusal so the frontend can link the user
   * straight to it.
   * @default '/subscription'
   */
  manageRoute?: string;
}

/**
 * Default configuration values
 */
export const BRIDGE_DEFAULTS = {
  // The old API, under /legacy on Bridge 2027 (TBP-1279): the one place this package names its address.
  apiBaseUrl: 'https://api.thebridge.dev/legacy',
  manageRoute: '/subscription',
  debug: false,
  defaultAccess: 'protected' as const,
} as const;

/**
 * Where the old API answers on Bridge 2027 (TBP-1279, owner's decision of 10 Dec 2026): `<api>/legacy/...`. This 0.x
 * package calls only the old API's paths, so its address ends in `/legacy`. Bridge 2027's own paths (`/v2`, discovery)
 * stay at the root: auth-core 0.8.1 strips `/legacy` for them.
 */
export const LEGACY_PATH = '/legacy';

/**
 * The old API's address for any API address a developer gives: its root plus `/legacy`, whether or not it already ends
 * in it (`https://api.thebridge.dev` and `https://api.thebridge.dev/legacy` both give `https://api.thebridge.dev/legacy`).
 */
export function legacyApiBase(apiBaseUrl: string): string {
  return `${bridgeApiRoot(apiBaseUrl)}${LEGACY_PATH}`;
}

/** The API's root, without a trailing slash or `/legacy`: where today's tokens name their issuer (`<root>/auth`). */
export function bridgeApiRoot(apiBaseUrl: string): string {
  const trimmed = apiBaseUrl.replace(/\/+$/, '');
  return trimmed.endsWith(LEGACY_PATH) ? trimmed.slice(0, -LEGACY_PATH.length) : trimmed;
}
