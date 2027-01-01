import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { ValidationPipe, Logger } from '@nestjs/common';
import { validationExceptionFactory } from './platform/http/validation-errors';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';
import cookieParser from 'cookie-parser';
import { AppModule } from './app.module';
import { ProblemDetailsFilter } from './platform/http/problem-details.filter';
import { sameOriginGuard } from './platform/http/same-origin.middleware';
import { rejectNulBytes } from './platform/http/nul-byte.middleware';
import { rejectExcessiveNesting } from './platform/http/json-depth.middleware';
import { loadConfig } from './platform/config/env';
import { setActiveLocale, withRequestScope } from './shared/error-catalog';
import { loadBuildInfo } from './platform/system/build-info';
import { ALLOWED_ATTACHMENT_TYPES, MAX_ATTACHMENT_BYTES } from './platform/attachments/attachment-types';

async function bootstrap(): Promise<void> {
  const config = loadConfig();
  // Textos de arranque no idioma de APP_LOCALE; InstanceService lê depois o da instalação (ADR-0048).
  setActiveLocale(config.appLocale);
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    logger: config.isProduction ? ['log', 'warn', 'error'] : ['debug', 'log', 'warn', 'error'],
  });

  // Limite de payload. Uploads terão limite próprio no módulo de ficheiros.
  app.useBodyParser('json', { limit: '1mb' });
  app.useBodyParser('urlencoded', { limit: '1mb', extended: true });
  // Anexos (issue #284): só os tipos aceites, com o tamanho máximo do módulo de anexos.
  app.useBodyParser('raw', { type: [...ALLOWED_ATTACHMENT_TYPES], limit: MAX_ATTACHMENT_BYTES });

  // Confia apenas no proxy local. Sem isto, `req.ip` seria falsificável por
  // cabeçalho quando houver reverse proxy à frente.
  app.set('trust proxy', config.trustProxy.includes(',') ? config.trustProxy.split(',').map((v) => v.trim()) : config.trustProxy);

  app.setGlobalPrefix('api/v1', { exclude: ['health/live', 'health/ready', '.well-known/oauth-authorization-server'] });

  // Não anunciar a framework.
  app.disable('x-powered-by');

  app.use(cookieParser());
  app.use(sameOriginGuard(config.corsOrigins));
  app.use(rejectNulBytes);
  app.use(rejectExcessiveNesting);
  // Each request gets its own language scope (ADR-0064): the guard sets the person's language in it.
  app.use((_req: Request, _res: Response, next: NextFunction) => withRequestScope(next));

  // CORS restrito às origens declaradas. Credenciais necessárias para o cookie
  // de sessão.
  app.enableCors({
    origin: config.corsOrigins,
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      // Campos desconhecidos são erro, não são ignorados em silêncio.
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: false },
      exceptionFactory: validationExceptionFactory,
    }),
  );

  app.useGlobalFilters(new ProblemDetailsFilter(config.isProduction));

  if (!config.isProduction) {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('Home ERP API')
      .setDescription('API privada do Home ERP. Ver docs/architecture/03-api-strategy.md')
      .setVersion(loadBuildInfo().version)
      .build();
    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('api/docs', app, document);
  }

  await app.listen(config.port, config.host);

  const logger = new Logger('Bootstrap');
  logger.log(`API em http://${config.host}:${config.port}/api/v1`);
  logger.log(`Health em http://127.0.0.1:${config.port}/health/ready`);
  if (!config.isProduction) {
    logger.log(`OpenAPI em http://${config.host}:${config.port}/api/docs`);
  }
}

void bootstrap();
