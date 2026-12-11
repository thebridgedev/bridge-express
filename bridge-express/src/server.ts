import { createBridgeServer as createAuthCoreServer, type BridgeServer, type BridgeServerOptions } from '@nebulr-group/bridge-auth-core/server';
import authCorePackage from '@nebulr-group/bridge-auth-core/package.json';
import { VERSION } from './version';

/** What this package says it is in `Bridge-Client` (auth-core adds its own name after it). */
export const PACKAGE = { name: 'bridge-express', version: VERSION } as const;

interface Made {
  readonly issuer: string;
  readonly appKey: string;
  readonly fetch?: BridgeServerOptions['fetch'];
}

/** What `createBridgeServer` was given, for the parts of this package that need the app key (the management client). */
const given = new WeakMap<object, Made>();

/** The issuer, app key and fetch a server was made with, when it was made by this package's `createBridgeServer`. */
export function serverOptionsOf(server: object): Made | undefined {
  return given.get(server);
}

/** auth-core's version, as its package.json says. */
function authCoreVersion(): string | null {
  return typeof authCorePackage.version === 'string' ? authCorePackage.version : null;
}

/**
 * A fetch that names this package and auth-core in `Bridge-Client` on every request to the issuer's origin, as
 * auth-core's server does for its own requests (TBP-1257). For the management client, whose calls all carry a
 * credential (the app key, a workspace key or the caller's token) but which takes no `packages` of its own.
 */
export function withBridgeClient(fetchFn: typeof fetch, issuer: string): typeof fetch {
  let origin: string | null = null;
  try {
    origin = new URL(issuer).origin;
  } catch {
    origin = null;
  }
  const core = authCoreVersion();
  const value = `${PACKAGE.name}/${PACKAGE.version}${core === null ? '' : ` auth-core/${core}`}`;
  return ((input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    let sameOrigin = false;
    try {
      sameOrigin = origin !== null && new URL(url).origin === origin;
    } catch {
      sameOrigin = false;
    }
    if (!sameOrigin) return fetchFn(input, init);
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    if (!headers.has('x-api-key') && !headers.has('authorization')) return fetchFn(input, init);
    headers.set('Bridge-Client', value);
    return fetchFn(input, { ...init, headers });
  }) as typeof fetch;
}

/**
 * The auth-core server for an Express app: auth-core's `createBridgeServer`, with the settings not given read from the
 * environment when it is called (`BRIDGE_ISSUER`, `BRIDGE_APP_KEY`), and this package named to Bridge in
 * `Bridge-Client`.
 *
 * Call it when the server starts, not when a module is imported by a build step: it refuses to start without the app
 * key. Bridge serves the app's revocation list to the app's own key only, so a server without the key could check no
 * token.
 *
 * @example
 *   const bridge = bridgeMiddleware(createBridgeServer());   // BRIDGE_ISSUER, BRIDGE_APP_KEY
 *   app.use(bridge);
 */
export function createBridgeServer(options: Partial<BridgeServerOptions> = {}, env: Record<string, string | undefined> = process.env): BridgeServer {
  const issuer = (options.issuer ?? env['BRIDGE_ISSUER'] ?? '').trim();
  if (issuer === '') {
    throw new Error("[bridge] createBridgeServer has no issuer: pass `issuer`, or set BRIDGE_ISSUER. It is the app's issuer, as the browser SDK takes it.");
  }
  // An app key given as '' or spaces is missing too: never let a blank value through as "no key, check nothing".
  const appKey = (options.appKey ?? env['BRIDGE_APP_KEY'] ?? '').trim();
  if (appKey === '') {
    throw new Error(
      '[bridge] createBridgeServer has no app key: pass `appKey`, or set BRIDGE_APP_KEY in the environment the server starts with ' +
        '(a .env file is read only if your app loads it, e.g. `node --env-file=.env`). Bridge serves the revocation list to the ' +
        "app's own key only, so without it no token can be checked. Create one with `bridge key create` or on the dashboard's Keys page.",
    );
  }
  const server = createAuthCoreServer({
    ...options,
    issuer,
    appKey,
    // auth-core names bridge-express, then itself, in Bridge-Client on every request to Bridge that carries a credential,
    // so the app's command center lists this backend without anyone signing in. Information only.
    packages: [PACKAGE, ...(options.packages ?? []).filter((each) => each.name !== PACKAGE.name)],
  });
  given.set(server, { issuer, appKey, ...(options.fetch === undefined ? {} : { fetch: options.fetch }) });
  return server;
}
