// Renames the test person's workspace as that person would, with their own access token (kept by sign-in.mjs), so that
// Bridge sends the app's webhook a real `tenant.updated` event (not one signed here). With DEMO_API_LOG naming the demo
// API's log, it then waits for the API's own line saying it accepted that event, prints it, and puts the old name back.
// Usage: node tools/rename-workspace.mjs "<new name>". Prints statuses, names and the log line; never the token.
import { existsSync, readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { keptToken, need } from './settings.mjs';

const name = process.argv[2]?.trim();
if (!name) throw new Error('Say the new name: node tools/rename-workspace.mjs "<name>"');
const url = `${new URL(need('BRIDGE_ISSUER')).origin}/v2/accounts/workspace`;
const headers = { 'content-type': 'application/json', authorization: `Bearer ${keptToken()}` };
const log = process.env.DEMO_API_LOG;
if (log && !existsSync(log)) throw new Error(`DEMO_API_LOG names ${log}, which does not exist`);
const lines = () => (log ? readFileSync(log, 'utf8').split('\n') : []);

async function rename(to) {
  const answer = await fetch(url, { method: 'PATCH', headers, body: JSON.stringify({ name: to }) });
  const body = await answer.json().catch(() => null);
  console.log(`Bridge answered ${answer.status}: the workspace is now "${body?.name ?? body?.workspace?.name ?? '?'}"`);
  if (!answer.ok) process.exit(1);
}

const before = await fetch(url, { headers }).then((answer) => (answer.ok ? answer.json() : null));
const oldName = before?.name ?? before?.workspace?.name;
const seen = lines().length;
await rename(name);
if (!log) process.exit(0);

let found;
for (const started = Date.now(); !found && Date.now() - started < 30_000; await sleep(500)) {
  found = lines().slice(seen - 1).find((line) => line.includes('webhook accepted: tenant.updated'));
}
console.log(found ? `The API's log: ${found.trim()}` : 'No webhook reached the API within 30 s');
if (oldName) await rename(oldName);
if (!found) process.exit(1);
