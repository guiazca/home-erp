/**
 * Query parameter contract of GET /inbox and GET /recurring/:id/dismissed-charges, over HTTP.
 *
 * The application is assembled with the same global ValidationPipe, cookie parser, prefix and
 * error filter as src/main.ts, so a 400 produced by the pipe on a query parameter shows up here.
 * Real PostgreSQL, synthetic data only.
 */
import 'reflect-metadata';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { type INestApplication, ValidationPipe } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import { connect } from './helpers';
import { PrismaService } from '../../src/prisma/prisma.service';
import { PrismaModule } from '../../src/prisma/prisma.module';
import { AuthModule } from '../../src/auth/auth.module';
import { AuthService } from '../../src/auth/auth.service';
import { SESSION_COOKIE, SessionGuard } from '../../src/auth/session.guard';
import { InstanceModule } from '../../src/instance/instance.module';
import { InstanceService } from '../../src/instance/instance.service';
import { ContractsModule } from '../../src/contracts/contracts.module';
import { InboxModule } from '../../src/inbox/inbox.module';
import { RecurringModule } from '../../src/recurring/recurring.module';
import { ChargeTopUp } from '../../src/recurring/charge-top-up';
import { RecurringService } from '../../src/recurring/recurring.service';
import { ProblemDetailsFilter } from '../../src/http/problem-details.filter';
import { newId } from '../../src/shared/id';

const { prisma } = connect();
vi.stubEnv('SESSION_SECRET', 'dummy-session-secret-for-integration-tests-0000');

const PASSWORD = 'dummy-palavra-passe-de-teste';
const EMAIL = `query-${newId().slice(-12)}@exemplo.local`;

let app: INestApplication;
let baseUrl: string;
let token: string;
let ruleId: string;

beforeAll(async () => {
  await prisma.$connect();

  // ChargeTopUp only runs a boot-time top-up job, which is not part of the query contract.
  // It is replaced by an empty provider so that the test does not write charges on startup.
  const moduleRef = await Test.createTestingModule({
    imports: [PrismaModule, InstanceModule, AuthModule, ContractsModule, RecurringModule, InboxModule],
    providers: [{ provide: APP_GUARD, useClass: SessionGuard }],
  })
    .overrideProvider(PrismaService)
    .useValue(prisma)
    .overrideProvider(ChargeTopUp)
    .useValue({})
    .compile();

  app = moduleRef.createNestApplication({ logger: false });

  // Replicates part of src/main.ts: the cookie parser, the global prefix, the global
  // ValidationPipe (whitelist, forbidNonWhitelisted, transform, transformOptions: enableImplicitConversion false)
  // and the ProblemDetailsFilter, always in non-production mode.
  // Not replicated: rejectNulBytes (main.ts), MaintenanceMiddleware and CorrelationMiddleware
  // (app.module.ts), and also the JSON/urlencoded body limits, sameOriginGuard, CORS and trust proxy.
  // This does not change the cases tested: none sends a NUL byte, and none depends on maintenance mode.
  app.use(cookieParser());
  app.setGlobalPrefix('api/v1');
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: false },
    }),
  );
  app.useGlobalFilters(new ProblemDetailsFilter(false));

  await app.listen(0);
  const { port } = app.getHttpServer().address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${port}/api/v1`;

  // Same instance setup as access-control.itest.ts: open registration only for the first user.
  const instance = app.get(InstanceService);
  await instance.settings();
  await prisma.instanceSettings.update({ where: { id: 1 }, data: { registrationOpen: true } });
  const auth = app.get(AuthService);
  const admin = await auth.register({ email: EMAIL, password: PASSWORD, displayName: 'Pessoa Teste' }, '10.0.0.2');
  await prisma.instanceSettings.update({ where: { id: 1 }, data: { adminUserId: admin.userId, registrationOpen: false } });

  // A real session cookie, so the request goes through SessionGuard as in production.
  token = (await auth.login(EMAIL, PASSWORD, { ipAddress: '10.0.0.2' })).token;

  // The dismissed-charges route answers 404 for a rule that is not in the household, so use a real one.
  const rule = await app.get(RecurringService).create(
    admin.householdId,
    {
      name: 'Assinatura de teste',
      currency: 'EUR',
      frequency: 'MONTHLY',
      dayOfMonth: 5,
      startDate: new Date('2026-01-05T00:00:00.000Z'),
    },
    admin.userId,
  );
  ruleId = rule.id;
});

afterAll(async () => {
  await prisma.instanceSettings.update({ where: { id: 1 }, data: { registrationOpen: true, adminUserId: null } });
  await app?.close();
  await prisma.$disconnect();
});

/** GET with the session cookie. Returns the status and body, so that a failure says what was refused. */
async function get(path: string) {
  const res = await fetch(`${baseUrl}${path}`, { headers: { cookie: `${SESSION_COOKIE}=${token}` } });
  return { path, status: res.status, body: await res.text() };
}

describe('GET /inbox query contract over HTTP', () => {
  it.each([
    ['unknown status value', '/inbox?status=FOO'],
    ['status repeated', '/inbox?status=OPEN&status=RESOLVED'],
    ['malformed cursor', '/inbox?cursor=x'],
    ['non-numeric limit', '/inbox?limit=abc'],
  ])('%s answers 200', async (_label, path) => {
    expect(await get(path)).toMatchObject({ status: 200 });
  });
});

describe('GET /recurring/:id/dismissed-charges query contract over HTTP', () => {
  it.each([
    ['malformed cursor', 'cursor=x'],
    ['non-numeric limit', 'limit=abc'],
    ['limit above the maximum', 'limit=500'],
    ['extra parameter', 'extra=1'],
  ])('%s answers 200', async (_label, query) => {
    expect(await get(`/recurring/${ruleId}/dismissed-charges?${query}`)).toMatchObject({ status: 200 });
  });
});
