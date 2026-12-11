import { BridgeRefusal, isBridgeError, type FlagSet } from '@nebulr-group/bridge-auth-core/server';
import { BRIDGE_DEFAULTS, type FeatureFlagRequirement } from './options';

/** The response of an Express app, or of Node's `http`: only what answering a refusal needs. */
export interface ResponseLike {
  statusCode: number;
  headersSent?: boolean;
  setHeader(name: string, value: string): unknown;
  getHeader?(name: string): unknown;
  end(body?: string): unknown;
}

/**
 * Answers a refusal as bridge-nestjs answers it: its status, its headers and its body as JSON (an RFC 9457 problem,
 * one with a `urn:bridge:problem:` type and no `code`, as `application/problem+json`, as auth-core's
 * `refusal.response()` does).
 */
export function answerRefusal(response: ResponseLike, refusal: BridgeRefusal): void {
  const body = refusal.body;
  const problem = typeof body['type'] === 'string' && body['type'].startsWith('urn:bridge:problem:') && body['code'] === undefined;
  response.statusCode = refusal.status;
  for (const [name, value] of Object.entries(refusal.headers)) response.setHeader(name, value);
  response.setHeader('content-type', `${problem ? 'application/problem+json' : 'application/json'}; charset=utf-8`);
  response.end(JSON.stringify(body));
}

/**
 * The error handler that answers what `bridge.require` throws: a `BridgeRefusal` gets its own status, headers and
 * body; anything else goes on to the next error handler. Add it after your routes.
 *
 * @example
 *   app.get('/reports', async (req, res) => {
 *     const caller = await bridge.require(req, { featureFlag: 'reports' });
 *     res.json(await reportsFor(caller));
 *   });
 *   app.use(bridgeErrorHandler());
 */
export function bridgeErrorHandler() {
  return function bridgeErrors(error: unknown, _request: unknown, response: ResponseLike, next: (error?: unknown) => void): void {
    if (error instanceof BridgeRefusal && response.headersSent !== true) {
      answerRefusal(response, error);
      return;
    }
    next(error);
  };
}

/** A refusal for when this package is set up wrong: fail closed, with words that say how to fix it. */
export function misconfigured(message: string): BridgeRefusal {
  return new BridgeRefusal(500, { statusCode: 500, error: 'Internal Server Error', code: 'BRIDGE_MISCONFIGURED', message });
}

/**
 * The refusal for a flag that is off, from the reason Bridge gave: `402 FEATURE_NOT_IN_PLAN` when the plan is what
 * keeps it off (an upgrade would turn it on), else `403 FEATURE_OFF`. The same bodies as bridge-nestjs.
 */
export function featureRefusal(flags: FlagSet, flag: string, manageRoute: string = BRIDGE_DEFAULTS.manageRoute): BridgeRefusal {
  const reason = flags.reason(flag);
  if (reason.entitlement !== null || reason.why === 'plan') {
    const result = flags.all().get(flag);
    const metadata = (result !== undefined && 'metadata' in result ? result.metadata : undefined) ?? {};
    const message =
      reason.entitlement !== null ? `Your plan does not include '${reason.entitlement}'. Upgrade to use it.` : 'Your plan does not allow this. Upgrade to use it.';
    const metric = typeof metadata['metric'] === 'string' ? metadata['metric'] : undefined;
    return new BridgeRefusal(402, {
      statusCode: 402,
      code: 'FEATURE_NOT_IN_PLAN',
      error: 'Payment Required',
      type: reason.entitlement !== null ? 'urn:bridge:problem:entitlement-missing' : 'urn:bridge:problem:limit-reached',
      title: 'Payment required',
      status: 402,
      detail: message,
      ...(reason.entitlement === null ? { reason: 'limit_reached' } : {}),
      ...(metric === undefined ? {} : { metric }),
      ...(typeof metadata['limit'] === 'number' ? { limit: metadata['limit'] } : {}),
      ...(typeof metadata['used'] === 'number' ? { used: metadata['used'] } : {}),
      message,
      flag,
      ...(reason.entitlement === null ? {} : { feature: reason.entitlement, entitlement: reason.entitlement }),
      ...(reason.why === null ? {} : { why: reason.why }),
      fix: manageRoute || BRIDGE_DEFAULTS.manageRoute,
    });
  }
  return new BridgeRefusal(403, {
    statusCode: 403,
    code: 'FEATURE_OFF',
    error: 'Forbidden',
    message: `Feature flag '${flag}' is not enabled`,
    flag,
    ...(reason.why === null ? {} : { why: reason.why }),
    fix: 'This feature is not available to this caller.',
  });
}

/**
 * The first flag that keeps a requirement from being met, or null when it is met. For `any`, a flag an upgrade would
 * turn on stands for the refusal, else the first listed.
 */
export function unmetFlag(flags: FlagSet, requirement: FeatureFlagRequirement): string | null {
  if (typeof requirement === 'string') return flags.enabled(requirement) ? null : requirement;
  if ('all' in requirement) return requirement.all.find((key) => !flags.enabled(key)) ?? null;
  const keys = requirement.any;
  if (keys.some((key) => flags.enabled(key))) return null;
  return keys.find((key) => flags.reason(key).entitlement !== null) ?? keys[0] ?? '(no flag named)';
}

/** A workspace locked for payment, answered with 0.9's 402 body (`BILLING_GATE_ENGAGED`), Bridge's problem beside it. Null for any other failure. */
export function billingLockedFrom(error: unknown, fix: string): BridgeRefusal | null {
  if (!isBridgeError(error) || error.status !== 402) return null;
  const problem = (error.problem ?? null) as (Record<string, unknown> & { billing?: { status?: unknown; recoveryUrl?: unknown; access?: unknown } }) | null;
  const locked =
    error.code === 'BILLING_GATE_ENGAGED' ||
    error.code === 'billing-locked' ||
    problem?.['type'] === 'urn:bridge:problem:billing-locked' ||
    problem?.['reason'] === 'billing_locked';
  if (!locked) return null;
  const billing = problem?.billing ?? (error as { payload?: { billing?: { status?: unknown; recoveryUrl?: unknown; access?: unknown } } }).payload?.billing;
  const text = (value: unknown): string | undefined => (typeof value === 'string' && value.length > 0 ? value : undefined);
  return new BridgeRefusal(
    402,
    {
      ...(text(problem?.['type']) === undefined ? {} : { type: text(problem?.['type']) }),
      ...(text(problem?.['title']) === undefined ? {} : { title: text(problem?.['title']) }),
      ...(problem === null ? {} : { status: 402 }),
      ...(text(problem?.['detail']) === undefined ? {} : { detail: text(problem?.['detail']) }),
      statusCode: 402,
      code: 'BILLING_GATE_ENGAGED',
      message: 'Billing gate engaged — workspace access is locked',
      reason: 'billing_locked',
      billing: {
        status: text(billing?.status) ?? 'past_due',
        gateEngaged: true,
        recoveryUrl: text(billing?.recoveryUrl) ?? BRIDGE_DEFAULTS.manageRoute,
        ...(text(billing?.access) === undefined ? {} : { access: text(billing?.access) }),
      },
      fix,
    },
    {},
    error,
  );
}
