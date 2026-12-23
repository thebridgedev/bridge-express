# Quickstart

Protect an Express API with Bridge in a few minutes. You need an app on Bridge (its issuer) and its app key.

## 1. Install

```bash
npm install @nebulr-group/bridge-express@alpha express
```

Express 4 and 5 are both supported, on Node 20.19 or later.

## 2. Set the environment

```bash
BRIDGE_ISSUER=https://api.thebridge.dev/identity-access/apps/<your app id>
BRIDGE_APP_KEY=<the app key>
```

Create the app key with `npx @nebulr-group/bridge-cli key create` (after `npx @nebulr-group/bridge-cli auth login` and choosing the app (`npx @nebulr-group/bridge-cli app list`, then `npx @nebulr-group/bridge-cli app use <id>` for one you have, or `npx @nebulr-group/bridge-cli app create --name "<name>"` for a new one, which it chooses)), or on the dashboard's Keys page. Keep it on the server.

Express does not read a `.env` file by itself. Start the server with `node --env-file=.env server.js`, or load the file before `createBridgeServer()` runs. Without the key the server refuses to start, with a message that starts `[bridge] createBridgeServer has no app key`: Bridge serves the app's revocation list to the app's own key only, so a server without it could check no token.

## 3. Add the middleware

```ts
import express from 'express';
import { bridgeErrorHandler, bridgeMiddleware, createBridgeServer } from '@nebulr-group/bridge-express';

const bridge = bridgeMiddleware(createBridgeServer(), {
  rules: [
    { match: '/health', public: true },
    { match: '/reports/**', featureFlag: 'reports' },
  ],
});

const app = express();
app.use(bridge);

app.get('/health', (_req, res) => res.json({ ok: true }));
app.get('/me', (req, res) => res.json(bridge.actorOf(req)));
app.get('/reports/monthly', (_req, res) => res.json({ rows: [] }));

app.use(bridgeErrorHandler());
app.listen(3000);
```

`createBridgeServer()` is auth-core's server with the settings read from the environment and this package named to Bridge. `bridgeMiddleware(server, options)` returns the middleware, which is also the object with every call a handler needs (`bridge.require`, `bridge.flags`, `bridge.quota`, `bridge.management`).

## 4. Try it

```bash
curl -i localhost:3000/health                      # 200
curl -i localhost:3000/me                          # 401, needs a credential
curl -i -H "Authorization: Bearer $TOKEN" localhost:3000/me   # 200, the caller
```

Get a person's token from your front end (`bridge.token()` in auth-core, `bridgeFetch` in bridge-svelte) or with `npx @nebulr-group/bridge-cli token`.

## Next

- [Authentication and access](../auth/auth.md)
- [Feature flags](../feature-flags/feature-flags.md)
