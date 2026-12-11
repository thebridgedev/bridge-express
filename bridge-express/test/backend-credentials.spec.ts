import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { BACKEND_CREDENTIALS, CREDENTIAL_HEADERS, type Row } from './conformance/backend-credentials';
import { bridgeFor } from './conformance/bridge-stand-in';
import { middlewareApp, requireApp } from './support/apps';

/**
 * TBP-412: bridge-express 1.0 meets every line of the backend credentials reference. The rows and the stand-in for
 * Bridge are bridge-nestjs 1.0.0-alpha.12's `test/conformance` files, copied unchanged; the same rows run against the
 * middleware (with its rules) and against `bridge.require` called in a handler, and must give the same answers.
 */
async function call(app: Parameters<typeof request>[0], row: Row) {
  let sent = (row.method ?? 'GET') === 'POST' ? request(app).post(`/${row.route}`) : request(app).get(`/${row.route}`);
  for (const [name, value] of Object.entries(CREDENTIAL_HEADERS[row.credential])) sent = sent.set(name, value);
  return sent;
}

function meets(answer: Awaited<ReturnType<typeof call>>, row: Row): void {
  expect({ status: answer.status, code: answer.body?.code }).toEqual({ status: row.status, code: row.code ?? answer.body?.code });
  if (row.message !== undefined) expect(String(answer.body?.message)).toContain(row.message);
  if (row.caller !== undefined) expect(answer.body?.caller).toBe(row.caller);
  if (row.type !== undefined) expect(answer.body?.type).toBe(row.type);
  if (row.flag !== undefined) expect(answer.body?.flag).toBe(row.flag);
  for (const [name, part] of Object.entries(row.headers ?? {})) expect(String(answer.headers[name])).toContain(part);
}

const rows = BACKEND_CREDENTIALS.map((row) => [row.line, row] as const);

describe('backend credentials reference (TBP-412): the bridge middleware', () => {
  it('has all 31 rows of bridge-nestjs 1.0.0-alpha.12', () => expect(BACKEND_CREDENTIALS).toHaveLength(31));
  it.each(rows)('%s', async (_line, row) => meets(await call(middlewareApp(bridgeFor(row)).app, row), row));
});

describe('backend credentials reference (TBP-412): bridge.require', () => {
  it.each(rows)('%s', async (_line, row) => meets(await call(requireApp(bridgeFor(row)).app, row), row));
});
