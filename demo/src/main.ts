import { bridgeMiddleware, createBridgeServer } from '@nebulr-group/bridge-express';
import { createApp, RULES } from './app';

/**
 *   BRIDGE_ISSUER            the app's issuer (required)
 *   BRIDGE_APP_KEY           the app's own key (required: the server refuses to start without it)
 *   BRIDGE_WEBHOOK_SECRETS   the webhook signing secret; two, comma-separated, during a rotation
 *   BRIDGE_DEBUG             true to log what the middleware decides
 *
 * `npm start` reads `.env` when there is one (node --env-file-if-exists).
 */
const bridge = bridgeMiddleware(createBridgeServer(), { rules: RULES, debug: process.env.BRIDGE_DEBUG === 'true' });
const secrets = (process.env.BRIDGE_WEBHOOK_SECRETS ?? '').split(',').map((secret) => secret.trim()).filter(Boolean);
const port = Number(process.env.PORT ?? 3000);
const server = createApp(bridge, secrets).listen(port, () => console.log(`[demo] listening on http://localhost:${port}`));

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    server.close();
    void bridge.close().then(() => process.exit(0));
  });
}
