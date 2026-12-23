<p align="center">
  <a href="https://thebridge.dev/?utm_source=github&utm_medium=readme&utm_campaign=bridge-express"><picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/thebridgedev/bridge-express/main/.github/assets/banner.png"><img src="https://raw.githubusercontent.com/thebridgedev/bridge-express/main/.github/assets/banner-light.png" alt="The Bridge for Express" width="100%"></picture></a>
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/@nebulr-group/bridge-express"><img src="https://img.shields.io/npm/v/@nebulr-group/bridge-express?color=20006b&label=npm" alt="npm version"></a>
  <a href="https://github.com/thebridgedev/bridge-express/blob/main/LICENSE"><img src="https://img.shields.io/npm/l/@nebulr-group/bridge-express?color=20006b" alt="MIT license"></a>
</p>

<p align="center">
  <a href="https://thebridge.dev/?utm_source=github&utm_medium=readme&utm_campaign=bridge-express"><b>Website</b></a> ·
  <a href="https://thebridge.dev/docs/quickstart/express/?utm_source=github&utm_medium=readme&utm_campaign=bridge-express"><b>Quickstart</b></a> ·
  <a href="https://thebridge.dev/docs/?utm_source=github&utm_medium=readme&utm_campaign=bridge-express"><b>Docs</b></a> ·
  <a href="https://thebridge.dev/docs/ai-assistants/mcp/?utm_source=github&utm_medium=readme&utm_campaign=bridge-express"><b>Set up with your AI assistant</b></a>
</p>

# The Bridge for Express

`@nebulr-group/bridge-express` protects an Express API with Bridge: every request's credential checked against the app's revocation list, flag-gated routes, plan limits and usage counting, the management client and webhook checks, as one middleware on auth-core's server. It accepts and refuses exactly what bridge-nestjs 1.0 does (the backend credentials reference, TBP-412).

**Supported versions:** Express 4 and 5, on Node 20.19 or later (peer range `express ^4.0.0 || ^5.0.0`; `engines.node >=20.19.0`). The oldest and newest are installed, tested and booted from the packed package before every publish.

**[The Bridge](https://thebridge.dev/?utm_source=github&utm_medium=readme&utm_campaign=bridge-express)** is a hosted backend for SaaS apps. It gives you sign-in (passwords, magic links, passkeys, social login and SSO), multi-tenant workspaces with roles, Stripe subscriptions with plan limits, and feature flags, all managed from one dashboard. Your AI coding assistant can set it up for you through the [Bridge MCP server](https://thebridge.dev/docs/ai-assistants/mcp/?utm_source=github&utm_medium=readme&utm_campaign=bridge-express).

## The one rule for app code

**Every gate is best made a feature flag.** A link, a page, a button, an endpoint: if some people get it and others do not, the code asks a flag, and the flag's rule says why: a privilege (`privileges contains "users:write"`), a plan feature (`bridge:billing.entitlement.analytics eq true`) or a rollout. App code never reads the plan or a plan feature to decide what someone may see or do, and the owner can change a flag's rule in the dashboard without a code change. The signed-in person's role and privileges are also available to app code, for display and your own choices. On the page they are never a security check: your server must check again (with a flag or the server Actor's privileges).

Two things are not gates and are not flags: **numbers** are plan limits (`<QuotaGate>` in the browser, `requireQuota` on the backend), and **permission on one specific record** stays in app code ("only the author edits their post").

Before calling the work done, run `npx @nebulr-group/bridge-cli check gates` in the project. It lists every direct role, privilege, plan or plan-feature check with the flag to use instead. Fix each one.

In Express, a route is a rule with `featureFlag` (`rules: [{ match: '/reports/**', featureFlag: 'reports' }]`), `requireFlag('…')` in the route, or `bridge.require(req, { featureFlag: '…' })` in the handler.

## Quick look

```ts
import express from 'express';
import { bridgeErrorHandler, bridgeMiddleware, createBridgeServer } from '@nebulr-group/bridge-express';

const bridge = bridgeMiddleware(createBridgeServer(), {   // BRIDGE_ISSUER, BRIDGE_APP_KEY
  rules: [{ match: '/health', public: true }, { match: '/reports/**', featureFlag: 'reports' }],
});
const app = express();
app.use(bridge);
app.get('/me', (req, res) => res.json({ caller: bridge.actorOf(req) }));
app.use(bridgeErrorHandler());
```

The full API is in [bridge-express/README.md](./bridge-express/README.md); the guides are in [`learning/`](learning/README.md).

## Structure

```
bridge-express/
├── bridge-express/   # The publishable @nebulr-group/bridge-express library
├── demo/             # A sample Express backend
└── learning/         # The guides
```

## Development

```bash
cd bridge-express && npm install && cd ..
npm run build        # the library
npm test             # unit tests: the backend credentials rows, and auth-core against a signing issuer in memory
npm run test:install # the packed package on Express 4 and 5: installed, imported and booted
```

## Demo app

`demo/` is a small backend that shows the whole surface:

- a public health check that reports whether the revocation list is current (`/`);
- the caller (`/me`);
- flag-gated reports and tickets with a plan limit (`/reports`, `/tickets`);
- the workspace's members through the management client (`/team`);
- a webhook receiver (`/webhooks/bridge`).

```bash
BRIDGE_ISSUER=https://…/identity-access/apps/<your app id>
BRIDGE_APP_KEY=…
BRIDGE_WEBHOOK_SECRETS=whsec_…
BRIDGE_DEBUG=true
```

## Publishing

The 1.0 line is released from the `v1` branch (the 0.x line stays on `main`). Published from a version tag through `.github/workflows/publish-pipeline.yml`, only after the Express 4 and 5 install tests pass. `npm run package` builds a `.tgz` locally.

## Other Bridge packages

| Package | For |
|---|---|
| [`@nebulr-group/bridge-svelte`](https://www.npmjs.com/package/@nebulr-group/bridge-svelte) | SvelteKit |
| [`@nebulr-group/bridge-react`](https://www.npmjs.com/package/@nebulr-group/bridge-react) | React |
| [`@nebulr-group/bridge-nextjs`](https://www.npmjs.com/package/@nebulr-group/bridge-nextjs) | Next.js |
| [`@nebulr-group/bridge-angular`](https://www.npmjs.com/package/@nebulr-group/bridge-angular) | Angular |
| [`@nebulr-group/bridge-express`](https://www.npmjs.com/package/@nebulr-group/bridge-express) | Express |
| [`@nebulr-group/bridge-cli`](https://www.npmjs.com/package/@nebulr-group/bridge-cli) | CLI for people and AI agents |
| [`@nebulr-group/bridge-auth-core`](https://www.npmjs.com/package/@nebulr-group/bridge-auth-core) | Any JavaScript app (core) |

## License

[MIT](https://github.com/thebridgedev/bridge-express/blob/main/LICENSE) © Nebulr. Built by [The Bridge](https://thebridge.dev/?utm_source=github&utm_medium=readme&utm_campaign=bridge-express).
