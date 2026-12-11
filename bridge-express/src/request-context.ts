import type { Actor, FlagSet } from '@nebulr-group/bridge-auth-core/server';

/** A request as Express (4 or 5) or Node's `http` gives it: only what this package reads. */
export interface RequestLike {
  headers: Record<string, string | string[] | undefined>;
  method?: string;
  url?: string;
  originalUrl?: string;
}

/** What the bridge middleware (or `bridge.require`) decided about one request. */
export interface BridgeRequestState {
  /** The verified caller, or null on a public route called without a credential that checks out. */
  readonly actor: Actor | null;
  /** The caller's flag results, read once per request. */
  flags(): Promise<FlagSet>;
}

/** The state, and the bridge that decided it, so `requireFlag` and the quota middleware reach the same server. */
interface Kept<B> {
  readonly state: BridgeRequestState;
  readonly bridge: B;
}

const states = new WeakMap<object, Kept<unknown>>();

export function setBridgeState<B>(request: object, state: BridgeRequestState, bridge: B): void {
  states.set(request, { state, bridge });
}

/** What the bridge middleware decided about this request, or undefined before it ran. */
export function bridgeStateOf(request: object): BridgeRequestState | undefined {
  return states.get(request)?.state;
}

/** The bridge that decided this request, or undefined before one ran. */
export function bridgeOf<B>(request: object): B | undefined {
  return states.get(request)?.bridge as B | undefined;
}

/** The path, without its query, as the client sent it (`originalUrl` keeps a router's mount path). */
export function pathOf(request: RequestLike): string {
  const url = request.originalUrl ?? request.url ?? '/';
  const end = url.indexOf('?');
  return end === -1 ? url : url.slice(0, end);
}

export function header(request: { headers: RequestLike['headers'] }, name: string): string | undefined {
  const value = request.headers[name];
  return Array.isArray(value) ? value[0] : value;
}
