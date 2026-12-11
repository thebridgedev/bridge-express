import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { BridgeError, type BridgeServer } from '@nebulr-group/bridge-auth-core/server';
import { bridgeMiddleware, verifyWebhook, webhookSignatureHeader, WebhookSignatureError } from '../src';

/** Bridge's webhooks on an Express route: the raw body, the signature checked, the route public to the middleware. */
describe('verifyWebhook in an Express app', () => {
  const secret = 'whsec_test';
  const server = { check: async () => ({ ok: false, error: new BridgeError('signed-out', 'No.', { status: 401 }) }), flags: {}, close: async () => undefined } as unknown as BridgeServer;
  const app = express();
  app.use(bridgeMiddleware(server, { rules: [{ match: '/webhooks/bridge', method: 'POST', public: true }] }));
  app.post('/webhooks/bridge', express.raw({ type: 'application/json' }), (req, res) => {
    try {
      const event = verifyWebhook<{ id: string }>({ body: req.body as Buffer, headers: req.headers, secrets: [secret] });
      res.json({ type: event.type, id: event.payload.id });
    } catch (error) {
      if (!(error instanceof WebhookSignatureError)) throw error;
      res.status(401).json({ reason: error.reason });
    }
  });

  it('accepts a body Bridge signed', async () => {
    const body = JSON.stringify({ id: 'ws-1' });
    const answer = await request(app)
      .post('/webhooks/bridge')
      .set('content-type', 'application/json')
      .set('bridge-signature', webhookSignatureHeader(secret, body))
      .set('bridge-event-type', 'workspace.created')
      .send(body);
    expect(answer.body).toEqual({ type: 'workspace.created', id: 'ws-1' });
  });

  it('refuses a forged one', async () => {
    const body = JSON.stringify({ id: 'ws-1' });
    const answer = await request(app).post('/webhooks/bridge').set('content-type', 'application/json').set('bridge-signature', webhookSignatureHeader('whsec_other', body)).send(body);
    expect([answer.status, answer.body.reason]).toEqual([401, 'mismatch']);
  });
});
