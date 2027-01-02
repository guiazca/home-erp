/**
 * The global session guard (QA-001 TST-003). It runs here with the real
 * Reflector, against the metadata of the real controllers, so that what is
 * checked is what each route actually declares.
 */
import 'reflect-metadata';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { ForbiddenException, RequestMethod, UnauthorizedException, type ExecutionContext, type Type } from '@nestjs/common';
import { APP_GUARD, Reflector } from '@nestjs/core';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { SetMetadata } from '@nestjs/common';
import { API_FAMILY_TASKS_ALLOWED_KEY, API_PRICE_WRITE_ALLOWED_KEY } from './session.guard';
import {
  API_READONLY_ALLOWED_KEY,
  API_SUBMIT_INBOX_ALLOWED_KEY,
  IS_PUBLIC_KEY,
  SESSION_COOKIE,
  SessionGuard,
  type RequestWithAuth,
} from './session.guard';
import type { AuthService, AuthenticatedContext } from './auth.service';

vi.stubEnv('SESSION_SECRET', 'x'.repeat(40));
vi.stubEnv('DATABASE_URL', 'postgresql://u:p@h:5432/d');

const TOKEN = 'dummy-session-token-for-guard-tests-0000';
const WRITE_METHODS = ['POST', 'PUT', 'PATCH', 'DELETE'];
const READ_METHODS = ['GET', 'HEAD', 'OPTIONS'];

interface Route {
  name: string;
  method: string;
  controller: Type;
  handler: () => void;
}

const SOURCE_ROOT = join(__dirname, '..', '..');
const modules: Array<Record<string, unknown>> = [];
beforeAll(async () => {
  const files = readdirSync(SOURCE_ROOT, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.controller.ts'));
  for (const file of files) modules.push((await import(join(SOURCE_ROOT, file))) as Record<string, unknown>);
}, 60_000);

/** Every route declared by every controller of the API. */
function allRoutes(): Route[] {
  const routes: Route[] = [];
  for (const exports of modules) {
    for (const exported of Object.values(exports)) {
      if (typeof exported !== 'function' || Reflect.getMetadata(PATH_METADATA, exported) === undefined) continue;
      const controller = exported as Type;
      for (const key of Object.getOwnPropertyNames(controller.prototype)) {
        const handler = Object.getOwnPropertyDescriptor(controller.prototype, key)?.value as unknown;
        if (typeof handler !== 'function') continue;
        const method = Reflect.getMetadata(METHOD_METADATA, handler) as RequestMethod | undefined;
        if (method === undefined) continue;
        routes.push({ name: `${controller.name}.${key}`, method: RequestMethod[method], controller, handler: handler as () => void });
      }
    }
  }
  return routes;
}

const isPublic = (route: Route): boolean =>
  new Reflector().getAllAndOverride<boolean>(IS_PUBLIC_KEY, [route.handler, route.controller]) === true;

/** A route with no metadata at all: what a newly written route looks like. */
class NewController {}
const handler = (): void => {};
const newRoute = (method: string): Route => ({ name: 'NewController.handler', method, controller: NewController, handler });

function run(
  route: Route,
  options: {
    role?: string | null;
    cookie?: unknown;
    authorization?: unknown;
    apiReadOnly?: boolean;
    apiSubmitInbox?: boolean;
    apiPriceWrite?: boolean;
    apiFamilyTasks?: boolean;
  } = {},
) {
  const { role = 'VIEWER', cookie = TOKEN, authorization, apiReadOnly, apiSubmitInbox, apiPriceWrite, apiFamilyTasks } = options;
  const auth: AuthenticatedContext | null =
    role === null
      ? null
      : {
          userId: 'u1',
          householdId: 'h1',
          role,
          sessionId: 's1',
          ...(apiReadOnly ? { apiReadOnly: true } : {}),
          ...(apiReadOnly && apiSubmitInbox ? { apiSubmitInbox: true } : {}),
          ...(apiReadOnly && apiPriceWrite ? { apiPriceWrite: true } : {}),
          ...(apiReadOnly && apiFamilyTasks ? { apiFamilyTasks: true } : {}),
        };
  const validateSession = vi.fn(() => Promise.resolve(auth));
  const request = {
    method: route.method,
    cookies: cookie === undefined ? undefined : { [SESSION_COOKIE]: cookie },
    headers: authorization === undefined ? {} : { authorization },
  } as unknown as RequestWithAuth;
  const context = {
    getHandler: () => route.handler,
    getClass: () => route.controller,
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
  const guard = new SessionGuard({ validateSession } as unknown as AuthService, new Reflector());
  return { result: guard.canActivate(context), request, validateSession };
}

describe('SessionGuard: sessions', () => {
  it('refuses a request without a session cookie, without asking the session store', async () => {
    for (const cookie of [null, 42, ['x']]) {
      const { result, validateSession } = run(newRoute('GET'), { cookie });
      await expect(result).rejects.toBeInstanceOf(UnauthorizedException);
      expect(validateSession).not.toHaveBeenCalled();
    }
  });

  it('refuses a session the server no longer accepts', async () => {
    const { result, request, validateSession } = run(newRoute('GET'), { role: null });
    await expect(result).rejects.toBeInstanceOf(UnauthorizedException);
    expect(validateSession).toHaveBeenCalledWith(TOKEN);
    expect(request.auth).toBeUndefined();
  });

  it('attaches the context of a valid session to the request', async () => {
    const { result, request } = run(newRoute('GET'), { role: 'OWNER' });
    await expect(result).resolves.toBe(true);
    expect(request.auth).toEqual({ userId: 'u1', householdId: 'h1', role: 'OWNER', sessionId: 's1' });
  });
});

describe('SessionGuard: read-only access (ADR-0020)', () => {
  it('lets a read-only user read', async () => {
    for (const method of READ_METHODS) await expect(run(newRoute(method)).result).resolves.toBe(true);
  });

  it('refuses every writing method on a route that says nothing, also for an unknown role', async () => {
    for (const role of ['VIEWER', 'SOMETHING_NEW', '']) {
      for (const method of WRITE_METHODS) {
        await expect(run(newRoute(method), { role }).result, `${role} ${method}`).rejects.toBeInstanceOf(ForbiddenException);
      }
    }
  });

  it('lets the writing roles write', async () => {
    for (const role of ['OWNER', 'MEMBER']) {
      for (const method of WRITE_METHODS) await expect(run(newRoute(method), { role }).result).resolves.toBe(true);
    }
  });

  it('on the real routes, a read-only user may only write about their own session and credentials', async () => {
    const writing = allRoutes().filter((r) => WRITE_METHODS.includes(r.method) && !isPublic(r));
    // Guards against a vacuous pass: every writing method must be represented.
    expect([...new Set(writing.map((r) => r.method))].sort()).toEqual([...WRITE_METHODS].sort());
    const allowed: string[] = [];
    for (const route of writing) {
      try {
        await run(route).result;
        allowed.push(route.name);
      } catch (error) {
        expect(error, route.name).toBeInstanceOf(ForbiddenException);
      }
    }
    // A new entry here is a security decision: it must be reviewed, not just added.
    // ProfileController.setAvatar and clearAvatar: a read-only user manages only their own
    // picture, as they already manage their own preferences (ProfileController.update).
    // AuthController.revokeSession (D-10): a read-only user ends only their own browser
    // session, as they already end their own with logout; no household data is involved.
    // AlertsController.markRead: a read-only user marks as read only their own alerts, which
    // are the same ones they see (alerts spec, fase 1). It never changes the alert itself.
    expect(allowed.sort()).toEqual([
      'AccessController.change',
      'AlertsController.markRead',
      'AuthController.logout',
      'AuthController.revokeSession',
      'ProfileController.clearAvatar',
      'ProfileController.setAvatar',
      'ProfileController.update',
    ]);
  });

  it('on the real routes, a read-only user may call every non-public read', async () => {
    const reads = allRoutes().filter((r) => READ_METHODS.includes(r.method) && !isPublic(r));
    expect(reads.length).toBeGreaterThan(0);
    for (const route of reads) await expect(run(route).result, route.name).resolves.toBe(true);
  });
});

describe('SessionGuard: what is open without a session', () => {
  it('is exactly this list of routes', () => {
    const open = allRoutes()
      .filter(isPublic)
      .map((r) => `${r.method} ${r.name}`)
      .sort();
    expect(open).toEqual([
      'GET HealthController.live',
      'GET HealthController.ready',
      'GET InstanceController.publicState',
      'GET MaintenanceController.status',
      'GET OAuthController.authorize',
      'GET OAuthMetadataController.metadata',
      'GET SystemController.version',
      'POST AccessController.reset',
      'POST AuthController.login',
      'POST AuthController.register',
      'POST InvitesController.preview',
      'POST OAuthController.register',
      'POST OAuthController.revoke',
      'POST OAuthController.token',
    ]);
  });

  it('every other route refuses an anonymous request', async () => {
    const closed = allRoutes().filter((r) => !isPublic(r));
    for (const route of closed) {
      await expect(run(route, { cookie: null }).result, route.name).rejects.toBeInstanceOf(UnauthorizedException);
    }
  });

  it('is registered for every route of the application', async () => {
    const { AppModule } = await import('../../app.module');
    const providers = Reflect.getMetadata('providers', AppModule) as unknown[];
    expect(providers).toContainEqual({ provide: APP_GUARD, useClass: SessionGuard });
  });
});

/** A route the read-only credential may call (marked as the MCP routes are). */
const ALLOWED_HANDLER = (): void => {};
SetMetadata(API_READONLY_ALLOWED_KEY, true)(ALLOWED_HANDLER);
class AllowedController {}
const allowedRoute = (method: string): Route => ({
  name: 'AllowedController.handler',
  method,
  controller: AllowedController,
  handler: ALLOWED_HANDLER,
});

describe('SessionGuard: API read-only credential (ADR-0034)', () => {
  const BEARER = `Bearer ${TOKEN}`;

  it('accepts the bearer token and lets a read-only credential read an allowed route', async () => {
    for (const method of READ_METHODS) {
      const { result, validateSession, request } = run(allowedRoute(method), {
        cookie: undefined,
        authorization: BEARER,
        role: 'OWNER',
        apiReadOnly: true,
      });
      await expect(result).resolves.toBe(true);
      expect(validateSession).toHaveBeenCalledWith(TOKEN);
      expect(request.auth).toMatchObject({ apiReadOnly: true });
    }
  });

  it('refuses every writing method with a read-only credential, even for an OWNER', async () => {
    for (const method of WRITE_METHODS) {
      await expect(
        run(allowedRoute(method), { cookie: undefined, authorization: BEARER, role: 'OWNER', apiReadOnly: true }).result,
        method,
      ).rejects.toBeInstanceOf(ForbiddenException);
    }
  });

  it('refuses a read-only credential presented as a cookie (fail-closed)', async () => {
    const { result } = run(newRoute('GET'), { apiReadOnly: true });
    await expect(result).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('ignores the cookie when a bearer API token is sent', async () => {
    const { result, validateSession } = run(allowedRoute('GET'), {
      cookie: 'cookie-token-that-is-not-used-0000000',
      authorization: BEARER,
      apiReadOnly: true,
    });
    await expect(result).resolves.toBe(true);
    expect(validateSession).toHaveBeenCalledWith(TOKEN);
  });

  it('refuses a browser session presented as a Bearer token (ADR-0034, D-07): Bearer is for API tokens only', async () => {
    for (const role of ['OWNER', 'VIEWER']) {
      const { result, validateSession } = run(newRoute('GET'), { cookie: undefined, authorization: BEARER, role });
      await expect(result, role).rejects.toBeInstanceOf(UnauthorizedException);
      expect(validateSession).toHaveBeenCalledWith(TOKEN);
    }
    await expect(run(newRoute('POST'), { cookie: undefined, authorization: BEARER, role: 'OWNER' }).result).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('refuses a malformed Bearer header, even with a valid cookie, without asking the session store', async () => {
    for (const authorization of ['Bearer', 'Bearer ', 'Bearer a b']) {
      const { result, validateSession } = run(newRoute('GET'), { authorization });
      await expect(result, authorization).rejects.toBeInstanceOf(UnauthorizedException);
      expect(validateSession).not.toHaveBeenCalled();
    }
  });

  it('keeps browser sessions unchanged: a cookie session with the OWNER role may write', async () => {
    await expect(run(newRoute('POST'), { role: 'OWNER' }).result).resolves.toBe(true);
  });

  it('a non-Bearer Authorization header (e.g. Basic, set by a proxy) does not stop a browser session', async () => {
    const { result, validateSession } = run(newRoute('POST'), { role: 'OWNER', authorization: 'Basic dXNlcjpwYXNz' });
    await expect(result).resolves.toBe(true);
    expect(validateSession).toHaveBeenCalledWith(TOKEN);
  });

  it('a read-only credential is never accepted from a non-Bearer header either', async () => {
    const { result } = run(newRoute('GET'), { cookie: undefined, authorization: 'Basic dXNlcjpwYXNz', apiReadOnly: true });
    await expect(result).rejects.toBeInstanceOf(UnauthorizedException);
  });
});

describe('SessionGuard: the read-only credential is limited to the routes the MCP uses (ADR-0034)', () => {
  const BEARER = `Bearer ${TOKEN}`;
  const readOnly = (route: Route) => run(route, { cookie: undefined, authorization: BEARER, role: 'OWNER', apiReadOnly: true }).result;

  it('is refused on every route that does not say it is allowed, even a plain read', async () => {
    await expect(readOnly(newRoute('GET'))).rejects.toBeInstanceOf(ForbiddenException);
    const notAllowed = allRoutes().find((r) => r.name === 'BudgetsController.list')!;
    await expect(readOnly(notAllowed)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('is exactly the routes reviewed for the MCP: a new entry here is a security decision', () => {
    const allowed = allRoutes()
      .filter((r) => new Reflector().getAllAndOverride<boolean>(API_READONLY_ALLOWED_KEY, [r.handler, r.controller]) === true)
      .map((r) => r.name)
      .sort();
    expect(allowed).toEqual([
      'AccountsController.list',
      'AccountsController.totals',
      'BudgetsController.status',
      'CalendarController.events',
      'CardsController.list',
      'CardsController.statements',
      'CategoriesController.flat',
      'ContractsController.list',
      'InvestmentsController.listAssets',
      'InvestmentsController.listPortfolios',
      'PriceTrackingController.list',
      'PriceTrackingController.listAlerts',
      'PriceTrackingController.observations',
      'RecurringController.list',
      'TransactionsController.list',
    ]);
  });

  it('covers every route the MCP reads: no announced tool answers 403 (financial audit, FIN-008)', () => {
    const tools = readFileSync(join(SOURCE_ROOT, '..', '..', 'mcp-server', 'src', 'tools.ts'), 'utf8');
    // A read is `erp.get('/path')`, or the path builder of `single(() => '/path', …)`.
    const read = [...tools.matchAll(/(?:erp\.get\(|\(\w*\) => )['`](\/[^'`]+)['`]/g)].map((m) => m[1]!.replace(/\$\{[^}]+\}/g, ':x'));
    const path = (route: Route) =>
      `/${Reflect.getMetadata(PATH_METADATA, route.controller) as string}/${Reflect.getMetadata(PATH_METADATA, route.handler) as string}`
        .replace(/:\w+/g, ':x')
        .replace(/\/+/g, '/')
        .replace(/(.)\/$/, '$1');
    const allowed = allRoutes()
      .filter((r) => new Reflector().getAllAndOverride<boolean>(API_READONLY_ALLOWED_KEY, [r.handler, r.controller]) === true)
      .map(path);

    expect(read.length).toBeGreaterThanOrEqual(12);
    expect(read.filter((p) => !allowed.includes(p))).toEqual([]);
  });

  it('none of the allowed routes writes: every one of them is a GET', () => {
    const allowed = allRoutes().filter(
      (r) => new Reflector().getAllAndOverride<boolean>(API_READONLY_ALLOWED_KEY, [r.handler, r.controller]) === true,
    );
    expect(allowed.every((r) => r.method === 'GET')).toBe(true);
  });

  it('does not change what a browser session may do', async () => {
    const { result } = run(newRoute('GET'), { role: 'VIEWER' });
    await expect(result).resolves.toBe(true);
  });
});

/** The one write a read-only credential may make: the inbox submission (ADR-0037). */
const SUBMIT_HANDLER = (): void => {};
SetMetadata(API_SUBMIT_INBOX_ALLOWED_KEY, true)(SUBMIT_HANDLER);
class SubmitController {}
const submitRoute = (method: string): Route => ({
  name: 'SubmitController.handler',
  method,
  controller: SubmitController,
  handler: SUBMIT_HANDLER,
});

describe('SessionGuard: read-only credential with inbox submission (ADR-0037)', () => {
  const BEARER = `Bearer ${TOKEN}`;
  const credential = (route: Route, role = 'OWNER', apiSubmitInbox = true) =>
    run(route, { cookie: undefined, authorization: BEARER, role, apiReadOnly: true, apiSubmitInbox });

  it('lets a submit credential POST to the submission route, for a role that may write', async () => {
    const { result, request } = credential(submitRoute('POST'), 'MEMBER');
    await expect(result).resolves.toBe(true);
    expect(request.auth).toMatchObject({ apiReadOnly: true, apiSubmitInbox: true });
  });

  it('refuses a submit credential on any other write route, even one that is open to read-only users', async () => {
    await expect(credential(newRoute('POST')).result).rejects.toBeInstanceOf(ForbiddenException);
    await expect(credential(allowedRoute('GET')).result).resolves.toBe(true);
    const otherWrite = { ...allowedRoute('POST') };
    await expect(credential(otherWrite).result).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('refuses a submit credential on the submission route when the credential was not issued with inbox', async () => {
    await expect(credential(submitRoute('POST'), 'OWNER', false).result).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('refuses a submit credential whose role cannot write (fail-closed, the credential does not widen the role)', async () => {
    await expect(credential(submitRoute('POST'), 'VIEWER').result).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('refuses a plain read-only credential on the submission route', async () => {
    const plain = run(submitRoute('POST'), { cookie: undefined, authorization: BEARER, role: 'OWNER', apiReadOnly: true });
    await expect(plain.result).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('never accepts a submit credential as a cookie', async () => {
    const asCookie = run(submitRoute('POST'), { cookie: TOKEN, role: 'OWNER', apiReadOnly: true, apiSubmitInbox: true });
    await expect(asCookie.result).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('leaves browser sessions unchanged: a VIEWER cookie is still refused on the submission route', async () => {
    await expect(run(submitRoute('POST'), { role: 'VIEWER' }).result).rejects.toBeInstanceOf(ForbiddenException);
    await expect(run(submitRoute('POST'), { role: 'MEMBER' }).result).resolves.toBe(true);
  });

  it('is exactly one route: the inbox submission, a POST and nothing else', () => {
    const submit = allRoutes().filter(
      (r) => new Reflector().getAllAndOverride<boolean>(API_SUBMIT_INBOX_ALLOWED_KEY, [r.handler, r.controller]) === true,
    );
    expect(submit.map((r) => `${r.method} ${r.name}`)).toEqual(['POST DocumentInboxController.submitQr']);
  });
});

/** A route marked as the AI price write (ADR-0056). Built by hand: the marker is the only thing that differs. */
class PriceController {}
const PRICE_HANDLER = (): void => {};
Reflect.defineMetadata(API_PRICE_WRITE_ALLOWED_KEY, true, PRICE_HANDLER);
const priceRoute = (method: string): Route => ({
  name: 'PriceController.handler',
  method,
  controller: PriceController,
  handler: PRICE_HANDLER,
});

describe('SessionGuard: read-only credential for AI price writes (ADR-0056)', () => {
  const BEARER = `Bearer ${TOKEN}`;
  const priceCred = (route: Route, role = 'MEMBER', apiPriceWrite = true) =>
    run(route, { cookie: undefined, authorization: BEARER, role, apiReadOnly: true, apiPriceWrite });

  it('lets a price credential POST to the price route, for a role that may write', async () => {
    const { result, request } = priceCred(priceRoute('POST'));
    await expect(result).resolves.toBe(true);
    expect(request.auth).toMatchObject({ apiReadOnly: true, apiPriceWrite: true });
  });

  it('refuses a price credential on the inbox submission route and on any other write route', async () => {
    await expect(priceCred(submitRoute('POST')).result).rejects.toBeInstanceOf(ForbiddenException);
    await expect(priceCred(newRoute('POST')).result).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('refuses an inbox credential on the price route', async () => {
    const inbox = run(priceRoute('POST'), {
      cookie: undefined,
      authorization: BEARER,
      role: 'OWNER',
      apiReadOnly: true,
      apiSubmitInbox: true,
    });
    await expect(inbox.result).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('refuses a price credential whose role cannot write (fail-closed)', async () => {
    await expect(priceCred(priceRoute('POST'), 'VIEWER').result).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('refuses a price credential that was not issued with price write', async () => {
    await expect(priceCred(priceRoute('POST'), 'OWNER', false).result).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('never accepts a price credential as a cookie', async () => {
    const asCookie = run(priceRoute('POST'), { cookie: TOKEN, role: 'OWNER', apiReadOnly: true, apiPriceWrite: true });
    await expect(asCookie.result).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('is exactly one route: the observation POST', () => {
    const marked = allRoutes().filter(
      (r) => new Reflector().getAllAndOverride<boolean>(API_PRICE_WRITE_ALLOWED_KEY, [r.handler, r.controller]) === true,
    );
    expect(marked).toHaveLength(1);
    expect(marked[0]!.method).toBe('POST');
  });
});

describe('SessionGuard: credential for the family tasks only (ADR-0065)', () => {
  const marked = (key: string) => (r: Route) => new Reflector().getAllAndOverride<boolean>(key, [r.handler, r.controller]) === true;
  const taskRoutes = () => allRoutes().filter(marked(API_FAMILY_TASKS_ALLOWED_KEY));
  const withBearer = (route: Route, role: string, extra: object) =>
    run(route, { cookie: undefined, authorization: `Bearer ${TOKEN}`, role, apiReadOnly: true, ...extra }).result;
  const tasksCred = (route: Route, role = 'MEMBER') => withBearer(route, role, { apiFamilyTasks: true });

  it('is exactly three routes: list, create and change the state', () => {
    expect(taskRoutes().map((r) => `${r.method} ${r.name}`)).toEqual([
      'GET FamilyTasksController.list',
      'POST FamilyTasksController.create',
      'POST FamilyTasksController.setStatus',
    ]);
  });

  it('opens those routes and refuses every other protected route, reads included', async () => {
    const allowed = taskRoutes();
    for (const route of allRoutes().filter((r) => !isPublic(r))) {
      const isTask = allowed.some((r) => r.name === route.name);
      if (isTask) await expect(tasksCred(route), route.name).resolves.toBe(true);
      else await expect(tasksCred(route, 'OWNER'), route.name).rejects.toBeInstanceOf(ForbiddenException);
    }
  });

  it('does not let a role without writing create or change a task', async () => {
    for (const route of taskRoutes()) {
      if (route.method === 'GET') await expect(tasksCred(route, 'VIEWER')).resolves.toBe(true);
      else await expect(tasksCred(route, 'VIEWER')).rejects.toBeInstanceOf(ForbiddenException);
    }
  });

  it('the other AI credentials do not open the tasks', async () => {
    for (const route of taskRoutes()) {
      await expect(withBearer(route, 'OWNER', { apiSubmitInbox: true, apiPriceWrite: true })).rejects.toBeInstanceOf(ForbiddenException);
    }
  });
});
