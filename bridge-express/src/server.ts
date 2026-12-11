import { createBridgeServer as createAuthCoreServer, type BridgeServer, type BridgeServerOptions } from '@nebulr-group/bridge-auth-core/server';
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
