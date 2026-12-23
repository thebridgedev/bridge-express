# Changelog

The 1.0 line (on `@nebulr-group/bridge-auth-core` 1.0). The 0.x line stays on `main` and its tags.

## [Unreleased]

## [1.0.0-alpha.5] - 2026-12-23

**Caught up with:** `@nebulr-group/bridge-nestjs` **1.0.0-alpha.17** (docs only), on `@nebulr-group/bridge-auth-core` **1.0.0-alpha.40** (unchanged).

### Changed

- Docs only: signed-out visitors see only flags with no rule; any rule waits for sign-in. "Marked public" flags and `--public` are gone from the docs, and the `hints` argument of `flags.forVisitor` is marked deprecated in its doc comment (Bridge ignores hints for a visitor). No behaviour change.
- Docs only: a flag's rule now reads "can be changed in the dashboard without a code change" everywhere (it said "the owner can change"). No code change.

## [1.0.0-alpha.4] - 2026-12-23

**Caught up with:** `@nebulr-group/bridge-nestjs` **1.0.0-alpha.16** (docs only), on `@nebulr-group/bridge-auth-core` **1.0.0-alpha.40** (unchanged).

### Changed

- **Docs wording: your own server checks again (TBP-1367).** Where the docs say the signed-in person's role and privileges are never a security check on the page, they used to add "the server always checks again", which read as if Bridge's server did that check for your own endpoints. They now say: your server must check again (with a flag or the server Actor's privileges). Docs and doc comments only; no code change.
- **Docs: choosing the app.** The quickstart says to choose the app after `bridge auth login`: `bridge app list` and `bridge app use <id>`, or `bridge app create --name` for a new one.

## [1.0.0-alpha.3] - 2026-12-23

**Caught up with:** `@nebulr-group/bridge-nestjs` **1.0.0-alpha.15**, on `@nebulr-group/bridge-auth-core` **1.0.0-alpha.40** (was 1.0.0-alpha.39; the exact version this package depends on) (TBP-1367). bridge-nestjs's credential rows are unchanged; all 31 answer as before.

### Added

- **The Actor carries the caller's role and privileges (from auth-core 1.0.0-alpha.40), as in bridge-nestjs 1.0.0-alpha.15.** `bridge.actorOf(req)` and `bridge.require(req)` give `role` (`string | null`) and `privileges` (`readonly string[]`), read from the verified credential: a person's from their token; a job's privileges from its token; a key's as Bridge answered when it checked the key; a job and every key have no role (null). The `Actor` type this package exports is auth-core's, where they are optional, like `email`, and auth-core always sets them. They are for display and the app's own choices: every gate is best made a feature flag, and they change at the next token renewal (minutes), not at once. Additive: nothing existing changes.

## [1.0.0-alpha.2] - 2026-12-21

**Caught up with:** `@nebulr-group/bridge-nestjs` **1.0.0-alpha.14**, on `@nebulr-group/bridge-auth-core` **1.0.0-alpha.39** (was 1.0.0-alpha.36; the exact version this package depends on) (TBP-1360). bridge-nestjs's credential rows are unchanged since alpha.12; all 31 answer as before. auth-core's other changes since alpha.36 (the server sign-in session, alpha.37; `signInMismatch` for front ends, alpha.38; the session's clear answer when Bridge refuses a sign-in, alpha.39) are not used here: `bridgeMiddleware` answers no session routes.

### Added

- **The Actor carries the person's email (from auth-core 1.0.0-alpha.37), as in bridge-nestjs 1.0.0-alpha.14.** `bridge.actorOf(req)` and `bridge.require(req)` give `email`, read from the verified token: the person's email, or null when the token names none (an API key, a job). The `Actor` type this package re-exports from auth-core gains it as optional (`email?: string | null`), so an `Actor` built by hand (a test fake) needs none; read a missing one as null. The Actor still has no role, privileges or plan.

## [1.0.0-alpha.1] - 2026-12-11

**Caught up with:** `@nebulr-group/bridge-nestjs` **1.0.0-alpha.13**, on `@nebulr-group/bridge-auth-core` **1.0.0-alpha.36** (the exact version this package depends on). bridge-nestjs's credential rows are unchanged since alpha.12.

Names proposed, may change before beta: the Express-specific names in the naming table's section 3 (`bridgeMiddleware`, `bridgeErrorHandler`, `requireFlag`, `requireQuota`, `requireEntitlement`, …) are not yet approved as final.

### Fixed

- **A workspace key keeps working after its workspace changes plan (TBP-1321).** auth-core 1.0.0-alpha.35 refused every key of a workspace as `revoked` once its plan had changed (an upgrade, downgrade or checkout), though Bridge still accepted it. With auth-core 1.0.0-alpha.36 a plan change no longer refuses a workspace's keys; a person's token is still refused until it renews.

## [1.0.0-alpha.0] - 2026-12-11

The first 1.0 alpha, built from bridge-nestjs 1.0, the reference for every Bridge backend.

**Caught up with:** `@nebulr-group/bridge-nestjs` **1.0.0-alpha.12**, on `@nebulr-group/bridge-auth-core` **1.0.0-alpha.35** (the exact version this package depends on).

### Added

- **Setup, in Express's own style (naming table):** `bridgeMiddleware(createBridgeServer(…), options)`. `createBridgeServer` is auth-core's, with `BRIDGE_ISSUER` and `BRIDGE_APP_KEY` read from the environment when it is called, and this package named in `Bridge-Client` (`bridge-express/<version> auth-core/<version>`, TBP-1257). The middleware is also the object with every call: `require`, `actorOf`, `flags`, `enabled`, `quota`, `count`, `flush`, `verify`, `check`, `status`, `metadata`, `management`, `close`, `server`, `ready`.
- **Refuses to start without the app key (TBP-1288).** `createBridgeServer` throws `[bridge] createBridgeServer has no app key …` when the key is missing, empty or blank. Importing the package reads no setting, so a build never needs it.
- **The same answers as bridge-nestjs (TBP-412).** The middleware and `bridge.require` decide as bridge-nestjs 1.0.0-alpha.12's guard and `BridgeService.require`: a person's token or a key, the revocation list, a key refused on a route no flag gates (`403 KEY_ROUTE_NOT_OPEN`), the feature-refusal bodies (`402 FEATURE_NOT_IN_PLAN`, `403 FEATURE_OFF`), the workspace's refusals for a write, `503` never yes. bridge-nestjs's 31 backend credentials rows run unchanged against both.
- **Route rules (D1):** `rules: [{ match, method, public, featureFlag }]`, `defaultAccess`, `strictWrites`, `manageRoute`, `debug`. As bridge-nestjs 1.0.0-alpha.12 (TBP-1288): a `GET` rule covers `HEAD` too (Express runs the GET handler for HEAD), a `HEAD` rule covers only `HEAD`, and a rule's method ignores case and blanks. Each path segment is decoded on its own, so an escaped slash (`a%2Fb`) stays one segment, as Express's router reads it.
- **`bridge.require(req, { accept, featureFlag, public, strict })` (D3)** throws auth-core's `BridgeRefusal`; **`bridgeErrorHandler()`** answers it.
- **Flags (D2):** `bridge.flags.forRequest(req)`, `forVisitor()`, `forWorkspace(id)`; `requireFlag(requirement)` route middleware.
- **Plan limits and usage:** `requireQuota(metric, { current })`, `syncQuota`, `requireEntitlement`, `meter`, `bridge.quota(metric, { workspace })`, with bridge-nestjs's bodies (`402 QUOTA_EXCEEDED`, `402 BILLING_GATE_ENGAGED`, `503 QUOTA_UNAVAILABLE` with its `reason`).
- **The management client** (`bridge.management`, `createBridgeManagement`), bridge-nestjs's: every call names `bridge-express`, then auth-core, in `Bridge-Client`, through auth-core's `bridgeClientFetch` (only to Bridge's origin, only with a credential).
- **Webhooks:** `verifyWebhook` and its helpers, bridge-nestjs's.
- **Supported versions:** Express 4 and 5, Node 20.19 or later. CI runs the unit suite on both, installs the packed package, checks its exports and boots a real app on each before every publish.
- A sample backend (`demo/`) and the guides (`learning/`).

### Removed

- The 0.x API (`bridgeAuth`, `BridgeHttpService`, `BridgeConfigService`, `FeatureFlagService`, …), which talked to the old Bridge. It stays on the 0.x line.
