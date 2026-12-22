// Smoke test de desenvolvimento: liga-se ao servidor MCP como um cliente real
// (Streamable HTTP), lista as ferramentas e chama cada uma. Imprime só contagens,
// nunca os dados devolvidos. Uso:
//   HOME_ERP_MCP_TOKEN=<token de leitura> node scripts/smoke.mjs [http://127.0.0.1:3333/mcp]
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const token = process.env.HOME_ERP_MCP_TOKEN;
if (!token) {
  console.error('Defina HOME_ERP_MCP_TOKEN com um token de leitura emitido pela CLI.');
  process.exit(2);
}
const url = new URL(process.argv[2] ?? 'http://127.0.0.1:3333/mcp');
const client = new Client({ name: 'home-erp-smoke', version: '0.0.0' });
await client.connect(new StreamableHTTPClientTransport(url, { requestInit: { headers: { authorization: `Bearer ${token}` } } }));

const { tools } = await client.listTools();
console.log(`ferramentas: ${tools.length}`);
const calls = [
  ['list_accounts', {}],
  ['list_categories', {}],
  ['list_movements', { limit: 5 }],
  ['list_income_expenses', { kind: 'EXPENSE', limit: 5 }],
  ['list_cards', {}],
  ['get_budget_status', {}],
  ['list_contracts', {}],
];
let failures = 0;
for (const [name, args] of calls) {
  const result = await client.callTool({ name, arguments: args });
  if (result.isError) {
    failures += 1;
    console.log(`${name}: ERRO (${result.content[0].text})`);
    continue;
  }
  const data = JSON.parse(result.content[0].text);
  const size = Array.isArray(data)
    ? data.length
    : Array.isArray(data.items)
      ? data.items.length
      : Array.isArray(data.accounts)
        ? data.accounts.length
        : Object.keys(data).length;
  console.log(`${name}: ok (${size})`);
}
await client.close();
process.exit(failures === 0 ? 0 : 1);
