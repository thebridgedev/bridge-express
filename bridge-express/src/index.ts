// Setup: the auth-core server, and the middleware on it (naming table: `bridgeMiddleware(createBridgeServer(…))`).
export { createBridgeServer } from './server';
export { bridgeMiddleware, type Bridge, type BridgeFlagReads, type RequireOptions } from './bridge';
export { BRIDGE_DEFAULTS, type BridgeMiddlewareOptions, type RouteRule, type FeatureFlagRequirement } from './options';
export { bridgeStateOf, type BridgeRequestState, type RequestLike } from './request-context';
export type { Accept } from './require-caller';

// Refusals, and the error handler that answers what `bridge.require` throws.
export { bridgeErrorHandler, featureRefusal, unmetFlag, type ResponseLike } from './refusal';

// Flag gates, plan limits and "count this", as route middleware.
export {
  requireFlag,
  requireQuota,
  syncQuota,
  requireEntitlement,
  meter,
  USAGE_COUNTED_HEADER,
  type BridgeHandler,
  type QuotaWorkspace,
  type QuotaCounter,
  type RequireQuotaOptions,
  type SyncQuotaOptions,
} from './gates';

// The management client.
export {
  BridgeConflictError,
  createBridgeManagement,
  type ApiArea,
  type BridgeManagement,
  type ManagedFlag,
  type FlagBundle,
  type FlagChange,
  type FlagFields,
  type FlagRead,
  type FlagSchedule,
  type FlagUpdate,
  type ManagementOptions,
  type ManagementRequest,
  type Revision,
} from './management/management';

// Webhooks.
export {
  verifyWebhook,
  webhookSignatureHeader,
  signWebhookPayload,
  WebhookSignatureError,
  SIGNATURE_HEADER,
  EVENT_ID_HEADER,
  EVENT_TYPE_HEADER,
  DEFAULT_TOLERANCE_SECONDS,
  type BridgeWebhookEvent,
  type VerifyWebhookInput,
  type WebhookRefusal,
} from './webhooks/verify';

// From auth-core, so an app needs no direct dependency on it.
export { BridgeError, BridgeRefusal, isBridgeError, FlagSet } from '@nebulr-group/bridge-auth-core/server';
export type { Actor, BridgeErrorKind, BridgeServer, BridgeServerOptions, FlagReason, FlagResult, Hint, QuotaSnapshot, VerifyOptions } from '@nebulr-group/bridge-auth-core/server';
