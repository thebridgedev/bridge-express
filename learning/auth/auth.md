# Authentication and access

The middleware checks every request it sees the way bridge-nestjs's guard checks a route. bridge-nestjs 1.0 is the reference for what every Bridge backend accepts and refuses, and this package runs the same 31 rows in its tests.

## Who can call

- **A person** sends `Authorization: Bearer <token>`. A job's token counts as a person's.
- **A key** sends `x-api-key`: the app key, a person's key, or a workspace key. A workspace key names its workspace in `Bridge-Workspace`.

Each credential is checked through auth-core's verifier: the signature against the app's key set, the issuer, the audience, the expiry, and the app's revocation list. A session that ended, a member who was removed or a key that was revoked is refused within seconds. While Bridge cannot be checked, the answer is 503, never yes.

Identity comes only from the token. The caller is `bridge.actorOf(req)`: `kind` (`person`, `job`, `app_key`, `service_account_key`, ...), `id`, `personId`, `workspaceId`, `email`, `role`, `privileges`. The caller carries `role` and `privileges` too, from the verified credential: a person's from their token, a job's privileges from its token, a key's as Bridge answered when it checked the key; a job and a key have no role (null). They are for display and your own choices: every gate is best made a feature flag, whose rule says why (a privilege, a plan feature or a rollout) and which the owner can change in the dashboard without a code change. They change at the next token renewal (minutes), not at once.

## Rules

```ts
const bridge = bridgeMiddleware(createBridgeServer(), {
  rules: [
    { match: '/health', public: true },
    { match: '/webhooks/bridge', method: 'POST', public: true },
    { match: '/reports/**', featureFlag: 'reports' },
    { match: '/admin/*', featureFlag: { all: ['admin-tools', 'beta'] } },
  ],
  defaultAccess: 'protected',
});
```

| Key | What it does |
|---|---|
| `match` | The path: `*` is one segment, `**` any number. Case and a trailing slash are ignored; the path is decoded and repeated slashes collapsed before matching. |
| `method` | Limits the rule to one HTTP method, case and blanks ignored. `GET` covers `HEAD` too (Express runs the GET handler for both); `HEAD` covers only `HEAD`. |
| `public` | Open to everyone. A credential that comes is still checked; one that does not check out is ignored, never trusted. |
| `featureFlag` | The flag (or `{ any }` / `{ all }`) that must be on for the caller. |

The first rule that matches decides. A route no rule names needs a credential, unless `defaultAccess: 'public'`.

The middleware runs before Express picks a route, so it matches the request's path, never a route's pattern. Mount it where it should apply: `app.use(bridge)` for the whole app, `router.use(bridge)` for one router. A rule for `GET` covers `HEAD` too, as Express answers `HEAD` with the `GET` handler. Put `cors()` before the bridge middleware, so a browser's preflight (`OPTIONS`, which carries no credential) is answered before the check.

## Keys need a flag

A key is protected by default. On a route no flag gates, a key is refused with `403 KEY_ROUTE_NOT_OPEN`, unless the route is public. The flag's rule says which keys get in (their privileges), the same way it says which people do. Put a key's gate in `rules` (`featureFlag`), or check it with `bridge.require(req, { featureFlag })` on a route the middleware leaves public: the middleware cannot see a `requireFlag` further down the route.

## `bridge.require`: a check inside a handler

```ts
app.get('/billing', async (req, res, next) => {
  try {
    const caller = await bridge.require(req, { accept: 'jwt', featureFlag: 'billing-manage' });
    res.json({ workspace: caller.workspaceId });
  } catch (error) {
    next(error);
  }
});
app.use(bridgeErrorHandler());
```

`require` is the one server sign-in check in every Bridge package. It takes the keys of a rule:

| Option | Default | |
|---|---|---|
| `accept` | `any` | `jwt` (a person or job), `api_token` (a key) or `any`. When both come, only the accepted header is read; for `any`, the token decides. |
| `featureFlag` | none | The flag that must be on. It is what lets a key in. |
| `public` | `false` | Resolves with null instead of 401 when no credential checks out. |
| `strict` | writes | Checks against the tighter revocation-list limit (`strictLagMs`). |

It resolves with the caller, or throws a `BridgeRefusal` carrying the status, body and headers to answer with. `bridgeErrorHandler()` answers it; on Express 5 a rejected async handler reaches it without the `try`.

## Writes

POST, PUT, PATCH and DELETE are checked against a revocation list at most `strictLagMs` behind (`strictWrites`, on by default). A person's write in a workspace locked for payment is refused with `402 BILLING_GATE_ENGAGED`; in a workspace that is not active, with `403` and Bridge's problem as the body. Reads go through.
