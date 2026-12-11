// Boots the built demo (demo/dist) as `npm start` does, with an issuer nobody answers and a placeholder app key, and
// checks the open health route answers 200 and /me 401. Then without the app key: the demo must refuse to start.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const demo = join(dirname(fileURLToPath(import.meta.url)), '..', 'demo');
const env = { ...process.env, BRIDGE_ISSUER: 'http://127.0.0.1:9/identity-access/apps/demo-smoke', PORT: '3917' };

function run(extra) {
  return spawn(process.execPath, ['dist/main.js'], { cwd: demo, env: { ...env, ...extra }, stdio: ['ignore', 'pipe', 'pipe'] });
}

const refused = run({ BRIDGE_APP_KEY: '' });
let errors = '';
refused.stderr.on('data', (chunk) => (errors += chunk));
const code = await new Promise((resolve) => refused.on('exit', resolve));
if (code === 0 || !errors.includes('[bridge] createBridgeServer has no app key')) {
  console.error(`the demo started without an app key (exit ${code}): ${errors}`);
  process.exit(1);
}

const child = run({ BRIDGE_APP_KEY: 'demo-smoke-key' });
try {
  let health;
  for (let attempt = 0; attempt < 50; attempt++) {
    try {
      health = await fetch('http://127.0.0.1:3917/');
      break;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  const me = await fetch('http://127.0.0.1:3917/me');
  console.log(`no app key: refused; health=${health?.status} me=${me.status}`);
  if (health?.status !== 200 || me.status !== 401) process.exitCode = 1;
} finally {
  child.kill('SIGTERM');
}
