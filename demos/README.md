# Stage demo: bridge-express 1.0

The owner-facing demo of `@nebulr-group/bridge-express` 1.0 (TBP-1192), recorded against the stage app "Port demos".

- `stage-demo/`: a small Express API on the **published** alpha package (`npm install @nebulr-group/bridge-express@alpha`, not the workspace build), written from the package README. It runs on port **3101**.
- `stage-demo/tools/check.mjs`: the same flow as plain requests. It must pass against stage before anyone records.
- `express-api-checks-every-caller.demo.ts`: the demo, for the demo kit (`demo.terminal()` with curl, 9 steps).

## What it shows

| Route | Gate | |
|---|---|---|
| `GET /` | open (a rule) | whether the API can check tokens (revocation list current) |
| `GET /me` | a credential, no flag | the caller; a key gets `403 KEY_ROUTE_NOT_OPEN` |
| `GET /gate` | flag `port-demo-gate` (its rule names a privilege) | a person, the app key, or a workspace key naming its workspace |
| `GET /plan` | flag `port-demo-plan` (its rule names the plan feature `port-demo`) | `402 FEATURE_NOT_IN_PLAN` on Demo Free |
| `POST /webhooks/bridge` | open (a rule), checked by signature | a real event from Bridge accepted (the person renames their workspace), a signed one accepted, a forged one refused |

The steps: the API is ready; no credential is 401; the test person signs in; their token on `/me` and `/gate`; the app key on `/gate` (200) and `/me` (403); the workspace key on `/gate`; the plan gate `402 FEATURE_NOT_IN_PLAN`; a signed webhook accepted and a forged one refused; a real webhook from Bridge accepted; after signing out, the same token refused (`401 revoked`).

## Settings

All from the environment, or from a file named by `DEMO_ENV_FILE` (`KEY=value` lines, read by the API, the tools and the demo). Never put a value in a file in the repo; `stage-demo/.env` is git-ignored.

| Variable | Used by | |
|---|---|---|
| `BRIDGE_ISSUER` | API, tools | the stage app's issuer, `https://…/identity-access/apps/<app id>` |
| `BRIDGE_APP_KEY` | API, check, demo | the app key (the API refuses to start without it) |
| `BRIDGE_WEBHOOK_SECRETS` | API, tools | the app's webhook signing secret |
| `DEMO_WORKSPACE_KEY` | check, demo | the workspace key |
| `DEMO_WORKSPACE_ID` | tools, check, demo | the workspace the key names; optional, else the person's token's workspace |
| `DEMO_USER_EMAIL` | tools | the test person |
| `DEMO_USER_PASSWORD_FILE` | tools | a file holding the test person's password |
| `DEMO_API` | tools, demo | default `http://localhost:3101` |
| `DEMO_API_LOG` | check, demo | the file the API's output goes to: `tools/rename-workspace.mjs` waits there for the API's line saying it accepted Bridge's event. The demo's default is `/tmp/pd-ex-api.log` |
| `PORT` | API | default `3101` |
| `DEMO_TOKEN_FILE` | tools, demo | where the person's token is kept between steps (mode 600); default `$TMPDIR/bridge-express-stage-demo/token` |
| `DEMO_PLAN_GATE_STATUS` | check | `200` once the workspace is on Demo Pro; otherwise the plan gate must answer `402 FEATURE_NOT_IN_PLAN` |
| `BRIDGE_EXPRESS_DEMO_DIR` | demo | the `stage-demo` folder, when the repo is not at `~/code/nebulr/thebridge-platform/worktrees/ports/bridge-express` |

What the stage app must have for every step to pass:

- the test person signs in with email and password, with no second step;
- the workspace is on **Demo Free** when the demo runs (the front-end demos upgrade it with 4242: put it back first);
- `port-demo-gate` is on for the test person, the app key and the workspace key (each must hold the privilege its rule names);
- a webhook secret for the app;
- for the real webhook: the app's webhook on, at a public https address that reaches this API's `/webhooks/bridge`.

### The real webhook

Bridge needs a public https address to deliver to, so the run uses a throwaway tunnel and switches the Port demos app's webhook on only for the run (owner, 11 Dec 2026):

```bash
cloudflared tunnel --no-autoupdate --url http://localhost:3101      # prints https://<name>.trycloudflare.com
# in a bridge-server checkout of feat/port-demo-app (6be557dc or later), the dev container command from
# ~/.config/bridge-server/port-demos/README.md, running:
#   bun --conditions=@bridge-server/source tools/parity/port-demo-webhook.ts --url https://<name>.trycloudflare.com/webhooks/bridge --on
# ... run the check and record ...
#   bun --conditions=@bridge-server/source tools/parity/port-demo-webhook.ts --off
```

Switch it off and close the tunnel after every run. The webhook's settings take the app's developer, never the app key (TBP-917).

## Run it

```bash
cd demos/stage-demo
npm install                      # the alpha package from npm
npm run build
DEMO_ENV_FILE=/path/to/port-demos.env npm start > /tmp/pd-ex-api.log 2>&1   # the API on :3101; its log is DEMO_API_LOG

# in another shell
DEMO_ENV_FILE=/path/to/port-demos.env DEMO_API_LOG=/tmp/pd-ex-api.log npm run check   # every step; must pass before recording
DEMO_ENV_FILE=/path/to/port-demos.env node tools/check.mjs --partial   # only what the settings allow
```

Record (the API running, the check green):

```bash
DEMO_ENV_FILE=/path/to/port-demos.env ~/Workflows/bin/run-demo.sh TBP-1192 \
  ~/code/nebulr/thebridge-platform/worktrees/ports/bridge-express/demos/express-api-checks-every-caller.demo.ts \
  --no-journey "terminal-only backend demo; its check is demos/stage-demo/tools/check.mjs"
```

The check signs the test person out at the end, as the demo does; each run signs in afresh.
