# Configuration

## Environment

| Variable | Read by | |
|---|---|---|
| `BRIDGE_ISSUER` | `createBridgeServer()` | The app's issuer. |
| `BRIDGE_APP_KEY` | `createBridgeServer()` | The app's key. The server refuses to start without it, or with a blank one. |
| `BRIDGE_WEBHOOK_SECRETS` | your webhook route | The signing secret; two, comma-separated, while a rotation's overlap lasts. |

Both are read when `createBridgeServer()` is called, never when the package is imported, so a build step needs neither. Express does not load `.env`: use `node --env-file=.env` or load it yourself first.

## `createBridgeServer(options)`

auth-core's server options; anything not given is read from the environment. The common ones:

| Option | Default | |
|---|---|---|
| `issuer` | `BRIDGE_ISSUER` | |
| `appKey` | `BRIDGE_APP_KEY` | |
| `audience` | from the issuer | Only for an issuer whose metadata does not name it. |
| `maxLagMs` | 300000 | How far behind the revocation list may fall before checks answer 503. |
| `strictLagMs` | 90000 | The tighter limit for writes. |
| `revocationIntervalMs` | 5000 | How often new revocations are fetched while tokens are checked. |
| `usageFlushMs` | 5000 | How often counted usage is sent. |
| `usageStore` | memory | Where counted usage waits (`fileUsageQueue` from `@nebulr-group/bridge-auth-core/server/node`). |
| `workspaceReadsTtlMs` | 30000 | How long `flags.forWorkspace` and `quota` keep an answer. |
| `timeoutMs` | 10000 | How long a call to Bridge may take. |
| `fetch` | global | For tests and proxies. |

## `bridgeMiddleware(server, options)`

| Option | Default | |
|---|---|---|
| `rules` | `[]` | `[{ match, method, public, featureFlag }]`, see [Authentication and access](../auth/auth.md). |
| `defaultAccess` | `protected` | Routes no rule names need a credential, or are `public`. |
| `strictWrites` | `true` | Writes are checked against `strictLagMs`. |
| `manageRoute` | `/subscription` | Named in a 402 (`fix`): where a person upgrades. |
| `debug` | `false` | Logs what is decided, never a credential. |

A rule with bridge-nestjs's old keys (`path`, `privilege`) or a GraphQL resolver (`graphqlField`) stops the start with a message saying what to write instead.

## Shutting down

`await bridge.close()` sends what is counted and stops following the revocation list.

## Health

`bridge.status()` says whether the revocation list is current (`ready`, `lagMs`); null before setup.
