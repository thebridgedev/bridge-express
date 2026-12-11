import type { RouteRule } from './options';
import { pathOf, type RequestLike } from './request-context';

/** A path as the router compares it: no repeated or trailing slash. */
function tidy(path: string): string {
  const collapsed = path.replace(/\/{2,}/g, '/');
  return collapsed.length > 1 ? collapsed.replace(/\/+$/, '') : collapsed;
}

/** A rule's path as a pattern: `*` is one segment, `**` any number. Case is ignored and a trailing slash is optional, as in Express's default router. */
export function pathPattern(path: string): RegExp {
  const escaped = tidy(path)
    .split('/')
    .map((segment) => (segment === '**' ? '.*' : segment === '*' ? '[^/]+' : segment.replace(/[.+?^${}()|[\]\\*]/g, '\\$&')))
    .join('/');
  return new RegExp(`^${escaped}/?$`, 'i');
}

/**
 * The path a rule is matched against: the request's path as a router reads it, repeated slashes collapsed and each
 * segment decoded, so the case, slashes or escapes the client sent cannot steer a request past its rule. The
 * middleware runs before Express picks a route, so this is the path, never a route's declared pattern.
 */
export function rulePathOf(request: RequestLike): string {
  return tidy(
    pathOf(request)
      .split('/')
      .map((segment) => {
        try {
          return decodeURIComponent(segment);
        } catch {
          return segment;
        }
      })
      .join('/'),
  );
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
  readonly pattern: RegExp;
}

export function compileRules(rules: readonly RouteRule[]): CompiledRule[] {
  rules.forEach(checkRule);
  return rules.map((rule) => ({ rule, pattern: pathPattern(rule.match) }));
}

/** The first rule for this request. */
export function findRule(rules: readonly CompiledRule[], request: RequestLike): RouteRule | undefined {
  const path = rulePathOf(request);
  const method = (request.method ?? '').toUpperCase();
  // Express answers HEAD with the GET route's handler: a rule for GET covers HEAD too, so HEAD cannot pass a GET gate.
  const covers = (ruleMethod: string) => ruleMethod === method || (ruleMethod === 'GET' && method === 'HEAD');
  return rules.find(({ rule, pattern }) => (rule.method === undefined || covers(rule.method.toUpperCase())) && pattern.test(path))?.rule;
}
