# Feature flags

Every gate is a flag. Create the flag in Bridge, give it a rule (a privilege, a plan feature, a rollout), and gate the route on it. The code never reads the plan. The caller's `role` and `privileges` are also on the Actor, for display and your own choices; the flag stays the gate, and its rule can be changed in the dashboard without a code change.

## Gate a route

Three ways, the same answer:

```ts
// In the rules: one place for many routes. The way to gate a route for keys.
bridgeMiddleware(server, { rules: [{ match: '/reports/**', featureFlag: 'reports' }] });

// In the route, after the middleware.
app.post('/exports', requireFlag('exports'), handler);
app.get('/beta', requireFlag({ any: ['beta', 'staff-preview'] }), handler);

// In the handler.
const caller = await bridge.require(req, { featureFlag: 'reports' });
```

A flag that is off answers:

- `402 FEATURE_NOT_IN_PLAN` when the plan is what keeps it off (an upgrade would turn it on). The body is also an RFC 9457 problem (`type: urn:bridge:problem:entitlement-missing`) and names the plan feature and where to upgrade (`fix`, the `manageRoute` option).
- `403 FEATURE_OFF` for anything else: the rule, a rollout, switched off, or Bridge could not answer.

Both name the `flag`.

## Read flags

```ts
const flags = await bridge.flags.forRequest(req);   // the caller's results
if (flags.enabled('new-export')) { /* ... */ }
await bridge.enabled(req, 'new-export');           // the same, one flag
```

`forRequest` reads once per request where the middleware ran; a second read uses the first answer. On a public route with nobody signed in it gives what Bridge shows any visitor.

```ts
await bridge.flags.forVisitor();             // only flags with no rule, asked with no credential
await bridge.flags.forWorkspace('ws_123');   // one workspace, for a job with no request
```

`forWorkspace` reads with the app key and keeps each answer for `workspaceReadsTtlMs` (30 seconds by default, a `createBridgeServer` option). The names are auth-core's (`server.flags.forRequest / forVisitor / forWorkspace`), the same in every Bridge server package.

## Standard flags

Bridge has flags for its own features: `bridge-billing-manage`, `bridge-team-manage`, `bridge-app-active`, `bridge-audit-read`. Gate the routes behind those features on them, like any other flag.
