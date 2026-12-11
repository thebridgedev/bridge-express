import express from 'express';
import {
  bridgeErrorHandler,
  meter,
  requireFlag,
  requireQuota,
  verifyWebhook,
  WebhookSignatureError,
  type Bridge,
} from '@nebulr-group/bridge-express';

interface Ticket {
  id: number;
  workspace: string;
  title: string;
}

/**
 * The demo backend: every route needs a signed-in caller unless a rule makes it public, and every gate is a flag.
 * The routes are made here so a test can start them on any bridge; `main.ts` starts them on the real one.
 */
export function createApp(bridge: Bridge, webhookSecrets: string[]): express.Express {
  const tickets: Ticket[] = [];
  const app = express();
  app.use(bridge);

  /** Open to all (a rule): whether token checks are set up and the revocation list is current. */
  app.get('/', (_req, res) => {
    const status = bridge.status();
    res.json({ ok: true, revocationList: status === null ? 'starting' : { ready: status.ready, lagMs: Number.isFinite(status.lagMs) ? status.lagMs : null } });
  });

  /** Who is calling: the verified caller. */
  app.get('/me', (req, res) => {
    res.json(bridge.actorOf(req));
  });

  /** Gated by a rule's flag: its rule in Bridge says who may (a privilege, a plan feature, a rollout). Keys too. */
  app.get('/reports', async (req, res) => {
    const flags = await bridge.flags.forRequest(req);
    res.json({ reports: [], canExport: flags.enabled('reports-export') });
  });

  /** The caller's workspace tickets, behind a flag. */
  app.get('/tickets', requireFlag('tickets'), (req, res) => {
    const workspace = bridge.actorOf(req)?.workspaceId ?? '';
    res.json(tickets.filter((ticket) => ticket.workspace === workspace));
  });

  /** A new ticket: a flag says who may, the plan's limit says how many (a gauge: the app counts what exists). */
  app.post(
    '/tickets',
    express.json(),
    requireFlag('tickets-create'),
    requireQuota('tickets', { current: (workspace) => tickets.filter((ticket) => ticket.workspace === workspace.id).length }),
    meter('tickets.created'),
    (req, res) => {
      const ticket = { id: tickets.length + 1, workspace: bridge.actorOf(req)?.workspaceId ?? '', title: String(req.body?.title ?? 'Untitled') };
      tickets.push(ticket);
      res.status(201).json(ticket);
    },
  );

  /** The caller's workspace members, read as the caller: Bridge applies their privileges. */
  app.get('/team', requireFlag('bridge-team-manage'), async (req, res, next) => {
    try {
      res.json(await bridge.management.forCaller(req).workspace.members.list());
    } catch (error) {
      next(error);
    }
  });

  /** A check inside a handler: only a signed-in person (no key), with the flag on. */
  app.get('/billing', async (req, res, next) => {
    try {
      const caller = await bridge.require(req, { accept: 'jwt', featureFlag: 'bridge-billing-manage' });
      res.json({ workspace: caller.workspaceId });
    } catch (error) {
      next(error);
    }
  });

  /** Bridge's webhooks: public to the middleware (a rule), checked by signature over the raw body. */
  app.post('/webhooks/bridge', express.raw({ type: 'application/json' }), (req, res) => {
    try {
      const event = verifyWebhook({ body: req.body as Buffer, headers: req.headers, secrets: webhookSecrets });
      console.log(`[demo] webhook ${event.type ?? '(no type)'} ${event.id ?? ''}`);
      res.sendStatus(204);
    } catch (error) {
      if (!(error instanceof WebhookSignatureError)) throw error;
      res.status(error.reason === 'no-secret' ? 500 : 401).json({ reason: error.reason, message: error.message });
    }
  });

  app.use(bridgeErrorHandler());
  return app;
}

/** The demo's rules: what is open to everyone and which flag a route needs. */
export const RULES = [
  { match: '/', public: true },
  { match: '/webhooks/bridge', method: 'POST', public: true },
  { match: '/billing', public: true },
  { match: '/reports', featureFlag: 'reports' },
];
