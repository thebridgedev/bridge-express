// The end-to-end check of the stage demo: the same flow as demos/express-api-checks-every-caller.demo.ts, as plain
// requests to the running demo API (npm start, port 3101). It must pass against stage before anyone records.
//
//   node tools/check.mjs             every step; a step whose settings are missing fails the check
//   node tools/check.mjs --partial   runs what the settings allow and skips the rest (before the stage app exists)
//
// Settings: see demos/README.md. Nothing printed here is a key, a password or a token.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { API, signIn, signOut } from './settings.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const partial = process.argv.includes('--partial');
const results = [];

async function call(path, { headers = {}, method = 'GET', body } = {}) {
  const answer = await fetch(`${API}${path}`, { method, headers, body });
  const text = await answer.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    // not JSON
  }
  return { status: answer.status, json, headers: answer.headers };
}

const short = (answer) => `${answer.status}${answer.json?.code ? ` ${answer.json.code}` : ''}${answer.json?.caller !== undefined ? ` caller=${answer.json.caller}` : ''}${answer.json?.reason ? ` reason=${answer.json.reason}` : ''}`;

/** One step: what it shows, and a function that throws when it does not hold. Missing settings skip it. */
async function step(name, needs, run) {
  const missing = needs.filter((setting) => !process.env[setting]?.trim());
  if (missing.length > 0) {
    results.push({ name, outcome: partial ? 'SKIP' : 'FAIL', detail: `needs ${missing.join(', ')}` });
    return;
  }
  try {
    results.push({ name, outcome: 'PASS', detail: (await run()) ?? '' });
  } catch (error) {
    results.push({ name, outcome: 'FAIL', detail: error instanceof Error ? error.message : String(error) });
  }
}

function expectAnswer(answer, status, check = () => true) {
  const statuses = Array.isArray(status) ? status : [status];
  if (!statuses.includes(answer.status) || !check(answer.json ?? {})) throw new Error(`answered ${short(answer)}, expected ${statuses.join(' or ')}`);
  return short(answer);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const PERSON = ['BRIDGE_ISSUER', 'DEMO_USER_EMAIL', 'DEMO_USER_PASSWORD_FILE'];
let person = null;
const bearer = () => ({ authorization: `Bearer ${person.token}` });

await step('the API answers on its open route', [], async () => {
  for (const until = Date.now() + 10_000; ; await sleep(500)) {
    try {
      return expectAnswer(await call('/'), 200);
    } catch (error) {
      if (Date.now() > until) throw new Error(`nothing answers at ${API}: ${error instanceof Error ? error.message : error}`);
    }
  }
});

await step("the API's revocation list is current (it can check tokens)", ['BRIDGE_ISSUER', 'BRIDGE_APP_KEY'], async () => {
  for (const until = Date.now() + 20_000; ; await sleep(500)) {
    const answer = await call('/');
    if (answer.json?.revocationList?.ready === true) return `ready, lag ${answer.json.revocationList.lagMs} ms`;
    if (Date.now() > until) throw new Error(`not ready: ${JSON.stringify(answer.json)}`);
  }
});

await step('no credential: 401', [], async () => expectAnswer(await call('/me'), 401));

await step('the test person signs in', PERSON, async () => {
  person = await signIn();
  return `workspace ${person.workspace}`;
});

await step("a person's token: /me answers 200, the caller a person", PERSON, async () => {
  if (person === null) throw new Error('not signed in');
  return expectAnswer(await call('/me', { headers: bearer() }), 200, (body) => body.caller === 'person');
});

await step("a person's token on the flag-gated route (port-demo-gate): 200", PERSON, async () => {
  if (person === null) throw new Error('not signed in');
  return expectAnswer(await call('/gate', { headers: bearer() }), 200, (body) => body.caller === 'person');
});

await step('the app key on the flag-gated route: 200, the caller the app key', ['BRIDGE_APP_KEY'], async () =>
  expectAnswer(await call('/gate', { headers: { 'x-api-key': process.env.BRIDGE_APP_KEY } }), 200, (body) => body.caller === 'app_key'),
);

await step('the app key on a route no flag gates: 403 KEY_ROUTE_NOT_OPEN', ['BRIDGE_APP_KEY'], async () =>
  expectAnswer(await call('/me', { headers: { 'x-api-key': process.env.BRIDGE_APP_KEY } }), 403, (body) => body.code === 'KEY_ROUTE_NOT_OPEN'),
);

await step('a workspace key naming its workspace on the flag-gated route: 200', ['DEMO_WORKSPACE_KEY'], async () => {
  const workspace = process.env.DEMO_WORKSPACE_ID?.trim() || person?.workspace;
  if (!workspace) throw new Error('no workspace: set DEMO_WORKSPACE_ID, or let the person sign in first');
  return expectAnswer(
    await call('/gate', { headers: { 'x-api-key': process.env.DEMO_WORKSPACE_KEY, 'bridge-workspace': workspace } }),
    200,
    (body) => body.caller === 'service_account_key' && body.workspace === workspace,
  );
});

await step('the plan gate (port-demo-plan) on a plan without port-demo: 402 FEATURE_NOT_IN_PLAN', PERSON, async () => {
  if (person === null) throw new Error('not signed in');
  // The reference row: a flag the plan keeps off answers 402 FEATURE_NOT_IN_PLAN, type urn:bridge:problem:entitlement-missing.
  // DEMO_PLAN_GATE_STATUS=200 overrides it, once the workspace is on Demo Pro.
  if (process.env.DEMO_PLAN_GATE_STATUS?.trim() === '200') return expectAnswer(await call('/plan', { headers: bearer() }), 200);
  return expectAnswer(
    await call('/plan', { headers: bearer() }),
    402,
    (body) => body.code === 'FEATURE_NOT_IN_PLAN' && body.type === 'urn:bridge:problem:entitlement-missing',
  );
});

function signed(forged) {
  const line = execFileSync(process.execPath, [join(here, 'sign-webhook.mjs'), join(here, '..', 'event.json'), ...(forged ? ['--forged'] : [])], { encoding: 'utf8' }).trim();
  const at = line.indexOf(':');
  return { [line.slice(0, at)]: line.slice(at + 1).trim(), 'content-type': 'application/json', 'bridge-event-type': 'workspace.updated' };
}

await step('a webhook signed with the app\'s webhook secret: accepted', ['BRIDGE_WEBHOOK_SECRETS'], async () =>
  expectAnswer(await call('/webhooks/bridge', { method: 'POST', headers: signed(false), body: readFileSync(join(here, '..', 'event.json')) }), 200, (body) => body.accepted === true),
);

await step('a forged webhook: 401', [], async () =>
  expectAnswer(await call('/webhooks/bridge', { method: 'POST', headers: signed(true), body: readFileSync(join(here, '..', 'event.json')) }), 401, (body) => body.reason === 'mismatch'),
);

// A real event from Bridge: the person renames their workspace, Bridge sends the app's webhook through the address the
// Port demos app has on file (a tunnel to this API, switched on for the run), and the API's own log says it accepted it.
await step('a real webhook from Bridge (the person renames their workspace): accepted', [...PERSON, 'BRIDGE_WEBHOOK_SECRETS', 'DEMO_API_LOG'], async () => {
  if (person === null) throw new Error('not signed in');
  const out = execFileSync(process.execPath, [join(here, 'rename-workspace.mjs'), 'Demo workspace (renamed by the check)'], { encoding: 'utf8' });
  const line = out.split('\n').find((text) => text.startsWith("The API's log:"));
  if (!line) throw new Error(out.trim());
  return line.replace("The API's log: ", '');
});

await step('after signing out, the same token is refused (401 revoked) within seconds', PERSON, async () => {
  if (person === null) throw new Error('not signed in');
  await signOut(person.token);
  const started = Date.now();
  for (;;) {
    const answer = await call('/me', { headers: bearer() });
    if (answer.status === 401) return `${expectAnswer(answer, 401, (body) => body.code === 'revoked')} after ${((Date.now() - started) / 1000).toFixed(1)} s`;
    if (Date.now() - started > 15_000) throw new Error(`still ${short(answer)} 15 s after signing out`);
    await sleep(500);
  }
});

const width = Math.max(...results.map((result) => result.name.length));
for (const result of results) console.log(`${result.outcome.padEnd(4)}  ${result.name.padEnd(width)}  ${result.detail}`);
const failed = results.filter((result) => result.outcome === 'FAIL').length;
const skipped = results.filter((result) => result.outcome === 'SKIP').length;
console.log(`\n${results.length - failed - skipped} passed, ${failed} failed, ${skipped} skipped against ${API}`);
process.exitCode = failed > 0 ? 1 : 0;
