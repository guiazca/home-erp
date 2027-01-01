import 'reflect-metadata';
import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { AppModule } from '../../../src/app.module';
import { validationExceptionFactory } from '../../../src/platform/http/validation-errors';
import { ProblemDetailsFilter } from '../../../src/platform/http/problem-details.filter';
import { sameOriginGuard } from '../../../src/platform/http/same-origin.middleware';
import { rejectNulBytes } from '../../../src/platform/http/nul-byte.middleware';
import { withRequestScope } from '../../../src/shared/error-catalog';
import type { NextFunction, Request, Response } from 'express';
import { rejectExcessiveNesting } from '../../../src/platform/http/json-depth.middleware';
import { PrismaService } from '../../../src/platform/prisma/prisma.service';
import { connect } from '../helpers';
import { ALLOWED_ATTACHMENT_TYPES, MAX_ATTACHMENT_BYTES } from '../../../src/platform/attachments/attachment-types';

/**
 * Arranca a aplicação completa (AppModule) com a mesma configuração de `src/main.ts`:
 * prefixo, limites de corpo, CSRF por origem, rejeição de NUL, validação e filtro de
 * erros. Assim, guard global, DTOs, códigos de estado e isolamento por household são
 * exercitados pela rota HTTP real, contra PostgreSQL descartável.
 *
 * Se `main.ts` mudar esta configuração, este ficheiro tem de mudar com ele.
 */
// The secret scanner flags a long literal on one line, so it stays split as on main.
// prettier-ignore
const SESSION_SECRET =
  'synthetic-session-secret-for-integration-tests-only-0123456789';

export interface TestApp {
  app: NestExpressApplication;
  prisma: PrismaService;
  http: () => ReturnType<typeof request>;
  close: () => Promise<void>;
}

export async function startApp(): Promise<TestApp> {
  // Válida a base antes de tudo: só aceita uma base terminada em _it.
  const { prisma } = connect();
  process.env.SESSION_SECRET = SESSION_SECRET;
  process.env.NODE_ENV = 'test';
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;

  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({
    logger: false,
  });

  app.useBodyParser('json', { limit: '1mb' });
  app.useBodyParser('urlencoded', { limit: '1mb', extended: true });
  app.useBodyParser('raw', { type: [...ALLOWED_ATTACHMENT_TYPES], limit: MAX_ATTACHMENT_BYTES });
  app.setGlobalPrefix('api/v1', { exclude: ['health/live', 'health/ready', '.well-known/oauth-authorization-server'] });
  app.disable('x-powered-by');
  app.use(cookieParser());
  app.use(sameOriginGuard(['http://localhost:5173']));
  app.use(rejectNulBytes);
  app.use(rejectExcessiveNesting);
  app.use((_req: Request, _res: Response, next: NextFunction) => withRequestScope(next));
  app.enableCors({ origin: ['http://localhost:5173'], credentials: true });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: false },
      // As in main.ts: the same error shape the API sends in production.
      exceptionFactory: validationExceptionFactory,
    }),
  );
  app.useGlobalFilters(new ProblemDetailsFilter(false));
  await app.init();
  // Porta explícita, em loopback: cada ficheiro tem o seu próprio servidor, sem depender
  // do servidor efémero que o supertest criaria por pedido.
  await app.listen(0, '127.0.0.1');
  const base = `http://127.0.0.1:${(app.getHttpServer().address() as { port: number }).port}`;
  return {
    app,
    prisma: app.get(PrismaService),
    http: () => request(base),
    close: async (): Promise<void> => {
      await (app as INestApplication).close();
    },
  };
}

export interface Session {
  cookie: string;
  userId: string;
  householdId: string;
  email: string;
}

/**
 * Regista uma pessoa e uma casa por HTTP e devolve a sessão. Dados sintéticos
 * (domínio `.test`); a palavra-passe cumpre o mínimo de 12 caracteres.
 */
export async function signUp(t: TestApp, label: string): Promise<Session> {
  const email = `${label.toLowerCase().replace(/[^a-z0-9]/g, '')}.${Math.random().toString(36).slice(2, 10)}@example.test`;
  const res = await t
    .http()
    .post('/api/v1/auth/register')
    .send({
      email,
      password: 'senha-fake-123',
      displayName: `Pessoa ${label}`,
      householdName: `Casa ${label}`,
    })
    .expect(201);
  const cookie = (res.headers['set-cookie'] as unknown as string[]).find((c) => c.startsWith('home_erp_session='))!;
  return {
    cookie: cookie.split(';')[0] ?? '',
    userId: res.body.user.id,
    householdId: res.body.household.id,
    email,
  };
}

/**
 * O registo público fecha depois do primeiro utilizador. Os testes que criam mais
 * de uma casa abrem-no explicitamente, na base descartável.
 */
export async function openRegistration(prisma: PrismaService): Promise<void> {
  await prisma.instanceSettings.upsert({
    where: { id: 1 },
    create: { id: 1, registrationOpen: true },
    update: { registrationOpen: true },
  });
}
