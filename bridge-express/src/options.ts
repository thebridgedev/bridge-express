/** A flag requirement: one flag, any of several, or all of several. */
export type FeatureFlagRequirement = string | { any: string[] } | { all: string[] };

/**
 * A rule for the routes `bridgeMiddleware` checks. The keys are the same in every Bridge package (naming table D1):
 * `match`, `public`, `featureFlag`, and an API's own `method`. The first rule that matches a request decides it.
 */
export interface RouteRule {
  /**
   * A path, with `*` for one segment and `**` for any number. Matched against the request's path as a router reads
   * it (query left off, repeated slashes collapsed, each segment decoded), ignoring case and a trailing slash, as
   * Express's default router does.
   */
  match: string;
  /** Limit the rule to one HTTP method. */
  method?: string;
  /**
   * Open to everyone, signed in or not. Without it the route needs a valid credential, whatever `defaultAccess` says.
   * A credential that comes is still checked; one that does not check out is ignored, never trusted.
   */
  public?: boolean;
  /**
   * The flag (or flags) that must be on for the caller. It is also what lets a key in: a key on a route no flag gates
   * is refused (403 `KEY_ROUTE_NOT_OPEN`) unless the route is public.
   */
  featureFlag?: FeatureFlagRequirement;
}

/** How `bridgeMiddleware` checks the requests it sees. */
export interface BridgeMiddlewareOptions {
  /** Routes listed in one place: who may call them and the flag they need. */
  rules?: RouteRule[];
  /** Routes no rule mentions are `protected` (a credential is needed) or `public`. @default 'protected' */
  defaultAccess?: 'public' | 'protected';
  /**
   * Check writes (POST, PUT, PATCH, DELETE) against a revocation list at most `strictLagMs` behind, so a removed member
   * or an ended session cannot write in the seconds after. @default true
   */
  strictWrites?: boolean;
  /** The route that lets a person upgrade, named in a `402` refusal (`fix`). @default '/subscription' */
  manageRoute?: string;
  /** Log what is decided. Never logs a credential. @default false */
  debug?: boolean;
}

export const BRIDGE_DEFAULTS = {
  manageRoute: '/subscription',
  defaultAccess: 'protected' as const,
  strictWrites: true,
} as const;
