/**
 * bridge-express 1.0 on stage (TBP-1192, milestone "Plugin quality & backend SDK"): a fresh Express API on the
 * published alpha package (demos/stage-demo, port 3101) answers a person's token, the app key and a workspace key,
 * refuses the plan gate, accepts a real webhook from Bridge (sent through a tunnel to the demo API) and refuses a forged one, and refuses a token once its session ends.
 * The ticket's "How to demo", as terminal steps with curl.
 *
 * Before recording: the demo API runs (`npm start` in demos/stage-demo) and `npm run check` there passes against
 * stage (demos/README.md). It is a terminal-only demo: record with --no-journey "terminal-only backend demo; the
 * flow's check is demos/stage-demo/tools/check.mjs".
 *
 * Settings come from the environment, or from the file DEMO_ENV_FILE names (demos/README.md lists them). No key,
 * password or token is in this file; the commands name keys by their variables, and their values are masked too.
 */
import { readFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, expect } from '../demo-kit';

if (process.env.DEMO_ENV_FILE) process.loadEnvFile(process.env.DEMO_ENV_FILE);

// The demo file is staged into the kit to run, so the app's folder is absolute.
const APP_DIR = process.env.BRIDGE_EXPRESS_DEMO_DIR ?? join(homedir(), 'code/nebulr/thebridge-platform/worktrees/ports/bridge-express/demos/stage-demo');
const API = process.env.DEMO_API ?? 'http://localhost:3101';
const TOKEN_FILE = process.env.DEMO_TOKEN_FILE ?? join(tmpdir(), 'bridge-express-stage-demo', 'token');
const SECRETS = ['BRIDGE_APP_KEY', 'DEMO_WORKSPACE_KEY', 'BRIDGE_WEBHOOK_SECRETS']
	.flatMap((name) => (process.env[name] ?? '').split(','))
	.map((value) => value.trim())
	.filter((value) => value.length > 0);
// The demo API's log, where it says which webhooks it accepted (demos/README.md).
const API_LOG = process.env.DEMO_API_LOG ?? '/tmp/pd-ex-api.log';
const STATUS = `-w '\\nHTTP %{http_code}\\n'`;
const shell = { cwd: APP_DIR, promptDir: 'my-express-api', redact: SECRETS, env: { DEMO_TOKEN_FILE: TOKEN_FILE } };

test('bridge-express 1.0: an Express API that checks every caller the way bridge-nestjs does', async ({ demo }) => {
	const { step } = demo;
	let token = '';
	let workspace = process.env.DEMO_WORKSPACE_ID ?? '';

	await step('A fresh Express API runs on bridge-express 1.0 from npm, and is ready to check tokens', async () => {
		const { output } = await demo.terminal(`npm ls @nebulr-group/bridge-express --depth=0 && curl -s ${API}/ ${STATUS}`, { ...shell, clear: true });
		expect(output).toContain('@nebulr-group/bridge-express@1.0.0-alpha');
		expect(output).toContain('"ready":true');
	});

	await step('Without a credential, the API refuses the call', async () => {
		const { output } = await demo.terminal(`curl -s ${API}/me ${STATUS}`, shell);
		expect(output).toContain('HTTP 401');
	});

	await step('The test person signs in to Bridge, as they would in any app', async () => {
		const { output } = await demo.terminal('npm run -s sign-in', shell);
		expect(output).toContain('Signed in as');
		token = readFileSync(TOKEN_FILE, 'utf8').trim();
		workspace ||= /in workspace (\S+?)\.?$/m.exec(output)?.[1] ?? '';
		expect(workspace).not.toBe('');
	});

	await step("With the person's token, the API knows who is calling, and the route behind the flag opens", async () => {
		const { output } = await demo.terminal(
			`curl -s ${API}/me -H "Authorization: Bearer $TOKEN" ${STATUS} && curl -s ${API}/gate -H "Authorization: Bearer $TOKEN" ${STATUS}`,
			{ ...shell, env: { ...shell.env, TOKEN: token } },
		);
		expect(output).toContain('"caller":"person"');
		expect(output).not.toMatch(/HTTP (4|5)\d\d/);
	});

	await step("The app's own key opens the flag-gated route, but not a route no flag gates", async () => {
		const { output } = await demo.terminal(`curl -s ${API}/gate -H "x-api-key: $BRIDGE_APP_KEY" ${STATUS} && curl -s ${API}/me -H "x-api-key: $BRIDGE_APP_KEY" ${STATUS}`, shell);
		expect(output).toContain('"caller":"app_key"');
		expect(output).toContain('KEY_ROUTE_NOT_OPEN');
		expect(output).toContain('HTTP 403');
	});

	await step('A workspace key opens the flag-gated route for the workspace it names', async () => {
		const { output } = await demo.terminal(`curl -s ${API}/gate -H "x-api-key: $DEMO_WORKSPACE_KEY" -H "Bridge-Workspace: $WORKSPACE" ${STATUS}`, {
			...shell,
			env: { ...shell.env, WORKSPACE: workspace },
		});
		expect(output).toContain('"caller":"service_account_key"');
		expect(output).toContain('HTTP 200');
	});

	await step('On the Demo Free plan, the route behind the plan feature answers 402: not in the plan', async () => {
		const { output } = await demo.terminal(`curl -s ${API}/plan -H "Authorization: Bearer $TOKEN" ${STATUS}`, { ...shell, env: { ...shell.env, TOKEN: token } });
		expect(output).toContain('"code":"FEATURE_NOT_IN_PLAN"');
		expect(output).toContain('urn:bridge:problem:entitlement-missing');
		expect(output).toContain('HTTP 402');
	});

	await step('The person renames their workspace in Bridge; Bridge sends the app a webhook, and the API accepts it', async () => {
		const { output } = await demo.terminal(`node tools/rename-workspace.mjs "Demo workspace (renamed)"`, {
			...shell,
			env: { ...shell.env, DEMO_API_LOG: API_LOG },
			waitLabel: 'Waited for Bridge',
		});
		expect(output).toContain('webhook accepted: tenant.updated');
	});

	await step('A webhook forged without the secret is refused', async () => {
		const { output } = await demo.terminal(
			`curl -s -X POST ${API}/webhooks/bridge -H "content-type: application/json" -H "bridge-event-type: tenant.updated" -H "$(node tools/sign-webhook.mjs event.json --forged)" --data-binary @event.json ${STATUS}`,
			shell,
		);
		expect(output).toContain('"reason":"mismatch"');
		expect(output).toContain('HTTP 401');
	});

	await step('After the person signs out, the same token is refused within seconds', async () => {
		const { output } = await demo.terminal(`npm run -s sign-out && sleep 5 && curl -s ${API}/me -H "Authorization: Bearer $TOKEN" ${STATUS}`, {
			...shell,
			env: { ...shell.env, TOKEN: token },
		});
		expect(output).toContain('"code":"revoked"');
		expect(output).toContain('HTTP 401');
	});
});
