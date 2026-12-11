/**
 * The stage demo of @nebulr-group/bridge-express 1.0 (TBP-1192): a small Express API built from the package's README,
 * on the published alpha package. It runs on port 3101 against the stage app "Port demos".
 *
 * Settings, from the environment (or a file named by DEMO_ENV_FILE, read before anything else; `npm start` also reads
 * `.env` when there is one):
 *   BRIDGE_ISSUER            the app's issuer, https://…/identity-access/apps/<app id>
 *   BRIDGE_APP_KEY           the app's own key (the server refuses to start without it)
 *   BRIDGE_WEBHOOK_SECRETS   the webhook signing secret; two, comma-separated, during a rotation
 *   BRIDGE_DEBUG             true to log what the middleware decides
 *   PORT                     default 3101
 *
 * Every gate is a flag: `/gate` needs `port-demo-gate` (its rule in Bridge names a privilege) and `/plan` needs
 * `port-demo-plan` (its rule names the plan feature `port-demo`). The code never reads a role, a privilege or the plan.
 */
import { existsSync } from 'node:fs';

const envFile = process.env.DEMO_ENV_FILE;
if (envFile) {
  if (!existsSync(envFile)) throw new Error(`DEMO_ENV_FILE names ${envFile}, which does not exist`);
  process.loadEnvFile(envFile);
}

const { default: express } = await import('express');
const { bridgeErrorHandler, bridgeMiddleware, createBridgeServer, verifyWebhook, WebhookSignatureError } = await import('@nebulr-group/bridge-express');

const bridge = bridgeMiddleware(createBridgeServer(), {
  rules: [
    { match: '/', public: true },
    { match: '/webhooks/bridge', method: 'POST', public: true },
    { match: '/gate', featureFlag: 'port-demo-gate' },
    { match: '/plan', featureFlag: 'port-demo-plan' },
  ],
  debug: process.env.BRIDGE_DEBUG === 'true',
});
const secrets = (process.env.BRIDGE_WEBHOOK_SECRETS ?? '').split(',').map((secret) => secret.trim()).filter(Boolean);

const app = express();
app.use(bridge); // every route below needs a credential unless a rule opens it

/** Open to all: whether the server can check tokens, and whether the revocation list is current. */
app.get('/', (_req, res) => {
  const status = bridge.status();
  res.json({ ok: true, revocationList: status === null ? 'starting' : { ready: status.ready, lagMs: Number.isFinite(status.lagMs) ? status.lagMs : null } });
});

/** Who is calling. No flag gates it, so it is for people: a key is refused here. */
app.get('/me', (req, res) => {
  const caller = bridge.actorOf(req);
  res.json({ caller: caller?.kind ?? null, workspace: caller?.workspaceId ?? null });
});

/** Behind the flag port-demo-gate: a person or a key, when the flag is on for them. */
app.get('/gate', (req, res) => {
  const caller = bridge.actorOf(req);
  res.json({ ok: true, flag: 'port-demo-gate', caller: caller?.kind ?? null, workspace: caller?.workspaceId ?? null });
});

/** Behind the flag port-demo-plan: on only for a workspace whose plan has the feature port-demo. */
app.get('/plan', (req, res) => {
  const caller = bridge.actorOf(req);
  res.json({ ok: true, flag: 'port-demo-plan', caller: caller?.kind ?? null, workspace: caller?.workspaceId ?? null });
});

/** Bridge's webhooks: open to the middleware (a rule), checked by their signature over the raw body. */
app.post('/webhooks/bridge', express.raw({ type: 'application/json' }), (req, res) => {
  try {
    const event = verifyWebhook({ body: req.body as Buffer, headers: req.headers, secrets });
    console.log(`[stage-demo] webhook accepted: ${event.type ?? '(no type)'} ${event.id ?? ''}`);
    res.status(200).json({ accepted: true, type: event.type ?? null });
  } catch (error) {
    if (!(error instanceof WebhookSignatureError)) throw error;
    console.log(`[stage-demo] webhook refused: ${error.reason}`);
    res.status(error.reason === 'no-secret' ? 500 : 401).json({ accepted: false, reason: error.reason });
  }
});

app.use(bridgeErrorHandler()); // answers what bridge.require throws

const port = Number(process.env.PORT ?? 3101);
const server = app.listen(port, () => console.log(`[stage-demo] listening on http://localhost:${port}`));

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    server.close();
    void bridge.close().then(() => process.exit(0));
  });
}
