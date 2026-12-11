import express from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { bridgeMiddleware, createBridgeServer, type Bridge, type RouteRule } from '../src';
import { createSignedIssuer, type SignedIssuer } from './support/signed-issuer';

/**
 * A route rule's `method` (TBP-1288), the cases of bridge-nestjs 1.0.0-alpha.12's test/rule-methods.spec.ts. Express
 * runs a GET handler for HEAD too, so a rule for GET covers HEAD: otherwise a HEAD request would run the gated handler
 * without the rule's flag gate. The path is matched like any rule: case, a trailing slash, repeated slashes and escapes
 * cannot steer around it. (Express answers a POST 200, where NestJS answers 201.)
 */
const ran: string[] = [];

async function start(issuer: SignedIssuer, rules: RouteRule[], defaultAccess: 'public' | 'protected'): Promise<{ app: express.Express; bridge: Bridge }> {
  const bridge = bridgeMiddleware(createBridgeServer({ issuer: issuer.issuer, appKey: 'app-key-for-tests', fetch: issuer.fetch, revocationIntervalMs: 50, usageFlushMs: 20 }), { defaultAccess, rules });
  const app = express();
  app.use(bridge);
  app.get('/reports', (_req, res) => void (ran.push('reports'), res.json({ ok: true })));
  app.post('/reports', (_req, res) => void (ran.push('write'), res.json({ ok: true })));
  app.get('/files/:name', (_req, res) => void (ran.push('file'), res.json({ ok: true })));
  await bridge.ready;
  return { app, bridge };
}

describe('route rules with a method (TBP-1288)', () => {
  let issuer: SignedIssuer;
  let started: { app: express.Express; bridge: Bridge } | undefined;
  let token: string;

  beforeEach(async () => {
    ran.length = 0;
    issuer = await createSignedIssuer();
    token = await issuer.personToken();
  });

  afterEach(async () => {
    await started?.bridge.close();
    started = undefined;
  });

  const call = (method: 'get' | 'head' | 'post', path: string, bearer?: string) => {
    const made = request(started!.app)[method](path);
    return bearer === undefined ? made : made.set('authorization', `Bearer ${bearer}`);
  };

  for (const method of ['GET', 'get', 'Get', ' GET ']) {
    it(`a "${method}" rule's flag gate covers HEAD, which runs the same handler (open app)`, async () => {
      started = await start(issuer, [{ match: '/reports', method, featureFlag: 'reports' }], 'public');
      expect((await call('head', '/reports')).status).toBe(401);
      expect((await call('head', '/reports', token)).status).toBe(403);
      expect(ran).toEqual([]);
      issuer.setFlags('user-alice', [{ key: 'reports', value: true }]);
      expect((await call('head', '/reports', token)).status).toBe(200);
      expect(ran).toEqual(['reports']);
    });
  }

  it("a GET rule's flag gate covers HEAD for a signed-in caller without the flag (protected app)", async () => {
    started = await start(issuer, [{ match: '/reports', method: 'GET', featureFlag: 'reports' }], 'protected');
    expect((await call('head', '/reports', token)).status).toBe(403);
    expect((await call('get', '/reports', token)).status).toBe(403);
    expect(ran).toEqual([]);
  });

  it('a public GET rule opens HEAD too, and nothing else', async () => {
    started = await start(issuer, [{ match: '/reports', method: 'GET', public: true }], 'protected');
    expect((await call('head', '/reports')).status).toBe(200);
    expect((await call('get', '/reports')).status).toBe(200);
    expect((await call('post', '/reports')).status).toBe(401);
  });

  it('a HEAD rule covers only HEAD, and a POST rule never covers GET or HEAD', async () => {
    started = await start(issuer, [
      { match: '/reports', method: 'HEAD', featureFlag: 'reports' },
      { match: '/reports', method: 'POST', public: true },
    ], 'public');
    expect((await call('head', '/reports', token)).status).toBe(403);
    expect((await call('get', '/reports')).status).toBe(200);
    expect((await call('post', '/reports')).status).toBe(200);
  });

  it('a GET rule is matched whatever case, slashes or escapes the client sends, for HEAD and GET', async () => {
    started = await start(issuer, [{ match: '/files/*', method: 'GET', featureFlag: 'reports' }], 'public');
    for (const path of ['/files/a', '/FILES/a', '/Files/a/', '//files/a', '/files//a', '/%66iles/a', '/files/%2e%2e', '/files/a%2Fb']) {
      for (const method of ['head', 'get'] as const) {
        const answer = await call(method, path);
        // 404 when the router finds no route: no handler runs either way.
        expect([`${method} ${path}`, [401, 404].includes(answer.status)]).toEqual([`${method} ${path}`, true]);
      }
    }
    expect(ran).toEqual([]);
  });
});
