# Plan limits and usage

Numbers are plan limits, not flags. Bridge keeps the count and the plan sets the limit; the app says where a unit is used.

## A counter: something that happened

```ts
app.post('/exports', requireFlag('exports'), requireQuota('exports'), handler);
```

Before the handler runs, Bridge holds one unit for this request, so two requests never get the last one. When the response is 2xx the unit counts; otherwise it goes back (Bridge also gives it back itself after 120 seconds). At the limit the request is refused before the handler with `402 QUOTA_EXCEEDED` (`metric`, `limit`, `used`, `fix`). A `metered` limit never refuses; the overage is billed.

## A gauge: something that exists

```ts
app.post('/tickets', requireQuota('tickets', { current: (workspace) => tickets.countFor(workspace.id) }), create);
app.delete('/tickets/:id', syncQuota('tickets', { current: (workspace) => tickets.countFor(workspace.id) }), remove);
```

`current` is your own count for the workspace. After a 2xx the gauge is set to it, so a lost update heals with the next one. `workspace` holds the verified `id`, `userId`, `actor` and `request`, from the token only.

## "Count this"

```ts
app.post('/imports', meter('rows.imported', 100), handler);
bridge.count(bridge.actorOf(req)!, 'rows.imported', 100);   // or in code
```

Counted for the caller's workspace once the response is 2xx, sent in batches. A limit on it is a flag's rule (`requireFlag`), compared by Bridge.

## Plan features

`requireEntitlement('analytics')` refuses with `403 ENTITLEMENT_REQUIRED` unless the workspace's plan includes it. Prefer a flag whose rule names the plan feature (`requireFlag('analytics')`): it answers `402 FEATURE_NOT_IN_PLAN` and the rule says why.

## Without a request

```ts
const quota = await bridge.quota('tickets', { workspace: 'ws_123' });   // { used, limit, policy, ... } or null
```

## When Bridge cannot say

A limit that cannot be checked refuses with `503 QUOTA_UNAVAILABLE`; nothing goes through uncounted. Its `reason` says why (`missing_privilege`, `key_refused`, `refused`, `unreachable`, `misconfigured`) and the message how to fix it. A workspace locked for payment answers `402 BILLING_GATE_ENGAGED`.

All of these run after the bridge middleware and need a caller acting in a workspace (401 otherwise) and the app key.
