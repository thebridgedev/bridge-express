import express from 'express';
import type { Actor, BridgeServer } from '@nebulr-group/bridge-auth-core/server';
import { bridgeErrorHandler, bridgeMiddleware, requireFlag, type Bridge, type BridgeMiddlewareOptions, type RequireOptions } from '../../src';

/** What every test route answers: the kind of caller it sees, or null. */
const answer = (actor: Actor | null) => ({ caller: actor?.kind ?? null });

/**
 * The routes of the backend credentials reference, decided by the middleware and its rules: `gated` needs the flag
 * `reports`, `ungated` only a credential, `open` is public. `people-only` and `keys-only` are public to the middleware
 * and call `bridge.require` with their `accept`, as an Express app limits a route to one kind of credential.
 */
export function middlewareApp(server: BridgeServer, options: BridgeMiddlewareOptions = {}): { app: express.Express; bridge: Bridge } {
  const bridge = bridgeMiddleware(server, {
    rules: [
      { match: '/gated', featureFlag: 'reports' },
      { match: '/open', public: true },
      { match: '/people-only', public: true },
      { match: '/keys-only', public: true },
    ],
    ...options,
  });
  const app = express();
  app.use(bridge);
  app.get('/gated', (req, res) => void res.json(answer(bridge.actorOf(req))));
  app.post('/gated', (req, res) => void res.json(answer(bridge.actorOf(req))));
  app.get('/ungated', (req, res) => void res.json(answer(bridge.actorOf(req))));
  app.get('/open', (req, res) => void res.json(answer(bridge.actorOf(req))));
  app.get('/people-only', async (req, res, next) => {
    try {
      res.json(answer(await bridge.require(req, { accept: 'jwt', featureFlag: 'reports' })));
    } catch (error) {
      next(error);
    }
  });
  app.get('/keys-only', async (req, res, next) => {
    try {
      res.json(answer(await bridge.require(req, { accept: 'api_token', featureFlag: 'reports' })));
    } catch (error) {
      next(error);
    }
  });
  app.get('/flagged', requireFlag('reports'), (req, res) => void res.json(answer(bridge.actorOf(req))));
  app.use(bridgeErrorHandler());
  return { app, bridge };
}

/** The same routes with no middleware: each handler calls `bridge.require` with the route's options (D3). */
export function requireApp(server: BridgeServer): { app: express.Express; bridge: Bridge } {
  const bridge = bridgeMiddleware(server);
  const routes: Record<string, RequireOptions> = {
    gated: { featureFlag: 'reports' },
    ungated: {},
    open: { public: true },
    'people-only': { accept: 'jwt', featureFlag: 'reports' },
    'keys-only': { accept: 'api_token', featureFlag: 'reports' },
  };
  const app = express();
  for (const [route, options] of Object.entries(routes)) {
    const handler = async (req: express.Request, res: express.Response, next: express.NextFunction) => {
      try {
        res.json(answer(await bridge.require(req, options)));
      } catch (error) {
        next(error);
      }
    };
    app.get(`/${route}`, handler);
    app.post(`/${route}`, handler);
  }
  app.use(bridgeErrorHandler());
  return { app, bridge };
}
