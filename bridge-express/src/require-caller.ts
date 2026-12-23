import { BridgeRefusal, isBridgeError, type Actor, type BridgeError, type BridgeServer, type FlagSet, type RequestLike as CoreRequest } from '@nebulr-group/bridge-auth-core/server';
import { workspaceNamedBy } from './key-workspace';
import { BRIDGE_DEFAULTS, type FeatureFlagRequirement } from './options';
import { billingLockedFrom, featureRefusal, unmetFlag } from './refusal';
import { header, type RequestLike } from './request-context';

/** Which credential a route takes: a person's or job's token (`jwt`), a key (`api_token`), or either (`any`). */
export type Accept = 'jwt' | 'api_token' | 'any';

/** What auth-core's check answers: an Actor, or the refusal. `flags` are the results it read for a write. */
type CheckedRequest = { ok: true; actor: Actor; flags?: FlagSet } | { ok: false; error: BridgeError };

export const KEY_ROUTE_MESSAGE =
  "A key may call this route only when a flag gates it (a rule's featureFlag, or bridge.require's) and the flag is on for the key, or when the route is open (public: true).";

/** A person (or a job) arrives with a token of its own; every other kind of caller came with a key. */
export function isKeyActor(actor: Actor): boolean {
  return actor.kind !== 'person' && actor.kind !== 'job';
}

/** What one route asks of its caller: the middleware reads it from the rules, `bridge.require` from its options. */
export interface RouteNeeds {
  readonly accept: Accept;
  /** Open to callers with no credential (and to keys with no flag gate). */
  readonly open: boolean;
  /** Check against the tighter revocation-list limit. */
  readonly strict: boolean;
  /** The method auth-core is told: a person's write is refused in a workspace that is not active or is locked. */
  readonly method: string;
  readonly featureFlag?: FeatureFlagRequirement;
}

export interface Decided {
  /** The verified caller, or null on an open route called without a credential that checks out. */
  readonly actor: Actor | null;
  /** The caller's flag results, read once. */
  readonly flags: () => Promise<FlagSet>;
}

export type Log = (message: string, details?: Record<string, unknown>) => void;

/**
 * The one server sign-in check (naming table D3), ported from bridge-nestjs 1.0's `requireCaller`, the reference for
 * every backend (TBP-412): checks the accepted credential through auth-core, refuses a key on a route no flag gates
 * unless the route is open, and gates the route on its flag. Throws a `BridgeRefusal` with bridge-nestjs's status,
 * body and headers.
 */
export async function requireCaller(
  server: Pick<BridgeServer, 'check' | 'flags'>,
  manageRoute: string | undefined,
  request: RequestLike,
  needs: RouteNeeds,
  log: Log,
): Promise<Decided> {
  if (needs.accept !== 'jwt' && needs.accept !== 'api_token' && needs.accept !== 'any') {
    throw new TypeError(`[bridge] accept is 'jwt', 'api_token' or 'any', not '${String(needs.accept)}'.`);
  }
  const fix = manageRoute || BRIDGE_DEFAULTS.manageRoute;
  const credentials = credentialsFor(request, needs.accept);
  let actor: Actor | null = null;
  let checked: FlagSet | null = null;
  if (credentials === null) {
    if (!needs.open) {
      log('Refused: no credential', { method: needs.method });
      throw new BridgeRefusal(401, { statusCode: 401, error: 'Unauthorized', message: missingMessage(needs.accept) }, { 'WWW-Authenticate': 'Bearer' });
    }
  } else {
    const withMethod: CoreRequest & { method?: string } = { headers: credentials.headers, method: needs.method };
    const result: CheckedRequest = await server.check(withMethod, { strict: needs.strict });
    if (result.ok) {
      actor = result.actor;
      // Read for the workspace check on a write: a gate on this request uses it, not a second call.
      checked = result.flags ?? null;
    } else if (!needs.open) {
      throw refusalFor(fix, log, result.error);
    } else {
      // An open route: a credential that does not check out is ignored, never trusted.
      log('Public route: the credential did not check out and is ignored', { code: result.error.code });
    }
  }

  let flags: Promise<FlagSet> | null = null;
  const readFlags = (): Promise<FlagSet> => {
    // Flags are read for the caller that checked out, a person or a key, never with a credential that failed its
    // check. With no caller Bridge answers as it does for any visitor: only flags with no rule, with no credential sent.
    flags ??=
      actor === null
        ? server.flags.forVisitor()
        : checked !== null
          ? Promise.resolve(checked)
          : server.flags.forRequest(credentials as CoreRequest, {}, workspaceOption(actor, request));
    return flags;
  };

  // A key is protected by default: on a route no flag gates it is refused, unless the developer opened the route.
  if (actor !== null && isKeyActor(actor) && needs.featureFlag === undefined && !needs.open) {
    log('Refused: a key on a route with no flag gate', { method: needs.method, kind: actor.kind });
    throw new BridgeRefusal(403, { statusCode: 403, error: 'Forbidden', message: KEY_ROUTE_MESSAGE, code: 'KEY_ROUTE_NOT_OPEN' });
  }
  if (needs.featureFlag !== undefined) {
    const results = await readFlags();
    const unmet = unmetFlag(results, needs.featureFlag);
    if (unmet !== null) {
      log('Refused: flag off', { flag: unmet });
      throw featureRefusal(results, unmet, fix);
    }
  }
  log('Allowed', { method: needs.method, kind: actor?.kind ?? 'anonymous' });
  return { actor, flags: readFlags };
}

/** `{ workspace }` for a key that names one, nothing for a person or a key that names none. */
function workspaceOption(actor: Actor | null, request: RequestLike): { workspace?: string } {
  const workspace = actor !== null && isKeyActor(actor) ? workspaceNamedBy((name) => header(request, name)) : undefined;
  return workspace === undefined ? {} : { workspace };
}

/** Only the header the route accepts, so a second credential can never decide. Null when none of them came. */
function credentialsFor(request: RequestLike, accept: Accept): CoreRequest | null {
  const authorization = header(request, 'authorization');
  const apiKey = header(request, 'x-api-key');
  const bearer = authorization !== undefined && /^Bearer\s+\S/i.test(authorization) ? authorization : undefined;
  if (accept === 'jwt') return bearer === undefined ? null : { headers: { authorization: bearer } };
  if (accept === 'api_token') return apiKey === undefined || apiKey === '' ? null : { headers: { 'x-api-key': apiKey } };
  if (bearer === undefined && (apiKey === undefined || apiKey === '')) return null;
  // Both came: the person's token decides.
  return bearer !== undefined ? { headers: { authorization: bearer } } : { headers: { 'x-api-key': apiKey as string } };
}

function missingMessage(accept: Accept): string {
  if (accept === 'jwt') return 'This endpoint needs a signed-in person: send Authorization: Bearer <token>.';
  if (accept === 'api_token') return 'This endpoint needs a key: send x-api-key.';
  return 'This endpoint needs a credential: Authorization: Bearer <token>, or x-api-key.';
}

function refusalFor(fix: string, log: Log, error: unknown): BridgeRefusal {
  // A workspace locked for payment: 0.9's 402 body (`BILLING_GATE_ENGAGED`), with Bridge's problem beside it.
  const locked = billingLockedFrom(error, fix);
  if (locked !== null) {
    log('Refused: the workspace is locked for payment', { status: 402, code: 'BILLING_GATE_ENGAGED' });
    return locked;
  }
  // Bridge's own other refusals for a write (403 workspace not active, 503 cannot be told): the problem as the body.
  if (isBridgeError(error) && error.problem !== null && [402, 403, 503].includes(error.status)) {
    log('Refused: the workspace cannot be written to', { status: error.status, code: error.code });
    return new BridgeRefusal(error.status, { ...error.problem }, error.status === 503 ? { 'Retry-After': '5' } : {}, error);
  }
  if (isBridgeError(error) && error.status === 503) {
    log('Unavailable: Bridge cannot be checked right now', { code: error.code });
    return new BridgeRefusal(503, { statusCode: 503, error: 'Service Unavailable', message: 'Credentials cannot be checked right now; try again shortly.' }, { 'Retry-After': '5' }, error);
  }
  const code = isBridgeError(error) ? (error.code ?? 'invalid_token') : 'invalid_token';
  log('Refused: the credential did not check out', { code });
  const description = code === 'revoked' ? 'Access was taken away' : 'The credential is not valid';
  return new BridgeRefusal(
    401,
    { statusCode: 401, error: 'Unauthorized', message: description, code },
    { 'WWW-Authenticate': `Bearer error="invalid_token", error_description="${description}"` },
    error,
  );
}
