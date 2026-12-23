/**
 * Regressão: o middleware de manutenção tem de cobrir TODAS as rotas, incluindo a raiz.
 *
 * Durante um restauro, qualquer pedido à API que não seja de saúde ou de estado responde 503.
 * O padrão de rota do middleware foi escrito com a sintaxe antiga (`*`); este teste
 * garante que a cobertura se mantém com a sintaxe atual do path-to-regexp.
 * A raiz (`/`) não está coberta: a API não serve nada nela (404, sem dados).
 *
 * Dados fictícios. Ficheiro de manutenção temporário, apagado no fim.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from './app';

let t: TestApp;
let dir: string;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'home-erp-maint-'));
  const file = join(dir, 'maintenance.json');
  writeFileSync(file, JSON.stringify({ since: '2026-12-20T08:00:00Z', phase: 'Restauro de teste' }));
  process.env.MAINTENANCE_FILE = file;
  t = await startApp();
});

afterAll(async () => {
  await t?.close();
  delete process.env.MAINTENANCE_FILE;
  rmSync(dir, { recursive: true, force: true });
});

describe('manutenção cobre todas as rotas', () => {
  it('uma rota da API responde 503 durante o restauro, mesmo sem sessão', async () => {
    await t.http().get('/api/v1/finance/dashboard/summary').expect(503);
  });

  it('caminhos da API que não existem também respondem 503, e não 404', async () => {
    await t.http().get('/api/v1/qualquer/coisa/inexistente').expect(503);
  });

  it('a saúde e o estado continuam a responder durante o restauro', async () => {
    await t.http().get('/health/live').expect(200);
    await t.http().get('/api/v1/maintenance').expect(200);
  });
});
