/**
 * HTTP surface of the OAuth authorization server for remote MCP clients (ADR-0051).
 * Errors follow RFC 6749 (`{ error, error_description }`), so they are written here,
 * not through the problem-details filter that the rest of the API uses.
 */
import { Body, Controller, Get, HttpCode, Post, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { Auth, Public } from '../auth/session.guard';
import type { AuthenticatedContext } from '../auth/auth.service';
import { OAuthError, OAuthService, type AuthorizationParams } from './oauth.service';

const AUTH_PARAMS = [
  'client_id',
  'redirect_uri',
  'response_type',
  'code_challenge',
  'code_challenge_method',
  'state',
  'resource',
  'scope',
] as const;

function pickAuthParams(source: Record<string, unknown>): AuthorizationParams {
  const picked: AuthorizationParams = {};
  for (const key of AUTH_PARAMS) {
    const value = source[key];
    if (typeof value === 'string') picked[key] = value;
  }
  return picked;
}

function sendOAuthError(res: Response, error: unknown): void {
  if (error instanceof OAuthError) {
    res.status(error.status).json({ error: error.code, error_description: error.description });
    return;
  }
  res.status(500).json({ error: 'server_error', error_description: 'Internal error.' });
}

/** Tokens and codes must never be cached by a proxy or a browser. */
function noStore(res: Response): void {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Pragma', 'no-cache');
}

@Controller('.well-known')
export class OAuthMetadataController {
  constructor(private readonly oauth: OAuthService) {}

  /** RFC 8414. Public and unauthenticated by definition. */
  @Public()
  @Get('oauth-authorization-server')
  metadata(@Res() res: Response): void {
    if (!this.oauth.enabled) {
      res.status(404).json({ error: 'not_found' });
      return;
    }
    res.json(this.oauth.metadata());
  }
}

@Controller('oauth')
export class OAuthController {
  constructor(private readonly oauth: OAuthService) {}

  /** Dynamic client registration. Public clients only (ADR-0051). */
  @Public()
  @Post('register')
  async register(@Req() req: Request, @Res() res: Response): Promise<void> {
    if (!this.oauth.enabled) return sendNotFound(res);
    const rate = this.oauth.checkRate('register', req.ip ?? 'unknown');
    if (!rate.allowed) return sendRateLimited(res, rate.retryAfterSeconds);
    try {
      const client = await this.oauth.register((req.body ?? {}) as { client_name?: unknown; redirect_uris?: unknown });
      res.status(201).json(client);
    } catch (error) {
      sendOAuthError(res, error);
    }
  }

  /**
   * Starts the flow. Validates the request, then sends the browser to the consent
   * screen in the web app. Errors that the client can receive go back to it.
   */
  @Public()
  @Get('authorize')
  async authorize(@Query() query: Record<string, unknown>, @Res() res: Response): Promise<void> {
    if (!this.oauth.enabled) return sendNotFound(res);
    const params = pickAuthParams(query);
    try {
      await this.oauth.validateAuthorization(params);
    } catch (error) {
      if (error instanceof OAuthError && error.viaRedirect) {
        const target = new URL(error.viaRedirect.redirectUri);
        target.searchParams.set('error', error.code);
        target.searchParams.set('error_description', error.description);
        if (error.viaRedirect.state) target.searchParams.set('state', error.viaRedirect.state);
        target.searchParams.set('iss', this.oauth.issuer);
        res.redirect(target.toString());
        return;
      }
      return sendOAuthError(res, error);
    }
    const consent = new URL('/oauth/consent', this.oauth.webUrl);
    for (const [key, value] of Object.entries(params)) consent.searchParams.set(key, String(value));
    res.redirect(consent.toString());
  }

  /** What the consent screen shows. Needs the owner's browser session (not a bearer credential). */
  @Get('authorization-request')
  async describe(@Query() query: Record<string, unknown>, @Auth() auth: AuthenticatedContext, @Res() res: Response): Promise<void> {
    if (!this.oauth.enabled) return sendNotFound(res);
    try {
      res.json(await this.oauth.describe(pickAuthParams(query), auth));
    } catch (error) {
      sendOAuthError(res, error);
    }
  }

  /** The owner's decision. A JSON body only, so a cross-site form cannot submit it. */
  @Post('authorization-request/decision')
  @HttpCode(200)
  async decide(@Body() body: Record<string, unknown>, @Auth() auth: AuthenticatedContext, @Res() res: Response): Promise<void> {
    if (!this.oauth.enabled) return sendNotFound(res);
    const decision = body?.decision;
    if (decision !== 'approve' && decision !== 'deny') {
      return sendOAuthError(res, new OAuthError('invalid_request', 400, 'decision must be approve or deny.'));
    }
    try {
      const redirectTo = await this.oauth.decide(auth, pickAuthParams(body ?? {}), decision);
      res.json({ redirectTo });
    } catch (error) {
      sendOAuthError(res, error);
    }
  }

  /** Token endpoint: form-encoded, as RFC 6749 requires. */
  @Public()
  @Post('token')
  @HttpCode(200)
  async token(@Body() body: Record<string, unknown>, @Req() req: Request, @Res() res: Response): Promise<void> {
    if (!this.oauth.enabled) return sendNotFound(res);
    const rate = this.oauth.checkRate('token', req.ip ?? 'unknown');
    if (!rate.allowed) return sendRateLimited(res, rate.retryAfterSeconds);
    noStore(res);
    try {
      res.json(await this.oauth.token(body ?? {}));
    } catch (error) {
      sendOAuthError(res, error);
    }
  }

  /** RFC 7009. Always 200, whether or not the token existed. */
  @Public()
  @Post('revoke')
  @HttpCode(200)
  async revoke(@Body() body: Record<string, unknown>, @Req() req: Request, @Res() res: Response): Promise<void> {
    if (!this.oauth.enabled) return sendNotFound(res);
    const rate = this.oauth.checkRate('revoke', req.ip ?? 'unknown');
    if (!rate.allowed) return sendRateLimited(res, rate.retryAfterSeconds);
    noStore(res);
    try {
      await this.oauth.revoke(body?.token);
    } catch {
      // Deliberately silent: the client learns nothing about the token.
    }
    res.status(200).end();
  }
}

function sendRateLimited(res: Response, retryAfterSeconds: number | undefined): void {
  res.setHeader('Retry-After', String(retryAfterSeconds ?? 60));
  res.status(429).json({ error: 'rate_limited', error_description: 'Too many requests. Try again later.' });
}

function sendNotFound(res: Response): void {
  res.status(404).json({ error: 'not_found' });
}
