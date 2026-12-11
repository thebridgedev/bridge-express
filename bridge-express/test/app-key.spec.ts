import { describe, expect, it } from 'vitest';
import { createBridgeServer } from '../src';
import { ISSUER } from './support/signed-issuer';

// TBP-1288 (note 6455): a server refuses to START when the app key is missing or blank, with a clear message, but never
// during a build: importing the package (what a bundler or `tsc` does) reads no setting; `createBridgeServer`, called
// when the server starts, reads them from the environment at that moment.
describe('the app key at server start', () => {
  const offline = { fetch: (async () => new Response('{}', { status: 503 })) as typeof fetch };

  it('importing the package reads no setting and never throws', async () => {
    const before = { ...process.env };
    delete process.env['BRIDGE_APP_KEY'];
    delete process.env['BRIDGE_ISSUER'];
    try {
      await expect(import('../src/index')).resolves.toBeDefined();
    } finally {
      Object.assign(process.env, before);
    }
  });

  it.each([
    ['missing', {}],
    ['empty', { BRIDGE_APP_KEY: '' }],
    ['blank', { BRIDGE_APP_KEY: '   ' }],
  ])('refuses to start when the app key is %s', (_how, env) => {
    expect(() => createBridgeServer(offline, { BRIDGE_ISSUER: ISSUER, ...env })).toThrow(/^\[bridge\] createBridgeServer has no app key: pass `appKey`, or set BRIDGE_APP_KEY/);
  });

  it('refuses a blank appKey passed in code, even with one in the environment', () => {
    expect(() => createBridgeServer({ ...offline, issuer: ISSUER, appKey: ' ' }, { BRIDGE_APP_KEY: 'from-env' })).toThrow(/has no app key/);
  });

  it('refuses to start without an issuer', () => {
    expect(() => createBridgeServer(offline, { BRIDGE_APP_KEY: 'key' })).toThrow(/^\[bridge\] createBridgeServer has no issuer/);
  });

  it('reads BRIDGE_ISSUER and BRIDGE_APP_KEY from the environment when called, not when imported', async () => {
    const before = { ...process.env };
    process.env['BRIDGE_ISSUER'] = ISSUER;
    process.env['BRIDGE_APP_KEY'] = 'app-key-set-after-import';
    try {
      const server = createBridgeServer(offline);
      expect(server).toBeDefined();
      await server.close();
    } finally {
      for (const name of ['BRIDGE_ISSUER', 'BRIDGE_APP_KEY']) {
        if (before[name] === undefined) delete process.env[name];
        else process.env[name] = before[name];
      }
    }
  });
});
