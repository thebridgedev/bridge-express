# Error handling

Every refusal has the same status, body and headers as bridge-nestjs's. The middleware and the route middleware (`requireFlag`, `requireQuota`, ...) answer their refusals themselves. `bridge.require` throws a `BridgeRefusal` (auth-core's class: `status`, `body`, `headers`); add `bridgeErrorHandler()` after your routes to answer it.

```ts
app.use(bridgeErrorHandler());   // a BridgeRefusal is answered; any other error goes on to your own handler
```

## What a caller can get

| Status | `code` | When |
|---|---|---|
| 401 | (none) | No credential. `message` says which one the route takes; `WWW-Authenticate: Bearer`. |
| 401 | the verifier's reason (`expired`, `revoked`, `inactive`, ...) | The credential did not check out. `message` is `The credential is not valid`, or `Access was taken away` when revoked. |
| 403 | `KEY_ROUTE_NOT_OPEN` | A key on a route no flag gates. |
| 403 | `FEATURE_OFF` | The route's flag is off for the caller. |
| 402 | `FEATURE_NOT_IN_PLAN` | The plan keeps the route's flag off. Also a problem: `type: urn:bridge:problem:entitlement-missing`. |
| 402 | `BILLING_GATE_ENGAGED` | A write in a workspace locked for payment. |
| 403 | (Bridge's problem) | A write in a workspace that is not active: `type: urn:bridge:problem:workspace-not-active`. |
| 402 | `QUOTA_EXCEEDED` | A plan limit has nothing left. |
| 403 | `ENTITLEMENT_REQUIRED` | `requireEntitlement` and the plan lacks it. |
| 503 | (none) or `QUOTA_UNAVAILABLE`, `ENTITLEMENT_UNAVAILABLE` | Bridge cannot be checked right now: never a yes. `Retry-After: 5` on a credential check. |
| 500 | `BRIDGE_MISCONFIGURED` | `requireFlag` or a quota middleware ran without the bridge middleware before it. |

A body that is Bridge's own problem (no `code`) is sent as `application/problem+json`; every other body as `application/json`.

## In the browser

auth-core and the front-end packages read these bodies: a 402 with `fix` sends the person to upgrade, a 401 to sign in again.
