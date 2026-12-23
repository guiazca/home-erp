/**
 * Entry point: `node dist/main.js`. Listens on loopback only and writes one JSON
 * audit line per tool call to stderr (never tokens or argument values).
 */
import { createServer } from 'node:http';
import { loadConfig } from './config';
import { createErpClient } from './erp-client';
import { createMcpHandler } from './server';

const config = loadConfig(process.env);
const handler = createMcpHandler({
  erp: createErpClient(config.apiUrl),
  allowedOrigins: config.allowedOrigins,
  oauth: config.oauth,
  audit: (line) => process.stderr.write(`${JSON.stringify(line)}\n`),
});

createServer((req, res) => void handler(req, res)).listen(config.port, config.host, () => {
  process.stderr.write(`home-erp-mcp a escutar em http://${config.host}:${config.port}/mcp\n`);
});
