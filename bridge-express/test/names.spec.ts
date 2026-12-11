import { describe, expect, it } from 'vitest';
import * as pkg from '../src';

/**
 * The export test (TBP-840): every value bridge-express exports, by name. The names come from the naming table: section
 * 1's Express column (`bridgeMiddleware(createBridgeServer(…))`, `bridge.require`, `requireFlag`, `flags.forRequest /
 * forVisitor / forWorkspace`, `quota`, `management`, `verifyWebhook`), bridge-nestjs's names where Express does the same
 * thing (section 6), and auth-core's re-exported. Names proposed for the table by this port (TBP-1192) are marked.
 */
const VALUES = [
  // Setup (section 1).
  'createBridgeServer',
  'bridgeMiddleware',
  'BRIDGE_DEFAULTS',
  'bridgeStateOf',
  // Gates (section 1: requireFlag); plan limits and "count this" as route middleware (proposed: requireQuota, syncQuota, requireEntitlement, meter).
  'requireFlag',
  'requireQuota',
  'syncQuota',
  'requireEntitlement',
  'meter',
  'USAGE_COUNTED_HEADER',
  // Refusals (proposed: bridgeErrorHandler; featureRefusal and unmetFlag as bridge-nestjs).
  'bridgeErrorHandler',
  'featureRefusal',
  'unmetFlag',
  // Management client (section 6).
  'createBridgeManagement',
  'BridgeConflictError',
  // Webhooks (section 6).
  'verifyWebhook',
  'webhookSignatureHeader',
  'signWebhookPayload',
  'WebhookSignatureError',
  'SIGNATURE_HEADER',
  'EVENT_ID_HEADER',
  'EVENT_TYPE_HEADER',
  'DEFAULT_TOLERANCE_SECONDS',
  // auth-core, re-exported (BridgeRefusal: proposed for the Express column, auth-core's own name).
  'BridgeError',
  'BridgeRefusal',
  'isBridgeError',
  'FlagSet',
].sort();

/** The members of the object `bridgeMiddleware` returns: section 1 (`require`, `flags`, `quota`, `management`) and bridge-nestjs's `BridgeService` methods. */
const MEMBERS = ['server', 'ready', 'require', 'actorOf', 'flags', 'enabled', 'quota', 'count', 'flush', 'verify', 'check', 'status', 'metadata', 'management', 'close'].sort();

describe('names (naming table, TBP-840)', () => {
  it('exports exactly the values the table names', () => {
    expect(Object.keys(pkg).sort()).toEqual(VALUES);
  });

  it('the bridge has the members the table names, and flags reads named as auth-core (D2)', () => {
    const server = { flags: {}, ready: Promise.resolve() } as never;
    const bridge = pkg.bridgeMiddleware(server);
    expect(typeof bridge).toBe('function');
    expect(Object.getOwnPropertyNames(bridge).filter((name) => !['length', 'name', 'prototype', 'arguments', 'caller'].includes(name)).sort()).toEqual(MEMBERS);
    expect(Object.keys(bridge.flags).sort()).toEqual(['forRequest', 'forVisitor', 'forWorkspace']);
  });

  it('never says "tenant" (D5)', () => {
    expect(Object.keys(pkg).filter((name) => /tenant/i.test(name))).toEqual([]);
  });
});
