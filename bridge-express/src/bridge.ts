import { BridgeRefusal, type Actor, type BridgeServer, type FlagSet, type Hint, type QuotaSnapshot, type RequestLike as CoreRequest, type VerifyOptions } from '@nebulr-group/bridge-auth-core/server';
import { workspaceInHeaders } from './key-workspace';
import { createBridgeManagement, type BridgeManagement } from './management/management';
import { BRIDGE_DEFAULTS, type BridgeMiddlewareOptions, type FeatureFlagRequirement } from './options';
import { rememberManageRoute } from './gates';
import { answerRefusal, type ResponseLike } from './refusal';
import { bridgeStateOf, pathOf, setBridgeState, type RequestLike } from './request-context';
import { requireCaller, type Accept, type Log } from './require-caller';
import { compileRules, findRule } from './rules';
import { serverOptionsOf } from './server';

type Hints = Readonly<Record<string, Hint>>;

const WRITES = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/** What `bridge.require` asks of the caller: the same keys as a route rule (naming table D1, D3). */
export interface RequireOptions {
  /** Which credential counts: `jwt` (a person's or job's token), `api_token` (a key) or `any` (the default; the token decides when both come). */
  readonly accept?: Accept;
  /** The flag (or `{ all }` / `{ any }` of flags) that must be on for the caller. It is what lets a key in. */
  readonly featureFlag?: FeatureFlagRequirement;
  /** Open to callers with no credential and to keys with no flag gate: resolves with null instead of refusing. A credential that comes is still checked. */
  readonly public?: boolean;
  /** Check against the tighter revocation-list limit. @default true for POST, PUT, PATCH and DELETE (`strictWrites`) */
  readonly strict?: boolean;
  /** The request's method, when the request object carries none. */
  readonly method?: string;
}

/** `bridge.flags`: the server's flag reads, named as auth-core's `server.flags` (naming table D2). */
export interface BridgeFlagReads {
  /**
   * The caller's flag results, worked out by Bridge for the person or key whose credential came with the request. A
   * request nobody signed in to gets what Bridge shows any visitor. Read once per request when the middleware ran.
   */
  forRequest(request: RequestLike, hints?: Hints): Promise<FlagSet>;
  /**
   * The flag results Bridge gives a visitor, asked with no credential. Signed-out visitors see only flags with no rule; any rule waits for sign-in.
   * `hints` is deprecated: Bridge ignores hints for a visitor, so they change no answer.
   */
  forVisitor(hints?: Hints): Promise<FlagSet>;
  /**
   * One workspace's flag results, for code with no request in hand (a scheduled job, an admin task). Read with the app
   * key and `Bridge-Workspace`; kept for `workspaceReadsTtlMs` (30 s by default).
   */
  forWorkspace(workspaceId: string, hints?: Hints): Promise<FlagSet>;
}

/**
 * The Bridge in an Express app: an Express middleware that checks every request it sees against the rules, and the
 * calls a handler needs (`require`, `flags`, `quota`, `management`, …).
 */
export interface Bridge {
  /** The middleware: `app.use(bridge)`, or in one route's chain. Refusals are answered here. */
  (request: RequestLike, response: ResponseLike, next: (error?: unknown) => void): void;
  /** The auth-core server it uses (`createBridgeServer`). */
  readonly server: BridgeServer;
  /** Resolves once the issuer's metadata is read and token checks are set up. */
  readonly ready: Promise<void>;
  /**
   * The one server sign-in check (naming table D3): the caller, or a `BridgeRefusal`, decided exactly as the
   * middleware decides a route (the backend credentials reference, TBP-412). Answer the refusal with
   * `bridgeErrorHandler()`. Resolves with null only for `public: true` and no credential that checks out.
   */
  require(request: RequestLike, options: RequireOptions & { readonly public: true }): Promise<Actor | null>;
  require(request: RequestLike, options?: RequireOptions): Promise<Actor>;
  /** The caller the middleware (or `require`) verified for this request, or null. */
  actorOf(request: object): Actor | null;
  /** Flag reads: `flags.forRequest(req)`, `flags.forVisitor()`, `flags.forWorkspace(id)`. */
  readonly flags: BridgeFlagReads;
  /** Whether a boolean flag is on for the caller. Off unless Bridge said on. */
  enabled(request: RequestLike, key: string): Promise<boolean>;
  /** A metric's quota for a named workspace, with no caller (a scheduled job). Null when the plan sets no limit. */
  quota(metric: string, options: { readonly workspace: string }): Promise<QuotaSnapshot | null>;
  /** "Count this": adds usage of a metric for the caller's workspace. Sent in batches. */
  count(actor: Actor, metric: string, quantity?: number, options?: { id?: string; workspace?: string }): void;
  /** Sends what is counted now. */
  flush(): Promise<void>;
  /** Checks the request's credential and returns its Actor (auth-core's low-level call). */
  verify(request: CoreRequest, options?: VerifyOptions): Promise<Actor>;
  /** As `verify`, as a result instead of a throw. */
  check: BridgeServer['check'];
  /** How the revocation list is followed, for a health check. */
  status(): ReturnType<BridgeServer['status']>;
  /** What the issuer published. Available once `ready` resolves. */
  metadata(): ReturnType<BridgeServer['metadata']>;
  /** The management client: `workspaces`, `workspace(id)`, `flags`, `plans`, `roles`, `users`, `forCaller(req)`. Uses the app key. */
  readonly management: BridgeManagement;
  /** Sends what is counted and stops following the revocation list: call it when the server shuts down. */
  close(): Promise<void>;
}

/**
 * The Bridge middleware for Express 4 and 5, on the auth-core server.
 *
 * Every request it sees is checked as bridge-nestjs's guard checks a route: the credential (`Authorization: Bearer`,
 * or `x-api-key`) through auth-core's verifier and the app's revocation list, then the route's flag from `rules`.
 * Routes no rule mentions need a credential unless `defaultAccess: 'public'`. A key passes only a route a flag gates
 * (or a public one). While Bridge cannot be checked it answers 503, never yes.
 *
 * @example
 *   const bridge = bridgeMiddleware(createBridgeServer(), {
 *     rules: [
 *       { match: '/health', public: true },
 *       { match: '/reports/**', featureFlag: 'reports' },
 *     ],
 *   });
 *   app.use(bridge);
 */
export function bridgeMiddleware(server: BridgeServer, options: BridgeMiddlewareOptions = {}): Bridge {
  const rules = compileRules(options.rules ?? []);
  const defaultAccess = options.defaultAccess ?? BRIDGE_DEFAULTS.defaultAccess;
  if (defaultAccess !== 'public' && defaultAccess !== 'protected') throw new Error(`[bridge] defaultAccess is 'public' or 'protected', not '${String(defaultAccess)}'.`);
  const strictWrites = options.strictWrites ?? BRIDGE_DEFAULTS.strictWrites;
  const manageRoute = options.manageRoute ?? BRIDGE_DEFAULTS.manageRoute;
  const log: Log = (message, details) => {
    if (options.debug) console.debug(`[bridge] ${message}${details === undefined ? '' : ` ${JSON.stringify(details)}`}`);
  };

  const middleware = (request: RequestLike, response: ResponseLike, next: (error?: unknown) => void): void => {
    const rule = findRule(rules, request);
    const open = rule !== undefined ? rule.public === true : defaultAccess === 'public';
    const method = (request.method ?? 'GET').toUpperCase();
    const path = pathOf(request);
    requireCaller(
      server,
      manageRoute,
      request,
      { accept: 'any', open, strict: strictWrites && WRITES.has(method), method, ...(rule?.featureFlag === undefined ? {} : { featureFlag: rule.featureFlag }) },
      (message, details) => log(message, { path, ...details }),
    ).then(
      ({ actor, flags }) => {
        setBridgeState(request, { actor, flags }, bridge);
        next();
      },
      (error: unknown) => {
        if (error instanceof BridgeRefusal) answerRefusal(response, error);
        else next(error);
      },
    );
  };

  const forRequest = (request: RequestLike, hints: Hints = {}): Promise<FlagSet> => {
    const state = bridgeStateOf(request);
    if (state !== undefined && Object.keys(hints).length === 0) return state.flags();
    if (state !== undefined && state.actor === null) return server.flags.forVisitor(hints);
    // A key may name the workspace whose plan its results use; auth-core sends it with a key and never with a person's token.
    const workspace = workspaceInHeaders(request.headers);
    return server.flags.forRequest(request as CoreRequest, hints, workspace === undefined ? {} : { workspace });
  };

  let management: BridgeManagement | undefined;

  const members = {
    server,
    get ready() {
      return server.ready;
    },
    async require(request: RequestLike, given: RequireOptions = {}): Promise<Actor | null> {
      const method = (given.method ?? request.method ?? 'GET').toUpperCase();
      const strict = given.strict ?? (strictWrites && WRITES.has(method));
      const { actor, flags } = await requireCaller(
        server,
        manageRoute,
        { headers: request.headers ?? {} },
        { accept: given.accept ?? 'any', open: given.public === true, strict, method, ...(given.featureFlag === undefined ? {} : { featureFlag: given.featureFlag }) },
        log,
      );
      // Where the middleware did not run, actorOf, the flag reads and the quota middleware see what was decided here.
      if (bridgeStateOf(request) === undefined) setBridgeState(request, { actor, flags }, bridge);
      return actor;
    },
    actorOf(request: object): Actor | null {
      return bridgeStateOf(request)?.actor ?? null;
    },
    flags: {
      forRequest,
      forVisitor: (hints: Hints = {}) => server.flags.forVisitor(hints),
      forWorkspace: (workspaceId: string, hints: Hints = {}) => server.flags.forWorkspace(workspaceId, hints),
    } satisfies BridgeFlagReads,
    async enabled(request: RequestLike, key: string): Promise<boolean> {
      return (await forRequest(request)).enabled(key);
    },
    quota(metric: string, given: { readonly workspace: string }) {
      return server.usage.quota(metric, given);
    },
    count(actor: Actor, metric: string, quantity = 1, given: { id?: string; workspace?: string } = {}): void {
      server.usage.count(actor, metric, quantity, given);
    },
    flush: () => server.usage.flush(),
    verify: (request: CoreRequest, given: VerifyOptions = {}) => server.verify(request, given),
    check: ((request: CoreRequest, given: VerifyOptions = {}) => server.check(request, given)) as BridgeServer['check'],
    status: () => server.status(),
    metadata: () => server.metadata(),
    get management(): BridgeManagement {
      if (management === undefined) {
        const made = serverOptionsOf(server);
        // The management client names bridge-express, then auth-core, in Bridge-Client (auth-core's bridgeClientFetch).
        management = createBridgeManagement({
          server,
          ...(made === undefined ? {} : { appKey: made.appKey }),
          ...(made?.fetch === undefined ? {} : { fetch: made.fetch as typeof fetch }),
        });
      }
      return management;
    },
    close: () => server.close(),
  };
  const bridge = Object.defineProperties(middleware, Object.getOwnPropertyDescriptors(members)) as unknown as Bridge;
  rememberManageRoute(bridge, manageRoute);
  return bridge;
}
