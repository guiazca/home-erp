import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
  ForbiddenException,
  createParamDecorator,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { canWrite } from './access-roles';
import { AuthService, type AuthenticatedContext } from './auth.service';
import { setRequestLocale } from '../../shared/error-catalog';

export const SESSION_COOKIE = 'home_erp_session';
export const IS_PUBLIC_KEY = 'isPublic';

/** Marca uma rota como acessível sem sessão. Tudo o resto exige autenticação. */
export const Public = (): MethodDecorator & ClassDecorator => SetMetadata(IS_PUBLIC_KEY, true);

export const READ_ONLY_ALLOWED_KEY = 'allowedForReadOnly';

/**
 * A writing route that read-only users may still call: only what concerns their
 * own session and credentials, never household data.
 */
export const AllowedForReadOnly = (): MethodDecorator => SetMetadata(READ_ONLY_ALLOWED_KEY, true);

export const API_READONLY_ALLOWED_KEY = 'apiReadOnlyAllowed';

/**
 * A route a read-only API credential (ADR-0034) may call. Only the routes the MCP
 * server uses are marked; the set is fixed by a test, so adding one is a review.
 */
export const ApiReadOnlyAllowed = (): MethodDecorator => SetMetadata(API_READONLY_ALLOWED_KEY, true);

export const API_SUBMIT_INBOX_ALLOWED_KEY = 'apiSubmitInboxAllowed';
export const API_PRICE_WRITE_ALLOWED_KEY = 'apiPriceWriteAllowed';

/**
 * The one writing route a read-only credential may call, and only when it was
 * issued with `apiSubmitInbox` (ADR-0037): it adds a document to the review pile,
 * nothing else. The set is fixed by a test.
 */
export const ApiSubmitInboxAllowed = (): MethodDecorator => SetMetadata(API_SUBMIT_INBOX_ALLOWED_KEY, true);

/**
 * The one AI price write (ADR-0056): it appends a price to a product's history, and changes
 * nothing else. Only a credential issued with `apiPriceWrite`, by a role that may write.
 */
export const ApiPriceWriteAllowed = (): MethodDecorator => SetMetadata(API_PRICE_WRITE_ALLOWED_KEY, true);

export const API_FAMILY_TASKS_ALLOWED_KEY = 'apiFamilyTasksAllowed';

/**
 * A route of the family tasks that an AI credential may call (ADR-0065). Only a credential issued
 * with `apiFamilyTasks`, which opens these routes and no other, not even the read-only ones.
 */
export const ApiFamilyTasksAllowed = (): MethodDecorator => SetMetadata(API_FAMILY_TASKS_ALLOWED_KEY, true);

const SAFE_METHODS: ReadonlySet<string> = new Set(['GET', 'HEAD', 'OPTIONS']);

export type RequestWithAuth = Request & { auth?: AuthenticatedContext };

/**
 * Guard global. A autorização é SEMPRE decidida no servidor. Invariante I2.
 *
 * Aplicado globalmente, não rota a rota: uma rota nova fica protegida por
 * omissão, e expor uma rota exige um `@Public()` explícito e visível na revisão.
 */
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    private readonly authService: AuthService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [context.getHandler(), context.getClass()]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest<RequestWithAuth>();
    const credential = extractCredential(request);
    if (!credential) throw new UnauthorizedException({ messageCode: 'AUTH_SESSION_REQUIRED' });

    const auth = await this.authService.validateSession(credential.token);
    if (!auth) throw new UnauthorizedException({ messageCode: 'AUTH_SESSION_EXPIRED' });

    // A read-only API credential (ADR-0034) never travels as a cookie and never writes.
    // Fail-closed: a credential decides by its own rules and never falls through to the role check.
    if (auth.language) setRequestLocale(auth.language);
    if (auth.apiReadOnly) {
      if (credential.source !== 'bearer') throw new UnauthorizedException({ messageCode: 'AUTH_SESSION_EXPIRED' });
      if (auth.apiFamilyTasks) {
        // Decided first and alone: this credential never reaches the rules of the others.
        const allowed = this.reflector.getAllAndOverride<boolean>(API_FAMILY_TASKS_ALLOWED_KEY, [context.getHandler(), context.getClass()]);
        if (!allowed) throw new ForbiddenException({ messageCode: 'AUTH_CREDENTIAL_ROUTE_DENIED' });
        if (!SAFE_METHODS.has(request.method) && !canWrite(auth.role)) {
          throw new ForbiddenException({ messageCode: 'AUTH_CREDENTIAL_READ_ONLY' });
        }
      } else if (SAFE_METHODS.has(request.method)) {
        const allowed = this.reflector.getAllAndOverride<boolean>(API_READONLY_ALLOWED_KEY, [context.getHandler(), context.getClass()]);
        if (!allowed) throw new ForbiddenException({ messageCode: 'AUTH_CREDENTIAL_ROUTE_DENIED' });
      } else {
        // Only the inbox submission or the AI price write, each for a credential issued with it by a role that may write.
        const submitAllowed = this.reflector.getAllAndOverride<boolean>(API_SUBMIT_INBOX_ALLOWED_KEY, [
          context.getHandler(),
          context.getClass(),
        ]);
        const priceAllowed = this.reflector.getAllAndOverride<boolean>(API_PRICE_WRITE_ALLOWED_KEY, [
          context.getHandler(),
          context.getClass(),
        ]);
        const submitOk = auth.apiSubmitInbox === true && submitAllowed === true;
        const priceOk = auth.apiPriceWrite === true && priceAllowed === true;
        if (!(submitOk || priceOk) || !canWrite(auth.role)) {
          throw new ForbiddenException({ messageCode: 'AUTH_CREDENTIAL_READ_ONLY' });
        }
      }
      request.auth = auth;
      return true;
    }

    // D-07 (owner decision, 25/12): Bearer is only for API tokens. A browser session never travels
    // as a Bearer token; it is refused here, fail-closed, instead of being accepted on that path.
    if (credential.source === 'bearer') throw new UnauthorizedException({ messageCode: 'AUTH_SESSION_REQUIRED' });

    request.auth = auth;

    // Read-only access is enforced here, for every route: anything that is not a
    // read is refused unless the route says otherwise. A new route is closed.
    if (!canWrite(auth.role) && !SAFE_METHODS.has(request.method)) {
      const allowed = this.reflector.getAllAndOverride<boolean>(READ_ONLY_ALLOWED_KEY, [context.getHandler(), context.getClass()]);
      if (!allowed) throw new ForbiddenException({ messageCode: 'AUTH_ACCESS_READ_ONLY' });
    }
    return true;
  }
}

type Credential = { token: string; source: 'bearer' | 'cookie' };

/**
 * `Authorization: Bearer` (clientes de API, ADR-0034) ou o cookie da sessão do
 * browser. Um cabeçalho `Bearer` mal formado recusa o pedido: nunca cai para o
 * cookie. Outro esquema (p.ex. `Basic`, posto por um proxy) é ignorado, como antes
 * desta função existir, e a sessão do browser continua a valer.
 */
function extractCredential(request: Request): Credential | undefined {
  const header: unknown = request.headers?.authorization;
  if (typeof header === 'string' && /^bearer(\s|$)/i.test(header)) {
    const match = /^bearer (\S+)$/i.exec(header);
    return match?.[1] ? { token: match[1], source: 'bearer' } : undefined;
  }
  const cookies: Record<string, unknown> | undefined = (request as Request & { cookies?: Record<string, unknown> }).cookies;
  const token = cookies?.[SESSION_COOKIE];
  return typeof token === 'string' ? { token, source: 'cookie' } : undefined;
}

/** Contexto autenticado do pedido. */
export const Auth = createParamDecorator((_data: unknown, ctx: ExecutionContext): AuthenticatedContext => {
  const request = ctx.switchToHttp().getRequest<RequestWithAuth>();
  if (!request.auth) {
    throw new UnauthorizedException({ messageCode: 'AUTH_SESSION_REQUIRED' });
  }
  return request.auth;
});

/**
 * O household do pedido. Toda a consulta a dados privados filtra por este
 * valor — nunca por um id vindo do cliente. Invariante I1.
 */
export const HouseholdId = createParamDecorator((_data: unknown, ctx: ExecutionContext): string => {
  const request = ctx.switchToHttp().getRequest<RequestWithAuth>();
  if (!request.auth) {
    throw new UnauthorizedException({ messageCode: 'AUTH_SESSION_REQUIRED' });
  }
  return request.auth.householdId;
});
