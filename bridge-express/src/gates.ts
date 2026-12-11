import { randomUUID } from 'node:crypto';
import { BridgeRefusal, entitlementFlag, isLimitReached, quotaExceededBody, type Actor, type UsageHold } from '@nebulr-group/bridge-auth-core/server';
import type { Bridge } from './bridge';
import { BRIDGE_DEFAULTS, type FeatureFlagRequirement } from './options';
import { quotaUnavailableReason } from './quota-unavailable';
import { answerRefusal, billingLockedFrom, featureRefusal, misconfigured, unmetFlag, type ResponseLike } from './refusal';
import { bridgeOf, bridgeStateOf, type BridgeRequestState, type RequestLike } from './request-context';

/** An Express middleware, typed by what it reads. */
export type BridgeHandler = (request: RequestLike, response: ResponseLike & { once?(event: string, listener: () => void): unknown }, next: (error?: unknown) => void) => void;

/** The response events the quota middleware listens to: Express's and Node's own. */
type Watched = ResponseLike & { once?(event: string, listener: () => void): unknown; writableFinished?: boolean };

const manageRouteOf = new WeakMap<object, string>();

/** The bridge and its decision for this request, or a refusal saying the bridge middleware has to run first. */
function decidedFor(request: RequestLike, what: string): { bridge: Bridge; state: BridgeRequestState } {
  const bridge = bridgeOf<Bridge>(request);
  const state = bridgeStateOf(request);
  if (bridge === undefined || state === undefined) {
    throw misconfigured(`${what} runs after the bridge middleware: put \`app.use(bridge)\` (or \`bridge\` earlier in this route) before it.`);
  }
  return { bridge, state };
}

function fail(response: ResponseLike, next: (error?: unknown) => void, error: unknown): void {
  if (error instanceof BridgeRefusal) answerRefusal(response, error);
  else next(error);
}

/** The verified caller, acting in a workspace; 401 when there is none (a quota belongs to a workspace). */
function workspaceActor(state: BridgeRequestState): Actor {
  const actor = state.actor;
  if (actor === null || actor.workspaceId === null) {
    throw new BridgeRefusal(401, { statusCode: 401, error: 'Unauthorized', message: 'A signed-in workspace user is required' });
  }
  return actor;
}

function succeeded(response: ResponseLike): boolean {
  return response.statusCode >= 200 && response.statusCode < 300;
}

/** Runs `then` once the response finished (`true`) or the client went away first (`false`). */
function afterResponse(response: Watched, then: (finished: boolean) => void): void {
  let done = false;
  const once = (finished: boolean) => () => {
    if (done) return;
    done = true;
    then(finished && succeeded(response));
  };
  response.once?.('finish', once(true));
  response.once?.('close', once(response.writableFinished === true));
}

/**
 * Lets the request through only when the flag (or `{ any }` / `{ all }` of flags) is on for the caller the bridge
 * middleware verified. Every gate is a flag: the flag's rule in Bridge says why (a privilege, a plan feature, a
 * rollout), so the code never reads a role, a privilege or the plan.
 *
 * Refuses with `402 FEATURE_NOT_IN_PLAN` when the plan is what keeps the flag off, else `403 FEATURE_OFF`. Runs after
 * the bridge middleware. A key reaches a route only when the route's rule names its flag, or the rule makes the route
 * public: put a key's gate in `rules`.
 *
 * @example
 *   app.get('/reports', requireFlag('reports'), handler);
 */
export function requireFlag(requirement: FeatureFlagRequirement): BridgeHandler {
  return (request, response, next) => {
    let decided: { bridge: Bridge; state: BridgeRequestState };
    try {
      decided = decidedFor(request, 'requireFlag');
    } catch (error) {
      fail(response, next, error);
      return;
    }
    decided.state.flags().then(
      (flags) => {
        const unmet = unmetFlag(flags, requirement);
        if (unmet === null) next();
        else answerRefusal(response, featureRefusal(flags, unmet, manageRouteOf.get(decided.bridge) ?? BRIDGE_DEFAULTS.manageRoute));
      },
      (error: unknown) => fail(response, next, error),
    );
  };
}

/** The workspace a `current` count is asked about. From the verified caller only. */
export interface QuotaWorkspace {
  /** Verified workspace id. */
  id: string;
  /** Verified person id ('' for a key). */
  userId: string;
  /** The verified caller. */
  actor: Actor;
  /** The incoming request. */
  request: RequestLike;
}

/** Counts how many exist right now for this workspace. */
export type QuotaCounter = (workspace: QuotaWorkspace) => number | Promise<number>;

export interface RequireQuotaOptions {
  /** Gauge mode, for things that exist and free room when deleted: your own count; after a 2xx the gauge is set to it. Leave out for a counter. */
  current?: QuotaCounter;
}

export interface SyncQuotaOptions {
  /** Your count after the handler ran; the gauge is set to it after a 2xx. */
  current: QuotaCounter;
}

/**
 * Outside production, a response from a route that counts a metric says so, so the browser SDK can warn in
 * development when the page also reports that metric. Never sent when `NODE_ENV=production`.
 */
export const USAGE_COUNTED_HEADER = 'X-Bridge-Usage-Counted';

function markCounted(response: ResponseLike, metric: string): void {
  if (process.env['NODE_ENV'] === 'production') return;
  try {
    const current = (name: string): string => {
      const raw = response.getHeader?.(name);
      return Array.isArray(raw) ? raw.join(', ') : typeof raw === 'string' ? raw : '';
    };
    const merge = (existing: string, add: string) => [...new Set([...existing.split(',').map((value) => value.trim()).filter(Boolean), add])].join(', ');
    response.setHeader(USAGE_COUNTED_HEADER, merge(current(USAGE_COUNTED_HEADER), metric));
    response.setHeader('Access-Control-Expose-Headers', merge(current('Access-Control-Expose-Headers'), USAGE_COUNTED_HEADER));
  } catch {
    /* a development hint never breaks the request */
  }
}

async function countOf(metric: string, counter: QuotaCounter, actor: Actor, request: RequestLike): Promise<number> {
  const value = await counter({ id: actor.workspaceId ?? '', userId: actor.personId ?? '', actor, request });
  if (!Number.isInteger(value) || value < 0) throw new Error(`[bridge] the count for '${metric}' must be an integer >= 0, got ${String(value)}`);
  return value;
}

function unavailable(metric: string, error: unknown, action: 'count' | 'check'): BridgeRefusal {
  const why = quotaUnavailableReason(metric, error, action);
  console.warn(`[bridge] Quota for "${metric}" refused (fail-closed): ${why.message}${why.detail === undefined ? '' : ` (Bridge said: ${why.detail})`}`);
  return new BridgeRefusal(503, { statusCode: 503, code: 'QUOTA_UNAVAILABLE', reason: why.reason, message: why.message, metric });
}

/** Sets a gauge, never failing the response: the thing was already made or deleted. */
async function setGauge(bridge: Bridge, actor: Actor, metric: string, counter: QuotaCounter, request: RequestLike): Promise<void> {
  try {
    const countedAt = new Date();
    bridge.server.usage.set(actor, metric, await countOf(metric, counter, actor, request), { countedAt });
  } catch (error) {
    console.warn(`[bridge] Could not record "${metric}" after the request: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/** How often a confirm is asked before the unit is counted another way: Bridge counts a confirm once. */
const CONFIRM_ATTEMPTS = 3;

async function settle(bridge: Bridge, actor: Actor, held: UsageHold, ok: boolean, counter: QuotaCounter | undefined, request: RequestLike): Promise<void> {
  if (!ok) {
    try {
      await held.giveBack();
    } catch (error) {
      console.warn(`[bridge] Could not give back the unit held for "${held.metric}"; Bridge gives it back itself in ${String(held.expiresInSeconds)} s: ${error instanceof Error ? error.message : String(error)}`);
    }
    return;
  }
  let gauge: { level: number; countedAt: Date } | undefined;
  if (counter !== undefined) {
    const countedAt = new Date();
    try {
      gauge = { level: await countOf(held.metric, counter, actor, request), countedAt };
    } catch {
      gauge = undefined;
    }
  }
  let withLevel = gauge !== undefined;
  for (let attempt = 1; attempt <= CONFIRM_ATTEMPTS; attempt++) {
    try {
      const answer: { level?: unknown } | void = await (withLevel ? held.confirm(gauge) : held.confirm());
      if (withLevel && typeof answer?.level === 'number') return;
      break;
    } catch (error) {
      const code = (error as { code?: unknown } | null)?.code;
      if (withLevel && code === 'field-not-writable') {
        withLevel = false;
        attempt -= 1;
        continue;
      }
      const gone = (error as { status?: unknown } | null)?.status === 404 || (error as { kind?: unknown } | null)?.kind === 'not-found';
      if (gone || attempt === CONFIRM_ATTEMPTS) {
        console.warn(`[bridge] Could not confirm "${held.metric}" after the request; it is counted from a report instead.`);
        if (counter === undefined) bridge.server.usage.count(actor, held.metric, 1, { id: `hold-${held.id}` });
        break;
      }
    }
  }
  if (counter !== undefined) await setGauge(bridge, actor, held.metric, counter, request);
}

/**
 * Refuses the request with 402 `QUOTA_EXCEEDED` at the plan's limit for `metric`, and counts it once the handler
 * answered 2xx. Bridge holds one unit before the handler runs, so two requests never get the last one; the unit counts
 * when the response is 2xx and goes back otherwise. A `metered` limit never refuses; the overage is billed.
 *
 * - Counter (no `current`): the held unit is the count.
 * - Gauge (`current`): after a 2xx the gauge is set to your count.
 *
 * 402 `BILLING_GATE_ENGAGED` when the workspace is locked for payment, 503 `QUOTA_UNAVAILABLE` when Bridge cannot say
 * (fail closed). Runs after the bridge middleware; needs the app key.
 *
 * @example
 *   app.post('/exports', requireFlag('exports'), requireQuota('exports'), handler);
 */
export function requireQuota(metric: string, options: RequireQuotaOptions = {}): BridgeHandler {
  if (typeof metric !== 'string' || metric === '') throw new TypeError('[bridge] requireQuota needs a metric name');
  return (request, response, next) => {
    let bridge: Bridge;
    let actor: Actor;
    try {
      const decided = decidedFor(request, 'requireQuota');
      bridge = decided.bridge;
      actor = workspaceActor(decided.state);
    } catch (error) {
      fail(response, next, error);
      return;
    }
    markCounted(response, metric);
    const fix = manageRouteOf.get(bridge) ?? BRIDGE_DEFAULTS.manageRoute;
    bridge.server.usage.hold(actor, metric, { decision: `hold-${randomUUID()}` }).then(
      (held) => {
        afterResponse(response as Watched, (ok) => void settle(bridge, actor, held, ok, options.current, request));
        next();
      },
      (error: unknown) => {
        if (isLimitReached(error)) return answerRefusal(response, new BridgeRefusal(402, { ...quotaExceededBody(error, fix) }));
        const locked = billingLockedFrom(error, fix);
        answerRefusal(response, locked ?? unavailable(metric, error, 'count'));
      },
    );
  };
}

/**
 * Keeps a gauge in step without checking the limit: after a 2xx, sets `metric` to your current count. For deletes and
 * bulk operations. Never fails the response.
 *
 * @example
 *   app.delete('/tickets/:id', syncQuota('tickets', { current: (ws) => tickets.countFor(ws.id) }), handler);
 */
export function syncQuota(metric: string, options: SyncQuotaOptions): BridgeHandler {
  if (typeof metric !== 'string' || metric === '') throw new TypeError('[bridge] syncQuota needs a metric name');
  if (typeof options?.current !== 'function') throw new TypeError(`[bridge] syncQuota('${metric}') needs a \`current\` count function`);
  return (request, response, next) => {
    let bridge: Bridge;
    let actor: Actor;
    try {
      const decided = decidedFor(request, 'syncQuota');
      bridge = decided.bridge;
      actor = workspaceActor(decided.state);
    } catch (error) {
      fail(response, next, error);
      return;
    }
    markCounted(response, metric);
    afterResponse(response as Watched, (ok) => {
      if (ok) void setGauge(bridge, actor, metric, options.current, request);
    });
    next();
  };
}

/**
 * Refuses with 403 `ENTITLEMENT_REQUIRED` unless the workspace's plan includes `key`, asked as the flag
 * `bridge:billing.entitlement.<key>`; 503 `ENTITLEMENT_UNAVAILABLE` when flags cannot be read. Prefer
 * `requireFlag('<flag>')` with the flag's rule on that entitlement: it answers 402 and the rule says why.
 */
export function requireEntitlement(key: string): BridgeHandler {
  if (typeof key !== 'string' || key === '') throw new TypeError('[bridge] requireEntitlement needs an entitlement key');
  return (request, response, next) => {
    let decided: { bridge: Bridge; state: BridgeRequestState };
    try {
      decided = decidedFor(request, 'requireEntitlement');
      workspaceActor(decided.state);
    } catch (error) {
      fail(response, next, error);
      return;
    }
    const fix = manageRouteOf.get(decided.bridge) ?? BRIDGE_DEFAULTS.manageRoute;
    decided.state.flags().then(
      (flags) => {
        if (flags.enabled(entitlementFlag(key))) return next();
        answerRefusal(response, new BridgeRefusal(403, { statusCode: 403, code: 'ENTITLEMENT_REQUIRED', message: `Your plan does not include '${key}'.`, entitlement: key, fix }));
      },
      () =>
        answerRefusal(
          response,
          new BridgeRefusal(503, { statusCode: 503, code: 'ENTITLEMENT_UNAVAILABLE', message: `The '${key}' entitlement could not be checked. Try again.`, entitlement: key }),
        ),
    );
  };
}

/**
 * "Count this": once the response is 2xx, adds `quantity` to the metric for the caller's workspace. Bridge keeps the
 * count; a limit on it is a flag's rule, so gate the route with `requireFlag` and let the rule compare. Counted in
 * batches every few seconds; needs the app key.
 *
 * @example
 *   app.post('/tickets', requireFlag('tickets-create'), meter('tickets.created'), handler);
 */
export function meter(metric: string, quantity = 1): BridgeHandler {
  return (request, response, next) => {
    let bridge: Bridge;
    let state: BridgeRequestState;
    try {
      ({ bridge, state } = decidedFor(request, 'meter'));
    } catch (error) {
      fail(response, next, error);
      return;
    }
    afterResponse(response as Watched, (ok) => {
      if (!ok) return;
      const actor = state.actor;
      if (actor === null || actor.workspaceId === null) {
        console.warn(`[bridge] Not counted: "${metric}" needs a caller acting in a workspace.`);
        return;
      }
      try {
        bridge.count(actor, metric, quantity);
      } catch (error) {
        console.error(`[bridge] Not counted: ${error instanceof Error ? error.message : String(error)}`);
      }
    });
    next();
  };
}

/** For the bridge middleware: where its refusals about the plan send the caller. */
export function rememberManageRoute(bridge: object, manageRoute: string): void {
  manageRouteOf.set(bridge, manageRoute);
}
