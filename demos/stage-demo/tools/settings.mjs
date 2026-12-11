// The demo's settings and its test person's sign-in, shared by sign-in.mjs, sign-webhook.mjs and check.mjs.
// Every value comes from the environment, or from a file named by DEMO_ENV_FILE (KEY=value lines). Nothing here
// prints a key, a password or a token.
import { createHash, randomBytes } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

if (process.env.DEMO_ENV_FILE) {
  if (!existsSync(process.env.DEMO_ENV_FILE)) throw new Error(`DEMO_ENV_FILE names ${process.env.DEMO_ENV_FILE}, which does not exist`);
  process.loadEnvFile(process.env.DEMO_ENV_FILE);
}

/** A setting that must be there. */
export function need(name) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is not set (see demos/README.md)`);
  return value;
}

/** Where the demo API answers. */
export const API = (process.env.DEMO_API ?? 'http://localhost:3101').replace(/\/+$/, '');

/** Where the test person's access token is kept between steps: a file only this user can read. */
export const TOKEN_FILE = process.env.DEMO_TOKEN_FILE ?? join(tmpdir(), 'bridge-express-stage-demo', 'token');

/** The test person's password, read from the file DEMO_USER_PASSWORD_FILE names (never from the environment itself). */
function password() {
  const file = need('DEMO_USER_PASSWORD_FILE');
  if (!existsSync(file)) throw new Error(`DEMO_USER_PASSWORD_FILE names ${file}, which does not exist`);
  return readFileSync(file, 'utf8').trim();
}

/** The issuer's endpoints, from its metadata (version 2 of Bridge's API), or the contract's paths when it lists none. */
export async function endpoints() {
  const issuer = need('BRIDGE_ISSUER').replace(/\/+$/, '');
  const answer = await fetch(`${issuer}/.well-known/openid-configuration`);
  if (!answer.ok) throw new Error(`the issuer's metadata answered ${answer.status}`);
  const metadata = await answer.json();
  const app = metadata.bridge_app ?? issuer.split('/').pop();
  const origin = new URL(issuer).origin;
  const listed = metadata.bridge_endpoints?.['2'] ?? {};
  return {
    app,
    signIn: listed.sign_in ?? metadata.authorization_challenge_endpoint ?? `${origin}/v2/identity-access/apps/${app}/sign-in`,
    token: listed.token ?? metadata.token_endpoint ?? `${origin}/v2/identity-access/apps/${app}/token`,
    signOut: listed.sign_out ?? `${origin}/v2/identity-access/sign-out`,
  };
}

async function post(url, body, headers = {}) {
  const answer = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
  const text = await answer.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    // not JSON
  }
  return { status: answer.status, json, text };
}

/**
 * Signs the test person in as their app would: email and password at the sign-in endpoint (with PKCE), then the code
 * at the token endpoint. Keeps the access token in TOKEN_FILE and returns who signed in.
 */
export async function signIn() {
  const email = need('DEMO_USER_EMAIL');
  const where = await endpoints();
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const workspace = process.env.DEMO_WORKSPACE_ID?.trim();
  const started = await post(where.signIn, { email, password: password(), code_challenge: challenge, code_challenge_method: 'S256', ...(workspace ? { workspace } : {}) });
  if (started.status !== 200 || typeof started.json?.code !== 'string') {
    throw new Error(`signing in answered ${started.status}: ${JSON.stringify(started.json?.code === undefined ? started.json : { next: Object.keys(started.json) }).slice(0, 300)}`);
  }
  const traded = await post(where.token, { grant_type: 'authorization_code', code: started.json.code, code_verifier: verifier });
  if (traded.status !== 200 || typeof traded.json?.access_token !== 'string') throw new Error(`trading the code answered ${traded.status}`);
  mkdirSync(dirname(TOKEN_FILE), { recursive: true, mode: 0o700 });
  writeFileSync(TOKEN_FILE, traded.json.access_token, { mode: 0o600 });
  chmodSync(TOKEN_FILE, 0o600);
  const claims = JSON.parse(Buffer.from(traded.json.access_token.split('.')[1], 'base64url').toString('utf8'));
  return { email, workspace: traded.json.workspace ?? claims.tid ?? null, token: traded.json.access_token };
}

/** Ends the session of a token, as signing out in an app does. */
export async function signOut(token) {
  const where = await endpoints();
  const ended = await post(where.signOut, {}, { authorization: `Bearer ${token}` });
  if (ended.status !== 200) throw new Error(`signing out answered ${ended.status}: ${ended.text.slice(0, 200)}`);
}

/** The token kept by the last sign-in. */
export function keptToken() {
  if (!existsSync(TOKEN_FILE)) throw new Error('no one is signed in: run `npm run sign-in` first');
  return readFileSync(TOKEN_FILE, 'utf8').trim();
}
