import type { RouteRule } from './options';
import { pathOf, type RequestLike } from './request-context';

/** A path as the router compares it: no repeated or trailing slash. */
function tidy(path: string): string {
  const collapsed = path.replace(/\/{2,}/g, '/');
  return collapsed.length > 1 ? collapsed.replace(/\/+$/, '') : collapsed;
}

/** A path's segments as a router compares them: case ignored, no repeated or trailing slash. */
function segmentsOf(path: string): string[] {
  return tidy(path).split('/').map((segment) => segment.toLowerCase());
}

/**
 * A rule's path as a matcher over the request's segments: `*` is one segment, `**` one or more (as bridge-nestjs's pattern). Case is ignored and a
 * trailing slash is optional, as in Express's default router. Each request segment is decoded on its own, so an
 * escaped slash (`a%2Fb`) stays one segment, as Express's router reads it for `/:name`.
 */
export function pathMatcher(path: string): (segments: readonly string[]) => boolean {
  const wanted = segmentsOf(path);
  const at = (rule: number, given: readonly string[], index: number): boolean => {
    if (rule === wanted.length) return index === given.length;
    const part = wanted[rule];
    if (part === '**') {
      for (let next = index + 1; next <= given.length; next++) if (at(rule + 1, given, next)) return true;
      return false;
    }
    if (index >= given.length) return false;
    if (part === '*') return given[index] !== '' && at(rule + 1, given, index + 1);
    return part === given[index] && at(rule + 1, given, index + 1);
  };
  return (segments) => at(0, segments, 0);
}

/**
 * The segments a rule is matched against: the request's path as a router reads it, repeated slashes collapsed and each
 * segment decoded on its own, so the case, slashes or escapes the client sent cannot steer a request past its rule. The
 * middleware runs before Express picks a route, so this is the path, never a route's declared pattern.
 */
export function rulePathOf(request: RequestLike): string[] {
  return segmentsOf(pathOf(request)).map((segment) => {
    try {
      return decodeURIComponent(segment).toLowerCase();
    } catch {
      return segment;
    }
  });
}

/**
 * Whether a rule's `method` covers the request's method, ignoring case and blanks. Express runs a GET handler for HEAD
 * too, so a GET rule covers HEAD: otherwise a HEAD request would run the handler without the rule's gate (TBP-1288). A
 * HEAD rule covers only HEAD. As bridge-nestjs 1.0.0-alpha.12.
 */
export function ruleCoversMethod(ruleMethod: string, method: string): boolean {
  const named = ruleMethod.trim().toUpperCase();
  return named === method || (named === 'GET' && method === 'HEAD');
}

/** Stops the start on a rule this package cannot follow, saying what to write instead. */
export function checkRule(rule: RouteRule): void {
  const given = rule as RouteRule & Record<string, unknown>;
  if ('graphqlField' in given || 'graphqlOperation' in given) {
    throw new Error("[bridge] A route rule names a GraphQL resolver: Express middleware cannot see which resolver runs. Call `bridge.require(req, { featureFlag })` in the resolver instead.");
  }
  if ('path' in given || 'privilege' in given) {
    throw new Error("[bridge] A route rule uses bridge-nestjs's old keys `path` / `privilege`: write `match`, and `public: true` for a route open to everyone.");
  }
  if (typeof rule.match !== 'string' || rule.match === '') {
    throw new Error('[bridge] Every route rule needs `match`: the path it covers, with `*` for one segment and `**` for any number.');
  }
}

export interface CompiledRule {
  readonly rule: RouteRule;
  readonly matches: (segments: readonly string[]) => boolean;
}

export function compileRules(rules: readonly RouteRule[]): CompiledRule[] {
  rules.forEach(checkRule);
  return rules.map((rule) => ({ rule, matches: pathMatcher(rule.match) }));
}

/** The first rule for this request. */
export function findRule(rules: readonly CompiledRule[], request: RequestLike): RouteRule | undefined {
  const path = rulePathOf(request);
  const method = (request.method ?? '').trim().toUpperCase();
  return rules.find(({ rule, matches }) => (rule.method === undefined || ruleCoversMethod(rule.method, method)) && matches(path))?.rule;
}
