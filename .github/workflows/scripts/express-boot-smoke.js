// Boots a real Express app on the packed package (TBP-741, TBP-825): a public route answers 200, a protected one
// 401 with the reference's body, under a router mounted at /api. Then the start without an app key: refused with
// the package's message, never a server that checks nothing (TBP-1288). Run from a folder where the packed
// @nebulr-group/bridge-express and one Express major are installed.
const express = require('express');
const { bridgeMiddleware, createBridgeServer, bridgeErrorHandler } = require('@nebulr-group/bridge-express');

// Nothing here needs the network: a request with no credential is refused before the issuer is asked anything.
const ISSUER = 'http://127.0.0.1:9/identity-access/apps/install-smoke';

(async () => {
  const expressVersion = require('express/package.json').version;

  // 1. No app key: the server refuses to start.
  let refused = '';
  try {
    createBridgeServer({ issuer: ISSUER }, { BRIDGE_APP_KEY: '  ' });
  } catch (error) {
    refused = String(error && error.message);
  }
  if (!/^\[bridge\] createBridgeServer has no app key/.test(refused)) throw new Error(`no app key was not refused: "${refused}"`);

  // 2. ES module import of the same package (an `import` from an ESM app).
  const esm = await import('@nebulr-group/bridge-express');
  if (typeof esm.bridgeMiddleware !== 'function' || typeof esm.createBridgeServer !== 'function') throw new Error('ESM import misses bridgeMiddleware / createBridgeServer');

  // 3. A real app, booted.
  const bridge = bridgeMiddleware(createBridgeServer({ issuer: ISSUER, appKey: 'smoke-app-key' }), {
    rules: [{ match: '/api/health', public: true }],
  });
  const api = express.Router();
  api.get('/health', (_req, res) => res.json({ ok: true }));
  api.get('/secret', (req, res) => res.json({ caller: bridge.actorOf(req) }));
  const app = express();
  app.use(bridge);
  app.use('/api', api);
  app.use(bridgeErrorHandler());
  const server = await new Promise((resolve) => {
    const listening = app.listen(0, () => resolve(listening));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const health = await fetch(`${base}/api/health`);
  const secret = await fetch(`${base}/api/secret`);
  const body = await secret.json();
  server.close();
  await bridge.close();
  console.log(`express=${expressVersion} health=${health.status} secret=${secret.status} www-authenticate=${secret.headers.get('www-authenticate')}`);
  if (health.status !== 200 || secret.status !== 401 || !/needs a credential/.test(body.message) || secret.headers.get('www-authenticate') !== 'Bearer') process.exit(1);
  process.exit(0);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
