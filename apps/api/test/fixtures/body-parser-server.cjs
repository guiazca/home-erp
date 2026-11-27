// Child process for compressed-body.spec.ts: the Express platform and the body
// parsers exactly as main.ts configures them, and nothing else. It runs apart
// from the test runner because the defect under test terminates the process.
require('reflect-metadata');
const { Module } = require('@nestjs/common');
const { NestFactory } = require('@nestjs/core');

class EmptyModule {}
Module({})(EmptyModule);

void (async () => {
  const app = await NestFactory.create(EmptyModule, { logger: false });
  app.useBodyParser('json', { limit: '1mb' });
  app.useBodyParser('urlencoded', { limit: '1mb', extended: true });
  // Registered after the parsers: lets the test see what they produced.
  app.use('/echo', (req, res) => {
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(req.body ?? null));
  });
  await app.listen(0, '127.0.0.1');
  process.send({ port: app.getHttpServer().address().port });
})();
