import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BridgeError, FlagSet, type Actor, type BridgeServer } from '@nebulr-group/bridge-auth-core/server';
import { bridgeMiddleware, meter, requireEntitlement, requireQuota, syncQuota, USAGE_COUNTED_HEADER } from '../src';

/**
 * requireQuota, syncQuota, requireEntitlement and meter, with auth-core's server stood in for: what they ask of it and
 * how they answer (bridge-nestjs's @RequireQuota, @SyncQuota, @RequireEntitlement and @Meter, as route middleware).
 */
const actor: Actor = { kind: 'person', id: 'usr-1', personId: 'usr-1', workspaceId: 'ws-1', sessionId: 's-1', appId: 'app-1', standing: 'active' };
const limitReached = new BridgeError('plan-required', 'Your plan allows 3 tickets; 3 are in use.', { status: 402, code: 'limit-reached', quota: { metric: 'tickets', limit: 3, used: 3 } });
const locked = new BridgeError('plan-required', 'Locked.', { status: 402, code: 'billing-locked' });

let events: string[];
let holdError: unknown;
let flags: FlagSet;
let flagError: Error | null;

const usage = {
  hold: vi.fn(async (_actor: Actor, metric: string, _options?: unknown) => {
    if (holdError !== null) throw holdError;
    events.push(`hold ${metric}`);
    return {
      id: 'h1',
      metric,
      expiresInSeconds: 120,
      confirm: async (level?: { level: number }) => (events.push(`confirm${level === undefined ? '' : ` level=${level.level}`}`), level === undefined ? undefined : { level: level.level }),
      giveBack: async () => void events.push('giveBack'),
    };
  }),
  set: vi.fn((_actor: Actor, metric: string, level: number) => void events.push(`set ${metric}=${level}`)),
  count: vi.fn((_actor: Actor, metric: string, quantity: number) => void events.push(`count ${metric}+${quantity}`)),
};

const server = {
  check: async (asked: { headers: Record<string, string> }) =>
    asked.headers['authorization'] === 'Bearer good' ? { ok: true, actor } : { ok: false, error: new BridgeError('signed-out', 'No.', { status: 401, code: 'invalid' }) },
  flags: {
    forRequest: async () => {
      if (flagError !== null) throw flagError;
      return flags;
    },
    forVisitor: async () => new FlagSet(),
  },
  usage,
  close: async () => undefined,
} as unknown as BridgeServer;

const bridge = bridgeMiddleware(server, { rules: [{ match: '/open', public: true }] });
const app = express();
app.use(bridge);
let countNow = 2;
app.post('/exports', requireQuota('exports'), (_req, res) => void (events.push('handler'), res.json({ ok: true })));
app.post('/exports-422', requireQuota('exports'), (_req, res) => void (events.push('handler'), res.status(422).json({ ok: false })));
app.post('/tickets', requireQuota('tickets', { current: (ws) => (ws.id === 'ws-1' && ws.userId === 'usr-1' ? countNow : -1) }), (_req, res) => void (events.push('handler'), res.json({ ok: true })));
app.delete('/tickets/:id', syncQuota('tickets', { current: () => countNow }), (_req, res) => void (events.push('handler'), res.json({ ok: true })));
app.get('/analytics', requireEntitlement('analytics'), (_req, res) => void res.json({ ok: true }));
app.post('/imports', meter('imports', 3), (_req, res) => void res.json({ ok: true }));
app.post('/open', requireQuota('exports'), (_req, res) => void res.json({ ok: true }));

const settled = () => new Promise((resolve) => setTimeout(resolve, 20));

beforeEach(() => {
  events = [];
  holdError = null;
  flagError = null;
  flags = new FlagSet(new Map([['bridge:billing.entitlement.analytics', { key: 'bridge:billing.entitlement.analytics', value: true, reason: 'TARGETING_MATCH' }]]));
  countNow = 2;
  vi.clearAllMocks();
});

describe('requireQuota', () => {
  it('holds a unit before the handler and confirms it after a 2xx, naming the metric outside production', async () => {
    const answer = await request(app).post('/exports').set('authorization', 'Bearer good');
    await settled();
    expect(answer.status).toBe(200);
    expect(answer.headers[USAGE_COUNTED_HEADER.toLowerCase()]).toBe('exports');
    expect(events).toEqual(['hold exports', 'handler', 'confirm']);
    expect(usage.hold.mock.calls[0]?.[2]).toEqual({ decision: expect.stringMatching(/^hold-/) });
  });

  it('gives the unit back when the handler answers otherwise', async () => {
    await request(app).post('/exports-422').set('authorization', 'Bearer good');
    await settled();
    expect(events).toEqual(['hold exports', 'handler', 'giveBack']);
  });

  it('a gauge: the confirm carries the count', async () => {
    countNow = 3;
    await request(app).post('/tickets').set('authorization', 'Bearer good');
    await settled();
    expect(events).toEqual(['hold tickets', 'handler', 'confirm level=3']);
  });

  it('refuses with 402 QUOTA_EXCEEDED at the limit, before the handler', async () => {
    holdError = limitReached;
    const answer = await request(app).post('/tickets').set('authorization', 'Bearer good');
    expect([answer.status, answer.body.code, answer.body.metric, answer.body.limit, answer.body.used, answer.body.fix]).toEqual([402, 'QUOTA_EXCEEDED', 'tickets', 3, 3, '/subscription']);
    expect(events).toEqual([]);
  });

  it('refuses with 402 BILLING_GATE_ENGAGED when the workspace is locked for payment', async () => {
    holdError = locked;
    const answer = await request(app).post('/exports').set('authorization', 'Bearer good');
    expect([answer.status, answer.body.code]).toEqual([402, 'BILLING_GATE_ENGAGED']);
  });

  it('fails closed with 503 QUOTA_UNAVAILABLE when Bridge cannot say', async () => {
    holdError = new BridgeError('network', 'down', { status: 0 });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const answer = await request(app).post('/exports').set('authorization', 'Bearer good');
    warn.mockRestore();
    expect([answer.status, answer.body.code, answer.body.reason]).toEqual([503, 'QUOTA_UNAVAILABLE', 'unreachable']);
  });

  it('401 with no caller acting in a workspace: a quota belongs to one', async () => {
    const answer = await request(app).post('/open');
    expect([answer.status, answer.body.message]).toEqual([401, 'A signed-in workspace user is required']);
  });
});

describe('syncQuota', () => {
  it('sets the gauge to the count after a 2xx', async () => {
    countNow = 1;
    await request(app).delete('/tickets/9').set('authorization', 'Bearer good');
    await settled();
    expect(events).toEqual(['handler', 'set tickets=1']);
  });

  it('needs a count function', () => {
    expect(() => syncQuota('tickets', {} as never)).toThrow(/needs a `current` count function/);
  });
});

describe('requireEntitlement', () => {
  it('lets the workspace through when its plan includes the entitlement, refuses with 403 otherwise', async () => {
    expect((await request(app).get('/analytics').set('authorization', 'Bearer good')).status).toBe(200);
    flags = new FlagSet();
    const answer = await request(app).get('/analytics').set('authorization', 'Bearer good');
    expect([answer.status, answer.body.code, answer.body.entitlement]).toEqual([403, 'ENTITLEMENT_REQUIRED', 'analytics']);
  });

  it('fails closed with 503 when flags cannot be read', async () => {
    flagError = new Error('down');
    const answer = await request(app).get('/analytics').set('authorization', 'Bearer good');
    expect([answer.status, answer.body.code]).toEqual([503, 'ENTITLEMENT_UNAVAILABLE']);
  });
});

describe('meter', () => {
  it('counts for the caller once the response is 2xx', async () => {
    await request(app).post('/imports').set('authorization', 'Bearer good');
    await settled();
    expect(events).toEqual(['count imports+3']);
  });
});
