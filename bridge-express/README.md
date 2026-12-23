# @nebulr-group/bridge-express

The Bridge for Express backends: every request's credential checked against the app's revocation list, routes gated by feature flags, plan limits and usage counting, the management client and webhook checks. One middleware on auth-core's server (`@nebulr-group/bridge-auth-core/server`).

It accepts and refuses exactly what [bridge-nestjs 1.0](https://github.com/thebridgedev/bridge-nestjs) does: the backend credentials reference (31 rows) runs against this package's middleware and `bridge.require` in its tests.

**Supported versions:** Express 4 and 5, on Node 20.19 or later (peer range `express ^4.0.0 || ^5.0.0`; `engines.node >=20.19.0`).

## Install

```bash
npm install @nebulr-group/bridge-express@alpha
```

Set two environment variables where the server starts (Express does not read `.env` by itself: use `node --env-file=.env`, or load it before the server starts):

```bash
BRIDGE_ISSUER=https://api.thebridge.dev/identity-access/apps/<your app>
BRIDGE_APP_KEY=<the app key>   # bridge key create, or the dashboard's Keys page
```

The server refuses to start without the app key: Bridge serves the revocation list to the app's own key only, so without it no token could be checked.

## Set up

```ts
import express from 'express';
import { bridgeErrorHandler, bridgeMiddleware, createBridgeServer, requireFlag } from '@nebulr-group/bridge-express';

const bridge = bridgeMiddleware(createBridgeServer(), {
  rules: [
    { match: '/health', public: true },
    { match: '/reports/**', featureFlag: 'reports' },
  ],
});

const app = express();
app.use(express.json());
app.use(bridge);                       // every route below needs a credential unless a rule opens it

app.get('/health', (_req, res) => res.json({ ok: true }));
app.get('/me', (req, res) => res.json({ caller: bridge.actorOf(req) }));
app.get('/reports/monthly', (req, res) => res.json({ ok: true }));
app.post('/exports', requireFlag('exports'), (req, res) => res.json({ ok: true }));

app.use(bridgeErrorHandler());         // answers what bridge.require throws
app.listen(3000);
```

`bridge.actorOf(req)` is `{ kind, id, personId, workspaceId, sessionId, appId, standing, email, role, privileges }`. The caller carries `role` and `privileges` too, from the verified credential: a person's from their token, a job's privileges from its token, a key's as Bridge answered when it checked the key; a job and a key have no role (null). They are for display and your own choices: every gate is best made a feature flag, whose rule says why (a privilege, a plan feature or a rollout) and which the owner can change in the dashboard without a code change. They change at the next token renewal (minutes), not at once.

A credential is a person's token (`Authorization: Bearer <token>`) or a key (`x-api-key`: the app key, or a workspace key that names its workspace in `Bridge-Workspace`). A key passes only a route a flag gates (a rule's `featureFlag`) or a public one; put a key's gate in `rules`. While Bridge cannot be checked, the answer is 503, never yes.

## Rules

`rules: [{ match, public, featureFlag, method }]`, the same keys as every Bridge package. `match` takes `*` for one path segment and `**` for any number; case and a trailing slash are ignored. The first rule that matches decides. `defaultAccess: 'public'` opens the routes no rule names.

## `bridge.require(req, { accept, featureFlag, public })`

The one server sign-in check, for a route the middleware does not cover or a check inside a handler. `accept` is `jwt`, `api_token` or `any` (default). It resolves with the caller, or throws a `BridgeRefusal` that `bridgeErrorHandler()` answers with the right status and body.

```ts
app.get('/billing', async (req, res, next) => {
  try {
    const caller = await bridge.require(req, { accept: 'jwt', featureFlag: 'billing-manage' });
    res.json(await billingFor(caller.workspaceId));
  } catch (error) {
    next(error);
  }
});
```

## Flags

```ts
const flags = await bridge.flags.forRequest(req);       // the caller's results, read once per request
const visitor = await bridge.flags.forVisitor();        // public flags, nobody signed in
const workspace = await bridge.flags.forWorkspace(id);  // a job with no request; needs the app key
```

`requireFlag(key)` (or `{ any: [...] }`, `{ all: [...] }`) gates one route: `402 FEATURE_NOT_IN_PLAN` when the plan keeps the flag off, `403 FEATURE_OFF` otherwise. Every gate is best made a feature flag: the owner can change its rule in the dashboard without a code change. App code never reads the plan; the Actor's `role` and `privileges` are for display and your own choices.

## Plan limits and usage

```ts
app.post('/exports', requireFlag('exports'), requireQuota('exports'), handler);          // counter: 402 at the limit
app.post('/tickets', requireQuota('tickets', { current: (ws) => tickets.count(ws.id) }), handler);  // gauge
app.delete('/tickets/:id', syncQuota('tickets', { current: (ws) => tickets.count(ws.id) }), handler);
app.post('/tickets/import', meter('tickets.imported'), handler);                        // "count this"
const left = await bridge.quota('tickets', { workspace: id });                          // a job with no request
```

## Management client

`bridge.management` calls Bridge's API with the app key: `workspaces`, `workspace(id)` (members, invites, billing), `flags`, `plans`, `roles`, `users`, and `forCaller(req)` for what only the signed-in person may do.

## Webhooks

```ts
app.post('/webhooks/bridge', express.raw({ type: 'application/json' }), (req, res) => {
  const event = verifyWebhook({ body: req.body, headers: req.headers, secrets: process.env.BRIDGE_WEBHOOK_SECRETS!.split(',') });
  res.sendStatus(204);
});
```

Make the webhook route public in `rules`; the signature is what checks it.

## More

- Guide: [learning/](https://github.com/thebridgedev/bridge-express/tree/main/learning) and [thebridge.dev/docs](https://thebridge.dev/docs/quickstart/express/)
- A sample backend: [demo/](https://github.com/thebridgedev/bridge-express/tree/main/demo)
- Changes: [CHANGELOG.md](https://github.com/thebridgedev/bridge-express/blob/main/CHANGELOG.md)
