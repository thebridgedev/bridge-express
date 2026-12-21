import express from 'express';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { bridgeMiddleware, createBridgeServer, type Bridge } from '../src';
import { VERSION } from '../src/version';
import { createSignedIssuer } from './support/signed-issuer';
import { eventually } from './support/eventually';

// TBP-1257: a backend on bridge-express names bridge-express, then auth-core, in Bridge-Client on every request to
// Bridge that carries a credential (through auth-core's `packages`), and reads the revocation lanes with the app key only.
describe('the package a backend runs', () => {
  let bridge: Bridge | undefined;
  afterEach(async () => {
    await bridge?.close();
    bridge = undefined;
  });

  it('VERSION is the package.json version', () => {
    const pkg = JSON.parse(readFileSync(join(__dirname, '..', 'package.json'), 'utf8')) as { version: string };
    expect(VERSION).toBe(pkg.version);
  });

  it('names bridge-express, then auth-core, in Bridge-Client on every request with the app key (auth-core 1.0.0-alpha.39)', async () => {
    const issuer = await createSignedIssuer();
    const sent: { path: string; key: string | null; client: string | null }[] = [];
    const watched = ((input: RequestInfo | URL, init?: RequestInit) => {
      const asked = new Request(input as RequestInfo, init);
      sent.push({ path: new URL(asked.url).pathname, key: asked.headers.get('x-api-key'), client: asked.headers.get('bridge-client') });
      return issuer.fetch(input, init);
    }) as typeof fetch;
    bridge = bridgeMiddleware(createBridgeServer({ issuer: issuer.issuer, appKey: 'app-key', fetch: watched }));
    const app = express();
    app.use(bridge);
    app.get('/me', (req, res) => void res.json({ kind: bridge?.actorOf(req)?.kind }));
    const token = await issuer.personToken();
    await eventually(async () => {
      const answer = await request(app).get('/me').set('authorization', `Bearer ${token}`);
      expect(answer.status).toBe(200);
    });
    const withKey = () => sent.filter((each) => each.key !== null);
    await eventually(async () => expect(withKey().some((each) => each.path.includes('/revocations/'))).toBe(true));
    const expected = new RegExp(`^bridge-express/${VERSION.replace(/\./g, '\\.')} auth-core/\\S+$`);
    for (const each of withKey()) expect(each.client).toMatch(expected);
    expect(sent.filter((each) => each.path.includes('/revocations/') && each.key === null)).toEqual([]);
    expect(sent.filter((each) => each.path.endsWith('/packages-seen'))).toEqual([]);
  });
});
