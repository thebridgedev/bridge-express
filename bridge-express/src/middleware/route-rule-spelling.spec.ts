// TBP-1300 — Express routes /REPORTS, /Reports and /reports/ to the /reports
// handler (case-insensitive, non-strict). A route rule must reach those
// spellings too, or the handler runs past it. These tests use the REAL
// BridgeConfigService so the rule matching is what is under test.

import { createAuthMiddleware } from './auth.middleware';
import { BridgeConfigService } from '../services/bridge-config.service';
import { JwksService } from '../services/jwks.service';
import { FeatureFlagService } from '../services/feature-flag.service';
import { BridgeService } from '../bridge/bridge.service';

const mockClaims = {
  sub: 'user-1',
  email: 'test@example.com',
  email_verified: true,
  preferred_username: 'test',
  name: 'Test User',
  tid: 'tenant-1',
  role: 'USER',
};

function makeReqRes(path: string, method: string, headers: Record<string, string> = {}) {
  const req: any = { path, method, headers };
  const res: any = {
    _headers: {} as Record<string, string>,
    _status: 0,
    set(name: string, value: string) {
      this._headers[name] = value;
      return this;
    },
    status(code: number) {
      this._status = code;
      return this;
    },
    json() {
      return this;
    },
  };
  return { req, res, next: jest.fn() };
}

const RULES = [
  { path: '/reports', privilege: 'AUTHENTICATED' as const, featureFlag: 'reports' },
  { path: '/admin/*', privilege: 'AUTHENTICATED' as const, featureFlag: 'admin' },
];

const SPELLINGS = [
  '/reports',
  '/REPORTS',
  '/Reports',
  '/reports/',
  '/REPORTS/',
  '/admin/users',
  '/ADMIN/users',
  '/Admin/Users/',
  '/admin/users/',
];
const METHODS = ['GET', 'HEAD', 'POST'];

function build(defaultAccess: 'public' | 'protected', rules: any[] = RULES) {
  const configService = new BridgeConfigService({ appId: 'test-app-id', guard: { defaultAccess, rules } } as any);
  const jwksService = { verifyToken: jest.fn(), verifyApiToken: jest.fn() } as any as jest.Mocked<JwksService>;
  const featureFlagService = { evaluateRequirement: jest.fn() } as any as jest.Mocked<FeatureFlagService>;
  const bridgeService = { fromJwt: jest.fn().mockReturnValue({ snapshot: jest.fn() }) } as any as BridgeService;
  const auth = createAuthMiddleware(configService, jwksService, featureFlagService, bridgeService);
  return { auth, jwksService, featureFlagService };
}

describe.each(['public', 'protected'] as const)('route rule spellings (TBP-1300), defaultAccess %s', (defaultAccess) => {
  for (const method of METHODS) {
    for (const path of SPELLINGS) {
      it(`${method} ${path} without a credential → 401`, async () => {
        const { auth } = build(defaultAccess);
        const { req, res, next } = makeReqRes(path, method);
        await auth(req, res, next);
        expect(next).not.toHaveBeenCalled();
        expect(res._status).toBe(401);
      });

      it(`${method} ${path} signed in without the flag → 403`, async () => {
        const { auth, jwksService, featureFlagService } = build(defaultAccess);
        jwksService.verifyToken.mockResolvedValue(mockClaims as any);
        featureFlagService.evaluateRequirement.mockResolvedValue(false);
        const { req, res, next } = makeReqRes(path, method, { authorization: 'Bearer token' });
        await auth(req, res, next);
        expect(next).not.toHaveBeenCalled();
        expect(res._status).toBe(403);
        expect(featureFlagService.evaluateRequirement).toHaveBeenCalledWith(
          path.toLowerCase().startsWith('/admin') ? 'admin' : 'reports',
          'token',
        );
      });
    }
  }
});

describe('route rule spellings (TBP-1300), an ANONYMOUS rule', () => {
  // The stricter decision wins: another spelling never makes a route LESS
  // protected than defaultAccess. /HEALTH stays behind defaultAccess, as before.
  it('opens its exact path; other spellings keep defaultAccess protected', async () => {
    const { auth } = build('protected', [{ path: '/health', privilege: 'ANONYMOUS' }]);
    const open = makeReqRes('/health', 'GET');
    await auth(open.req, open.res, open.next);
    expect(open.next).toHaveBeenCalled();
    for (const path of ['/HEALTH', '/health/', '/other']) {
      const { req, res, next } = makeReqRes(path, 'GET');
      await auth(req, res, next);
      expect(next).not.toHaveBeenCalled();
      expect(res._status).toBe(401);
    }
  });
});
