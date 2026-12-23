# Bridge Express documentation

Guides for `@nebulr-group/bridge-express` 1.0 (alpha), on `@nebulr-group/bridge-auth-core` 1.0. The package accepts and refuses exactly what bridge-nestjs 1.0 does, and uses the same names as every other Bridge package.

## The one rule for app code

**Every gate is best made a feature flag.** A link, a page, a button, an endpoint: if some people get it and others do not, the code asks a flag, and the flag's rule says why: a privilege (`privileges contains "users:write"`), a plan feature (`bridge:billing.entitlement.analytics eq true`) or a rollout. App code never reads the plan or a plan feature to decide what someone may see or do, and the owner can change a flag's rule in the dashboard without a code change. The signed-in person's role and privileges are also available to app code, for display and your own choices. On the page they are never a security check: your server must check again (with a flag or the server Actor's privileges).

Two things are not gates and are not flags: **numbers** are plan limits (`<QuotaGate>` in the browser, `requireQuota` on the backend), and **permission on one specific record** stays in app code ("only the author edits their post").

Before calling the work done, run `npx @nebulr-group/bridge-cli check gates` in the project. It lists every direct role, privilege, plan or plan-feature check with the flag to use instead. Fix each one.

In Express, a route is gated by a rule's `featureFlag`, by `requireFlag('…')` in the route, or by `bridge.require(req, { featureFlag: '…' })` in the handler.

## Guides

- [Quickstart](./quickstart/quickstart.md): install, set up, protect routes
- [Authentication and access](./auth/auth.md): people, keys, rules, `bridge.require`
- [Feature flags](./feature-flags/feature-flags.md): gates and flag reads
- [Plan limits and usage](./plan-limits/plan-limits.md): `requireQuota`, `syncQuota`, `meter`
- [Configuration](./configuration/configuration.md): every setting
- [Error handling](./error-handling/error-handling.md): what each refusal looks like
- [Examples](./examples/examples.md): the management client, webhooks, jobs
