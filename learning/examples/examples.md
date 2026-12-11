# Examples

The `demo/` folder of this repository is a whole backend; these are the pieces.

## The management client

`bridge.management` calls Bridge's API with the app key. A call for one workspace names it (`Bridge-Workspace`).

```ts
const workspaces = await bridge.management.workspaces.list();
const members = await bridge.management.workspace('ws_123').members.list();
```

`forCaller(req)` calls as the signed-in person, with their token: Bridge applies their privileges. Use it for what only a person may do, such as their own keys and their workspace's keys.

```ts
app.get('/team', requireFlag('bridge-team-manage'), async (req, res, next) => {
  try {
    res.json(await bridge.management.forCaller(req).workspace.members.list());
  } catch (error) {
    next(error);
  }
});
```

A change made with `ifMatch` (the revision a read gave) is refused with `BridgeConflictError` when the thing changed since: read it again and redo the change.

## Webhooks

Bridge signs each webhook (`Bridge-Signature`). Check it over the raw body, and make the route public to the middleware.

```ts
const bridge = bridgeMiddleware(createBridgeServer(), {
  rules: [{ match: '/webhooks/bridge', method: 'POST', public: true }],
});
const secrets = (process.env.BRIDGE_WEBHOOK_SECRETS ?? '').split(',').filter(Boolean);

app.post('/webhooks/bridge', express.raw({ type: 'application/json' }), (req, res) => {
  try {
    const event = verifyWebhook({ body: req.body, headers: req.headers, secrets });
    // event.id is the same across retries: handle each id once.
    res.sendStatus(204);
  } catch (error) {
    if (error instanceof WebhookSignatureError) return res.status(401).json({ reason: error.reason });
    throw error;
  }
});
```

Keep `express.json()` off this route: the signature covers the bytes exactly as they arrived.

## A scheduled job

```ts
for (const workspaceId of workspaceIdsFromYourDatabase) {
  const flags = await bridge.flags.forWorkspace(workspaceId);
  if (!flags.enabled('weekly-digest')) continue;
  const quota = await bridge.quota('emails', { workspace: workspaceId });
  // ...
}
```

## Several routers

```ts
const api = express.Router();
api.use(bridge);              // only /api is checked
api.get('/me', (req, res) => res.json(bridge.actorOf(req)));
app.use('/api', api);
app.use('/static', express.static('public'));
```

Rules match the whole path (`/api/me`), whatever the router is mounted at.
