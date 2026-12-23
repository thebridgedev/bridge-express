import express from 'express';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BridgeError, FlagSet, type Actor, type BridgeServer } from '@nebulr-group/bridge-auth-core/server';
import { bridgeErrorHandler, bridgeMiddleware, createBridgeServer, requireFlag, type Bridge } from '../src';
import { createSignedIssuer } from './support/signed-issuer';
import { eventually } from './support/eventually';

const person: Actor = { kind: 'person', id: 'usr-1', personId: 'usr-1', workspaceId: 'ws-1', sessionId: 's-1', appId: 'app-1', standing: 'active' };

/** auth-core's server stood in for: a person with `Bearer good`, the flags given. */
function standIn(flags: Record<string, boolean> = {}, visitor: Record<string, boolean> = {}) {
  const set = (values: Record<string, boolean>) => new FlagSet(new Map(Object.entries(values).map(([key, value]) => [key, { key, value, reason: 'TARGETING_MATCH' }])));
  const calls: unknown[][] = [];
  const server = {
    check: async (asked: { headers: Record<string, string> }) =>
      asked.headers['authorization'] === 'Bearer good' ? { ok: true, actor: person } : { ok: false, error: new BridgeError('signed-out', 'No.', { status: 401, code: 'invalid' }) },
    flags: {
      forRequest: async (...args: unknown[]) => (calls.push(['forRequest', ...args]), set(flags)),
      forVisitor: async (...args: unknown[]) => (calls.push(['forVisitor', ...args]), set(visitor)),
      forWorkspace: async (...args: unknown[]) => (calls.push(['forWorkspace', ...args]), set(flags)),
    },
    usage: { quota: async (...args: unknown[]) => (calls.push(['quota', ...args]), null) },
    close: async () => undefined,
  } as unknown as BridgeServer;
  return { server, calls };
}

const ok = (bridge: Bridge) => (req: express.Request, res: express.Response) => void res.json({ caller: bridge.actorOf(req)?.kind ?? null });

describe('rules', () => {
  const { server } = standIn({ reports: true, beta: false });
  const bridge = bridgeMiddleware(server, {
    rules: [
      { match: '/health', public: true },
      { match: '/docs/**', public: true },
      { match: '/items/*', method: 'GET', public: true },
      { match: '/beta', featureFlag: 'beta' },
    ],
  });
  const app = express();
  app.use(bridge);
  app.use(ok(bridge));

  it.each([
    ['GET', '/health', 200],
    ['GET', '/HEALTH/', 200],
    ['GET', '//health?x=1', 200],
    ['GET', '/docs/a/b/c', 200],
    ['GET', '/items/42', 200],
    ['POST', '/items/42', 401],
    ['GET', '/items/42/more', 401],
    ['GET', '/somewhere', 401],
    ['GET', '/%62eta', 401],
  ])('%s %s answers %i to a caller with no credential', async (method, path, status) => {
    const answer = await (method === 'GET' ? request(app).get(path) : request(app).post(path));
    expect(answer.status).toBe(status);
  });

  it('gates a rule on its flag, decoded path or not', async () => {
    for (const path of ['/beta', '/%62eta', '/Beta/']) {
      const answer = await request(app).get(path).set('authorization', 'Bearer good');
      expect([path, answer.status, answer.body.code]).toEqual([path, 403, 'FEATURE_OFF']);
    }
  });

  it('a rule for GET covers HEAD, which Express answers with the GET handler', async () => {
    const gated = bridgeMiddleware(server, { rules: [{ match: '/beta', method: 'GET', featureFlag: 'beta' }] });
    const other = express();
    other.use(gated);
    other.get('/beta', ok(gated));
    expect((await request(other).head('/beta').set('authorization', 'Bearer good')).status).toBe(403);
  });

  it('defaultAccess public lets an unlisted route through, a credential still checked', async () => {
    const open = bridgeMiddleware(server, { defaultAccess: 'public' });
    const other = express();
    other.use(open);
    other.get('/x', ok(open));
    expect((await request(other).get('/x')).body).toEqual({ caller: null });
    expect((await request(other).get('/x').set('authorization', 'Bearer good')).body).toEqual({ caller: 'person' });
    expect((await request(other).get('/x').set('authorization', 'Bearer bad')).body).toEqual({ caller: null });
  });

  it.each([
    [{ match: '/x', path: '/x' }, /old keys/],
    [{ match: '/x', privilege: 'ANONYMOUS' }, /old keys/],
    [{ graphqlField: 'Query.x' }, /GraphQL resolver/],
    [{ public: true }, /needs `match`/],
  ])('stops the start on a rule it cannot follow: %j', (rule, message) => {
    expect(() => bridgeMiddleware(server, { rules: [rule as never] })).toThrow(message);
  });
});

describe('requireFlag', () => {
  it('gates on the flag for the caller the middleware verified', async () => {
    const { server } = standIn({ reports: false, extra: true });
    const bridge = bridgeMiddleware(server);
    const app = express();
    app.use(bridge);
    app.get('/reports', requireFlag('reports'), ok(bridge));
    app.get('/extra', requireFlag({ any: ['reports', 'extra'] }), ok(bridge));
    const refused = await request(app).get('/reports').set('authorization', 'Bearer good');
    expect([refused.status, refused.body.code, refused.body.flag]).toEqual([403, 'FEATURE_OFF', 'reports']);
    expect((await request(app).get('/extra').set('authorization', 'Bearer good')).body).toEqual({ caller: 'person' });
  });

  it('fails closed, saying why, when no bridge middleware ran before it', async () => {
    const app = express();
    app.get('/reports', requireFlag('reports'), (_req, res) => void res.json({ ok: true }));
    const answer = await request(app).get('/reports');
    expect([answer.status, answer.body.code]).toEqual([500, 'BRIDGE_MISCONFIGURED']);
    expect(answer.body.message).toMatch(/runs after the bridge middleware/);
  });
});

describe('bridge.require and the error handler', () => {
  it('passes errors that are not refusals on to the next error handler', async () => {
    const { server } = standIn();
    const app = express();
    app.get('/boom', (_req, _res, next) => next(new Error('boom')));
    app.use(bridgeErrorHandler());
    app.use((error: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => void res.status(500).json({ mine: error.message }));
    expect((await request(app).get('/boom')).body).toEqual({ mine: 'boom' });
    void server;
  });

  it('an invalid accept is a programming error, never a pass', async () => {
    const { server } = standIn();
    const bridge = bridgeMiddleware(server);
    await expect(bridge.require({ headers: { authorization: 'Bearer good' } }, { accept: 'both' as never })).rejects.toThrow(/accept is/);
  });
});

describe('flags (D2)', () => {
  it('forRequest reads once per request where the middleware ran, the visitor read where nobody signed in', async () => {
    const { server, calls } = standIn({ reports: true }, { banner: true });
    const bridge = bridgeMiddleware(server, { rules: [{ match: '/public', public: true }] });
    const app = express();
    app.use(bridge);
    app.use(async (req, res) => {
      const first = await bridge.flags.forRequest(req);
      await bridge.flags.forRequest(req);
      res.json({ reports: first.enabled('reports'), banner: first.enabled('banner'), on: await bridge.enabled(req, 'reports') });
    });
    expect((await request(app).get('/me').set('authorization', 'Bearer good')).body).toEqual({ reports: true, banner: false, on: true });
    expect(calls.filter(([name]) => name === 'forRequest')).toHaveLength(1);
    calls.length = 0;
    expect((await request(app).get('/public')).body).toEqual({ reports: false, banner: true, on: false });
    expect(calls.map(([name]) => name)).toEqual(['forVisitor']);
  });

  it('forVisitor, forWorkspace and quota go to auth-core as they are', async () => {
    const { server, calls } = standIn();
    const bridge = bridgeMiddleware(server);
    await bridge.flags.forVisitor({ country: 'SE' });
    await bridge.flags.forWorkspace('ws-9');
    await bridge.quota('seats', { workspace: 'ws-9' });
    expect(calls).toEqual([['forVisitor', { country: 'SE' }], ['forWorkspace', 'ws-9', {}], ['quota', 'seats', { workspace: 'ws-9' }]]);
  });
});

describe('with auth-core checking real tokens (a signed issuer in memory)', () => {
  let bridge: Bridge | undefined;
  afterEach(async () => {
    await bridge?.close();
    bridge = undefined;
  });

  async function started() {
    const issuer = await createSignedIssuer();
    bridge = bridgeMiddleware(createBridgeServer({ issuer: issuer.issuer, appKey: 'the-app-key', fetch: issuer.fetch, revocationIntervalMs: 50 }), {
      rules: [{ match: '/reports', featureFlag: 'reports' }],
    });
    const app = express();
    app.use(bridge);
    app.get('/me', ok(bridge));
    app.get('/reports', ok(bridge));
    app.post('/notes', ok(bridge));
    return { issuer, app };
  }

  it('lets a signed-in person through, and refuses the same token within seconds once the session ended', async () => {
    const { issuer, app } = await started();
    const token = await issuer.personToken({ sid: 'sess-9' });
    await eventually(async () => expect((await request(app).get('/me').set('authorization', `Bearer ${token}`)).status).toBe(200));
    await issuer.revoke('identity-access', { kind: 'session', id: 'sess-9' });
    await eventually(async () => {
      const answer = await request(app).get('/me').set('authorization', `Bearer ${token}`);
      expect([answer.status, answer.body.code]).toEqual([401, 'revoked']);
    });
  });

  it("gives the Actor the person's email from the verified token, null when it names none", async () => {
    const { issuer, app } = await started();
    app.get('/email', (req, res) => void res.json({ email: bridge?.actorOf(req)?.email }));
    const withEmail = await issuer.personToken({ email: 'alice@acme.test' });
    await eventually(async () => expect((await request(app).get('/email').set('authorization', `Bearer ${withEmail}`)).body).toEqual({ email: 'alice@acme.test' }));
    const without = await issuer.personToken();
    expect((await request(app).get('/email').set('authorization', `Bearer ${without}`)).body).toEqual({ email: null });
  });

  it("gives the Actor the person's role and privileges from the verified token, null and empty when it names none", async () => {
    const { issuer, app } = await started();
    app.get('/role', (req, res) => void res.json({ role: bridge?.actorOf(req)?.role, privileges: bridge?.actorOf(req)?.privileges }));
    const withRole = await issuer.personToken({ role: 'ADMIN', privileges: ['users:write'] });
    await eventually(async () => expect((await request(app).get('/role').set('authorization', `Bearer ${withRole}`)).body).toEqual({ role: 'ADMIN', privileges: ['users:write'] }));
    const without = await issuer.personToken();
    expect((await request(app).get('/role').set('authorization', `Bearer ${without}`)).body).toEqual({ role: null, privileges: [] });
  });

  it('refuses a token past its expiry and one from another issuer', async () => {
    const { issuer, app } = await started();
    const expired = await issuer.personToken({}, { expiresIn: Math.floor(Date.now() / 1000) - 60 });
    const foreign = await issuer.personToken({}, { issuer: 'https://evil.example.test/identity-access/apps/x' });
    await eventually(async () => expect((await request(app).get('/me').set('authorization', `Bearer ${expired}`)).body.code).toBe('expired'));
    expect((await request(app).get('/me').set('authorization', `Bearer ${foreign}`)).status).toBe(401);
  });

  it("gates a rule on Bridge's flag results for the person", async () => {
    const { issuer, app } = await started();
    issuer.setFlags('user-alice', [{ key: 'reports', value: false }]);
    const token = await issuer.personToken();
    await eventually(async () => expect((await request(app).get('/reports').set('authorization', `Bearer ${token}`)).body.code).toBe('FEATURE_OFF'));
    issuer.setFlags('user-alice', [{ key: 'reports', value: true }]);
    const fresh = await issuer.personToken();
    expect((await request(app).get('/reports').set('authorization', `Bearer ${fresh}`)).status).toBe(200);
  });

  it('answers 503, never yes, while the revocation list cannot be followed', async () => {
    const issuer = await createSignedIssuer();
    issuer.setLanesDown(true);
    bridge = bridgeMiddleware(createBridgeServer({ issuer: issuer.issuer, appKey: 'the-app-key', fetch: issuer.fetch, maxLagMs: 1 }));
    const app = express();
    app.use(bridge);
    app.get('/me', ok(bridge));
    const answer = await request(app).get('/me').set('authorization', `Bearer ${await issuer.personToken()}`);
    expect([answer.status, answer.headers['retry-after']]).toEqual([503, '5']);
  });

  it('the management client calls Bridge with the app key, naming the workspace', async () => {
    const { issuer } = await started();
    issuer.answer('GET', '/v2/accounts/workspaces/ws-1', { body: { id: 'ws-1' } });
    await bridge!.management.request('GET', 'accounts', '/workspaces/ws-1', { workspace: 'ws-1' });
    const call = issuer.calls.find((each) => each.url.endsWith('/workspaces/ws-1'));
    expect(call?.headers['x-api-key']).toBe('the-app-key');
    expect(call?.headers['bridge-workspace']).toBe('ws-1');
    expect(call?.headers['bridge-client']).toMatch(/^bridge-express\/\S+ auth-core\/1\.0\.0-alpha\.40$/);
  });
});

describe('debug', () => {
  it('logs what it decides, never the credential', async () => {
    const { server } = standIn();
    const logged: string[] = [];
    const spy = vi.spyOn(console, 'debug').mockImplementation((line: string) => void logged.push(line));
    const bridge = bridgeMiddleware(server, { debug: true });
    const app = express();
    app.use(bridge);
    app.get('/me', ok(bridge));
    await request(app).get('/me').set('authorization', 'Bearer good');
    spy.mockRestore();
    expect(logged.join('\n')).toMatch(/\[bridge\] Allowed/);
    expect(logged.join('\n')).not.toMatch(/good/);
  });
});
