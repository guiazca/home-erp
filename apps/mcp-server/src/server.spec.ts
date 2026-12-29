/**
 * The MCP endpoint end to end: the official client talks Streamable HTTP to this
 * server, which talks to a fake API that records what it was asked. Synthetic data.
 */
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { createErpClient } from './erp-client';
import { createMcpHandler, type AuditLine } from './server';

const TOKEN_A = 'synthetic-api-token-household-a-0000000';
const TOKEN_B = 'synthetic-api-token-household-b-0000000';
const UUID = '0190a000-0000-7000-8000-0000000000aa';

interface Call {
  method: string;
  path: string;
  query: string;
  authorization: string | null;
  cookie: string | null;
  body: string | null;
}

const FIXTURES: Record<string, unknown> = {
  '/api/v1/finance/accounts': [
    { id: UUID, name: 'Conta Sintética', type: 'CHECKING', currency: 'EUR', institutionName: null, balance: '10.00', iban: 'PT0000' },
  ],
  '/api/v1/finance/accounts/totals': { EUR: '10.00' },
  '/api/v1/finance/categories/flat': [{ id: UUID, name: 'Alimentação', type: 'EXPENSE', parentName: null, sortOrder: 1 }],
  '/api/v1/finance/transactions': {
    items: [
      { id: UUID, kind: 'EXPENSE', description: 'Teste', date: '2026-12-01', amount: '5.00', currency: 'EUR', responsiblePersonId: 'p' },
    ],
    nextCursor: null,
  },
  '/api/v1/finance/cards': [{ id: UUID, name: 'Cartão Sintético', currency: 'EUR', lastFour: '4242', holderPersonId: 'p' }],
  [`/api/v1/finance/cards/${UUID}/statements`]: [
    { id: UUID, dueDate: '2027-01-05', outstanding: '5.00', status: 'OPEN', transactions: [] },
  ],
  '/api/v1/finance/budgets/status': { month: '2026-12-01', budgets: [] },
  '/api/v1/finance/documents/inbox/qr': { id: UUID, status: 'PENDING', duplicate: false, warnings: [], raw: 'nunca-devolvido' },
  '/api/v1/price-tracking/items': {
    items: [
      {
        id: UUID,
        name: 'Produto sintético',
        sourceUrl: 'https://loja.example.eu/p',
        imageUrl: 'https://loja.example.eu/i.png',
        lastPrice: '24.9',
        currency: 'EUR',
        availability: 'IN_STOCK',
        targetPrice: null,
        targetCurrency: null,
        lastCheckedAt: '2026-12-28T10:00:00.000Z',
        lastFailureReason: 'deferred',
        status: 'ACTIVE',
        householdId: 'nunca-devolvido',
      },
    ],
  },
  '/api/v1/price-tracking/alerts': {
    alerts: [
      { id: 'a1', itemId: UUID, reason: 'PRICE_DROP', price: '19.9', currency: 'EUR', createdAt: '2026-12-28T10:00:00.000Z', readAt: null },
      {
        id: 'a2',
        itemId: UUID,
        reason: 'TARGET_REACHED',
        price: '18',
        currency: 'EUR',
        createdAt: '2026-12-27T10:00:00.000Z',
        readAt: null,
      },
    ],
  },
  [`/api/v1/price-tracking/items/${UUID}/observations`]: {
    observations: [
      { id: 'o1', price: '42', currency: 'EUR', availability: 'IN_STOCK', checkedAt: '2026-12-20T10:00:00.000Z', origin: 'fetch' },
      { id: 'o2', price: '39.9', currency: 'EUR', availability: 'IN_STOCK', checkedAt: '2026-12-24T10:00:00.000Z', origin: 'ai' },
    ],
    observation: {
      id: UUID,
      price: '19.90',
      currency: 'EUR',
      availability: 'IN_STOCK',
      checkedAt: '2026-12-25T10:00:00.000Z',
      origin: 'ai',
      householdId: 'nunca-devolvido',
    },
  },
  '/api/v1/finance/contracts': [
    {
      id: UUID,
      name: 'Contrato Sintético',
      isActive: true,
      holderPersonId: 'p',
      provider: { id: UUID, name: 'Fornecedor', serviceType: 'TELECOM' },
    },
  ],
};

let calls: Call[] = [];
let auditLines: AuditLine[] = [];
let server: Server;
let baseUrl: string;
let failUpstreamWith: number | null = null;

const hrefOf = (input: string | URL | Request): string =>
  typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

const fakeUpstream = ((input: string | URL | Request, init?: RequestInit) => {
  const url = new URL(hrefOf(input));
  const headers = new Headers(init?.headers);
  calls.push({
    method: init?.method ?? 'GET',
    path: url.pathname,
    query: url.search,
    authorization: headers.get('authorization'),
    cookie: headers.get('cookie'),
    body: typeof init?.body === 'string' ? init.body : null,
  });
  if (failUpstreamWith !== null) return Promise.resolve(new Response('{"message":"detalhe interno"}', { status: failUpstreamWith }));
  const body = FIXTURES[url.pathname];
  if (body === undefined) return Promise.resolve(new Response('{}', { status: 404 }));
  return Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } }));
}) as typeof fetch;

beforeAll(async () => {
  const handler = createMcpHandler({
    erp: createErpClient('http://127.0.0.1:9/api/v1', fakeUpstream),
    allowedOrigins: [],
    audit: (line) => auditLines.push(line),
  });
  server = createServer((req, res) => void handler(req, res));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

beforeEach(() => {
  calls = [];
  auditLines = [];
  failUpstreamWith = null;
});

async function connect(token: string): Promise<Client> {
  const client = new Client({ name: 'synthetic-test-client', version: '0.0.0' });
  const transport = new StreamableHTTPClientTransport(new URL(baseUrl), {
    requestInit: { headers: { authorization: `Bearer ${token}` } },
  });
  await client.connect(transport);
  return client;
}

function textOf(result: unknown): string {
  const content = (result as { content: Array<{ type: string; text: string }> }).content;
  return content[0]!.text;
}

describe('MCP endpoint: credentials and transport', () => {
  it('refuses a request without a bearer token, before any call to the API', async () => {
    for (const authorization of [undefined, 'Basic abc', 'Bearer']) {
      const res = await fetch(baseUrl, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          ...(authorization ? { authorization } : {}),
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
      });
      expect(res.status).toBe(401);
      expect(res.headers.get('www-authenticate')).toContain('Bearer');
    }
    expect(calls).toHaveLength(0);
  });

  it('refuses a browser origin that is not on the allow-list (DNS rebinding and cross-site pages)', async () => {
    const res = await fetch(baseUrl, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        authorization: `Bearer ${TOKEN_A}`,
        origin: 'https://evil.example',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    });
    expect(res.status).toBe(403);
  });

  it('has no GET or DELETE session stream: the server is stateless', async () => {
    for (const method of ['GET', 'DELETE']) {
      const res = await fetch(baseUrl, { method, headers: { authorization: `Bearer ${TOKEN_A}` } });
      expect(res.status, method).toBe(405);
    }
  });

  it('answers a body over the size limit with 413', async () => {
    const oversized = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', pad: 'x'.repeat(300 * 1024) });
    const res = await fetch(baseUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${TOKEN_A}` },
      body: oversized,
    });
    expect(res.status).toBe(413);
  });

  it('answers a body that is not JSON with 400', async () => {
    const res = await fetch(baseUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${TOKEN_A}` },
      body: '{ isto não é json',
    });
    expect(res.status).toBe(400);
  });

  it('refuses a path other than /mcp', async () => {
    const res = await fetch(baseUrl.replace('/mcp', '/other'), { method: 'POST', headers: { authorization: `Bearer ${TOKEN_A}` } });
    expect(res.status).toBe(404);
  });
});

describe('MCP tools: read surface and the one inbox submission (ADR-0037)', () => {
  it('exposes the read tools, plus the single submission to the review pile, and marks each one honestly', async () => {
    const client = await connect(TOKEN_A);
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(
      [
        'get_budget_status',
        'get_card_statements',
        'get_price_history',
        'list_price_alerts',
        'list_price_items',
        'list_accounts',
        'list_calendar',
        'list_cards',
        'list_categories',
        'list_contracts',
        'list_income_expenses',
        'list_investments',
        'list_movements',
        'list_recurring_rules',
        'record_price',
        'submit_fiscal_qr',
      ].sort(),
    );
    for (const tool of tools.filter((t) => t.name !== 'submit_fiscal_qr' && t.name !== 'record_price')) {
      expect(tool.annotations?.readOnlyHint, tool.name).toBe(true);
      expect(tool.name, tool.name).not.toMatch(/create|update|delete|post|put|pay|confirm|import/i);
    }
    const submit = tools.find((t) => t.name === 'submit_fiscal_qr')!;
    expect(submit.annotations?.readOnlyHint).toBe(false);
    expect(submit.annotations?.destructiveHint).toBe(false);
    await client.close();
  });

  it('submits a QR as one POST with the caller token, and answers with the receipt only, never the text', async () => {
    const client = await connect(TOKEN_A);
    const RAW = 'A:123456789*B:999999990*C:PT*D:FT*E:N*F:20261201*G:FT SINT/1*H:ATSINT-1*N:23.00*O:123.00*Q:abcd*R:1234';
    const result = await client.callTool({ name: 'submit_fiscal_qr', arguments: { raw: RAW } });
    expect(result.isError).toBeFalsy();
    expect(JSON.parse(textOf(result))).toEqual({ id: UUID, status: 'PENDING', duplicate: false, warnings: [] });
    expect(textOf(result)).not.toContain('nunca-devolvido');

    const call = calls.find((c) => c.path === '/api/v1/finance/documents/inbox/qr')!;
    expect(call.method).toBe('POST');
    expect(call.authorization).toBe(`Bearer ${TOKEN_A}`);
    expect(call.cookie).toBeNull();
    expect(JSON.parse(call.body!)).toEqual({ raw: RAW });
    await client.close();
  });

  it('lists the tracked products with the reading state, and nothing about the household', async () => {
    const client = await connect(TOKEN_A);
    const result = await client.callTool({ name: 'list_price_items', arguments: {} });
    const [first] = JSON.parse(textOf(result)) as Array<Record<string, unknown>>;
    expect(first).toMatchObject({ id: UUID, lastPrice: '24.9', lastFailureReason: 'deferred', status: 'ACTIVE' });
    expect(textOf(result)).not.toContain('nunca-devolvido');
    expect(first).not.toHaveProperty('imageUrl');
    await client.close();
  });

  it('gives the newest observations of a product, oldest first, up to the limit', async () => {
    const client = await connect(TOKEN_A);
    const result = await client.callTool({ name: 'get_price_history', arguments: { itemId: UUID, limit: 1 } });
    expect(JSON.parse(textOf(result))).toEqual([
      { price: '39.9', currency: 'EUR', availability: 'IN_STOCK', checkedAt: '2026-12-24T10:00:00.000Z', origin: 'ai' },
    ]);
    expect(calls.at(-1)).toMatchObject({ method: 'GET', path: `/api/v1/price-tracking/items/${UUID}/observations` });
    await client.close();
  });

  it('gives the newest alerts, up to the limit', async () => {
    const client = await connect(TOKEN_A);
    const result = await client.callTool({ name: 'list_price_alerts', arguments: { limit: 1 } });
    expect(JSON.parse(textOf(result))).toEqual([expect.objectContaining({ itemId: UUID, reason: 'PRICE_DROP', price: '19.9' })]);
    await client.close();
  });

  it('records a price as one POST to the item history, and answers with the observation only', async () => {
    const client = await connect(TOKEN_A);
    const result = await client.callTool({ name: 'record_price', arguments: { itemId: UUID, price: '19.90', currency: 'EUR' } });
    expect(result.isError).toBeFalsy();
    const body = JSON.parse(textOf(result));
    expect(body).not.toHaveProperty('householdId');
    expect(body).not.toHaveProperty('itemId');

    const call = calls.find((c) => c.path === `/api/v1/price-tracking/items/${UUID}/observations`)!;
    expect(call.method).toBe('POST');
    expect(call.authorization).toBe(`Bearer ${TOKEN_A}`);
    expect(JSON.parse(call.body!)).toMatchObject({ price: '19.90', currency: 'EUR' });
    await client.close();
  });

  it('sends the same repeat key when the same price is recorded again, so a retry is stored once', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-25T10:20:00Z') });
    const client = await connect(TOKEN_A);
    const before = calls.length;
    const record = (price: string) => client.callTool({ name: 'record_price', arguments: { itemId: UUID, price, currency: 'EUR' } });
    await record('19.90');
    await record('19.90');
    await record('18.00');
    vi.setSystemTime(new Date('2026-12-25T11:20:00Z'));
    await record('19.90');
    const keys = calls.slice(before).map((c) => (JSON.parse(c.body!) as { idempotencyKey: string }).idempotencyKey);

    expect(keys[0]).toMatch(/^[A-Za-z0-9_-]{8,80}$/);
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).not.toBe(keys[0]);
    expect(keys[3]).not.toBe(keys[0]);
    vi.useRealTimers();
    await client.close();
  });

  it('refuses an ambiguous price or a bad item id before calling the API', async () => {
    const client = await connect(TOKEN_A);
    const badPrice = await client.callTool({ name: 'record_price', arguments: { itemId: UUID, price: '19,90', currency: 'EUR' } });
    const badId = await client.callTool({ name: 'record_price', arguments: { itemId: 'nao-e-uuid', price: '19.90', currency: 'EUR' } });
    expect(badPrice.isError).toBe(true);
    expect(badId.isError).toBe(true);
    expect(calls.filter((c) => c.path.includes('/price-tracking/'))).toHaveLength(0);
    await client.close();
  });

  it('refuses an empty or oversized QR text before calling the API', async () => {
    const client = await connect(TOKEN_A);
    for (const raw of ['', '   ', 'x'.repeat(2001)]) {
      const result = await client.callTool({ name: 'submit_fiscal_qr', arguments: { raw } });
      expect(result.isError, raw.length.toString()).toBe(true);
    }
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(0);
    await client.close();
  });

  it('reports a rejected QR without repeating the API text or the QR', async () => {
    failUpstreamWith = 400;
    const client = await connect(TOKEN_A);
    const result = await client.callTool({ name: 'submit_fiscal_qr', arguments: { raw: 'A:1*B:2' } });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('Nada foi guardado');
    expect(textOf(result)).not.toContain('A:1*B:2');
    expect(textOf(result)).not.toContain('detalhe interno');
    await client.close();
  });

  it("answers with the API data, minimised, and forwards only this caller's bearer token", async () => {
    const client = await connect(TOKEN_A);
    const result = await client.callTool({ name: 'list_accounts', arguments: {} });
    const data = JSON.parse(textOf(result));
    expect(data.accounts).toEqual([
      { id: UUID, name: 'Conta Sintética', type: 'CHECKING', currency: 'EUR', institutionName: null, balance: '10.00' },
    ]);
    expect(data.totalsByCurrency).toEqual({ EUR: '10.00' });
    expect(textOf(result)).not.toContain('PT0000');

    const accountCalls = calls.filter((c) => c.path.startsWith('/api/v1/finance/accounts'));
    expect(accountCalls.length).toBeGreaterThan(0);
    for (const call of accountCalls) {
      expect(call.authorization).toBe(`Bearer ${TOKEN_A}`);
      expect(call.cookie).toBeNull();
    }
    await client.close();
  });

  it('passes filters to the API and keeps only the minimised movement fields', async () => {
    const client = await connect(TOKEN_A);
    const result = await client.callTool({
      name: 'list_movements',
      arguments: { from: '2026-12-01', to: '2026-12-31', limit: 20, search: 'Teste' },
    });
    const data = JSON.parse(textOf(result));
    expect(data.items[0]).not.toHaveProperty('responsiblePersonId');
    const call = calls.find((c) => c.path === '/api/v1/finance/transactions')!;
    expect(new URLSearchParams(call.query).get('limit')).toBe('20');
    expect(new URLSearchParams(call.query).get('search')).toBe('Teste');
    await client.close();
  });

  it('income and expenses accept only INCOME or EXPENSE', async () => {
    const client = await connect(TOKEN_A);
    const bad = await client.callTool({ name: 'list_income_expenses', arguments: { kind: 'TRANSFER' } });
    expect(bad.isError).toBe(true);
    const good = await client.callTool({ name: 'list_income_expenses', arguments: { kind: 'INCOME' } });
    expect(good.isError).toBeFalsy();
    expect(new URLSearchParams(calls.at(-1)!.query).get('kind')).toBe('INCOME');
    await client.close();
  });

  it('refuses out-of-range input before calling the API', async () => {
    const client = await connect(TOKEN_A);
    for (const call of [
      { name: 'list_movements', arguments: { limit: 1000 } },
      { name: 'list_movements', arguments: { from: '01/12/2026' } },
      { name: 'get_card_statements', arguments: { cardId: 'not-a-uuid' } },
      { name: 'get_budget_status', arguments: { month: '2026-13' } },
    ]) {
      const result = await client.callTool(call);
      expect(result.isError, JSON.stringify(call)).toBe(true);
    }
    expect(calls).toHaveLength(0);
    await client.close();
  });

  it('keeps each caller on its own token: concurrent clients never see each other', async () => {
    const [a, b] = await Promise.all([connect(TOKEN_A), connect(TOKEN_B)]);
    await Promise.all([a.callTool({ name: 'list_cards', arguments: {} }), b.callTool({ name: 'list_cards', arguments: {} })]);
    const auth = calls.map((c) => c.authorization);
    expect(auth).toContain(`Bearer ${TOKEN_A}`);
    expect(auth).toContain(`Bearer ${TOKEN_B}`);
    expect(auth.every((h) => h === `Bearer ${TOKEN_A}` || h === `Bearer ${TOKEN_B}`)).toBe(true);
    await a.close();
    await b.close();
  });

  it('turns an API refusal into a tool error that does not repeat the token or the upstream body', async () => {
    failUpstreamWith = 401;
    const client = await connect(TOKEN_A);
    const result = await client.callTool({ name: 'list_accounts', arguments: {} });
    expect(result.isError).toBe(true);
    const text = textOf(result);
    expect(text).toContain('recusou a credencial');
    expect(text).not.toContain(TOKEN_A);
    expect(text).not.toContain('detalhe interno');
    await client.close();
  });

  it('turns an unavailable API into a tool error with no upstream body', async () => {
    failUpstreamWith = 500;
    const client = await connect(TOKEN_A);
    const result = await client.callTool({ name: 'list_categories', arguments: {} });
    expect(result.isError).toBe(true);
    expect(textOf(result)).not.toContain('detalhe interno');
    await client.close();
  });
});

describe('MCP audit trail', () => {
  it('records each tool call with its outcome, and never the token or the argument values', async () => {
    const client = await connect(TOKEN_A);
    await client.callTool({ name: 'list_movements', arguments: { search: 'valor-sensivel-xyz' } });
    failUpstreamWith = 500;
    await client.callTool({ name: 'list_cards', arguments: {} });
    await client.close();

    const tools = auditLines.filter((l) => l.event === 'mcp.tool');
    expect(tools.map((l) => [l.tool, l.outcome])).toEqual([
      ['list_movements', 'ok'],
      ['list_cards', 'error'],
    ]);
    const serialised = JSON.stringify(auditLines);
    expect(serialised).not.toContain(TOKEN_A);
    expect(serialised).not.toContain('valor-sensivel-xyz');
    expect(tools[0]!.argumentNames).toEqual(['search']);
  });
});

describe('MCP handler: a failure inside a request never stops the process', () => {
  it('answers 500 with no detail, and keeps serving the next request', async () => {
    const handler = createMcpHandler({
      erp: createErpClient('http://127.0.0.1:9/api/v1', fakeUpstream),
      allowedOrigins: [],
      audit: () => {
        throw new Error('falha simulada no registo de auditoria');
      },
    });
    const isolated = createServer((req, res) => void handler(req, res));
    await new Promise<void>((resolve) => isolated.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${(isolated.address() as AddressInfo).port}`;
    try {
      // A refused Origin reaches audit(), which throws here.
      const failed = await fetch(`${base}/mcp`, {
        method: 'POST',
        headers: { origin: 'https://evil.example', authorization: `Bearer ${TOKEN_A}`, 'content-type': 'application/json' },
        body: '{}',
      });
      expect(failed.status).toBe(500);
      const text = await failed.text();
      expect(text).not.toContain('falha simulada');
      expect(text).not.toContain('at ');

      const next = await fetch(`${base}/inexistente`);
      expect(next.status).toBe(404);
    } finally {
      await new Promise<void>((resolve) => isolated.close(() => resolve()));
    }
  });
});
