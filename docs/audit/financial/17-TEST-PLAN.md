# 17 — Plano de testes

Referência: `origin/main` em `0f8d6547`. Identificadores `FIN-nnn` em
[15-ISSUES-BACKLOG.md](15-ISSUES-BACKLOG.md). Nenhum destes testes foi acrescentado ao repositório
nesta auditoria. Dados sempre sintéticos.

Tipos: **IT** = integração contra PostgreSQL (`apps/api/test/integration`); **UT** = unitário;
**CT** = componente (vitest, jsdom); **E2E** = Playwright.

## 1. Regressão das issues P1 (escrever antes de corrigir)

| Issue | Tipo | Cenário | Resultado esperado |
| --- | --- | --- | --- |
| FIN-002 | IT | Duas chamadas a `createInstallmentPurchase` com a mesma chave (1200,00 em 12×) | 1 plano, 12 movimentos, dívida 1200,00; a segunda devolve o plano da primeira |
| FIN-002 | IT | Mesma chave, valor diferente | 409 |
| FIN-002 | CT | Formulário de prestações com falha de rede e com 503 | mensagem de resultado incerto; nova tentativa reutiliza a chave |
| FIN-001 | IT | Importar «Mercado −10,00»; corrigir para 12,00; reimportar o mesmo ficheiro | veredicto `EXACT`; nada importado; uma só despesa ativa, de −12 |
| FIN-001 | IT | O mesmo, corrigindo só a descrição; e com ligação manual em vez de importação | idem |
| FIN-046 | CT | Escrever «45,00» tecla a tecla (`userEvent`) no valor de uma recorrência | o formulário mantém-se montado em todas as teclas |
| FIN-046 | CT | Um componente filho que lança no render | o `ErrorBoundary` mostra a mensagem; o resto da aplicação mantém-se |

As reproduções feitas nesta auditoria ([06](06-FINANCIAL-INTEGRITY-REVIEW.md), secção 8) servem de
base aos três primeiros testes de integração.

## 2. Regressão das issues P2

| Issue | Tipo | Cenário | Resultado esperado |
| --- | --- | --- | --- |
| FIN-003 | IT | Cartão alimentação com saldo inicial −10,00 e uma compra | `overview` responde 200 |
| FIN-004 | IT | Fatura anulada | sai do calendário, dos prazos e do comprometido; fica no histórico |
| FIN-004 | IT | Segunda fatura igual do mesmo fornecedor e período | aviso ou recusa |
| FIN-005 | IT | `INSERT` direto de um lançamento que desequilibra uma transação | a base de dados recusa |
| FIN-005 | IT | `UPDATE` direto do valor de um lançamento | a base de dados recusa |
| FIN-006 | IT | Reimportar com outro identificador bancário | exige declaração |
| FIN-007 | IT | Aprovar documento quando já existe o movimento do extrato | propõe ligação; não cria segunda despesa |
| FIN-008 | UT | Cada ferramenta MCP contra a lista de rotas permitidas à credencial | todas permitidas |
| FIN-047 | CT | Recusa do servidor com `detail` | o formulário mostra essa mensagem |
| FIN-048 | CT | Falha de rede em cada formulário | mensagem visível |
| FIN-049 | CT | Ligar pagamento a fatura; aprovar documento | as consultas dependentes voltam a ser pedidas |
| FIN-050 | CT ou E2E | Desemparelhar pelo ecrã | os dois originais voltam |

## 3. Invariantes financeiros (permanentes)

| Invariante | Tipo | Como |
| --- | --- | --- |
| Σ por transação e moeda = 0 | IT | consulta SQL independente no fim de cada suite de concorrência |
| Saldo = saldo inicial + Σ lançamentos não cancelados | IT | consulta independente contra `GET /finance/accounts` |
| Total da fatura de cartão = Σ lançamentos do ciclo | IT | já existe em 5 rondas; estender a prestações |
| Σ parcelas = valor financiado | UT e IT | moedas de 0, 2 e 3 casas; 1, 2, 3, 7 e 120 parcelas |
| Reembolsos ligados ≤ elegível | IT | já existe; manter |
| Pagamentos ligados a uma fatura ≤ débito | IT | já existe; manter |
| Nenhum lançamento apagado nem com valor alterado | IT | contagem e soma antes e depois de cada operação de cancelamento e correção |
| Um evento de auditoria por escrita, na mesma transação | IT | por rota de escrita |
| Dashboard = relatório mensal para o mesmo mês | IT | com moeda estrangeira, tarifa de transferência e reembolso |

## 4. Idempotência

Para cada rota de dinheiro (despesa, receita, transferência, pagamento de fatura, reembolso em
cartão, prestações, carregamento, compra e estorno de cartão alimentação, evento de calendário):

| Cenário | Resultado esperado |
| --- | --- |
| Mesmo pedido duas vezes em série | um registo; mesma resposta |
| Três pedidos em paralelo | um registo |
| Mesma chave, corpo diferente (incluindo só a descrição) | 409 |
| Pedido sem chave | 400 (depois de FIN-009) |
| Resposta perdida: a operação conclui, o cliente repete | um registo |
| Mesma chave em dois households | independentes |

## 5. Concorrência

| Cenário | Resultado esperado |
| --- | --- |
| Cancelar e recategorizar o mesmo movimento | um movimento cancelado nunca muda de categoria (FIN-017) |
| Cancelar e ligar reembolso | um ganha |
| Dois pagamentos da mesma fatura de cartão | soma ≤ dívida |
| Duas confirmações do mesmo lote | uma ganha; estado final `CONFIRMED` (FIN-015) |
| Criar duas categorias-raiz com o mesmo nome | um 201 e um 409 (FIN-022) |
| Emparelhar e cancelar um dos originais | um ganha |
| Arquivar conta e lançar movimento | um ganha |

Cada teste termina com a verificação do estado final, não só com a ausência de deadlock.

## 6. Importação

| Cenário | Resultado esperado |
| --- | --- |
| `1.250` com separador decimal `.` numa moeda de duas casas | linha recusada ou assinalada (FIN-013) |
| Dois meses com o mesmo identificador e o mesmo valor | ambos entram (FIN-014) |
| CSV com fórmulas, NUL, UTF-16, 5001 linhas | recusado ou neutralizado |
| OFX e PDF | metadados com o formato real (FIN-016) |
| Confirmação interrompida a meio e repetida | nenhuma linha duplicada |
| Substituir o teste tautológico `import-encoding-and-description.itest.ts` por um que leia ficheiros reais em Latin-1 e UTF-8 | descrições corretas |

## 7. Base de dados e migrations

| Cenário | Resultado esperado |
| --- | --- |
| Base vazia → todas as migrations → `prisma migrate diff` | sem diferenças (feito à mão nesta auditoria; automatizar) |
| Atualização com dados sintéticos anteriores às migrations de preenchimento | dados preservados (FIN-033) |
| Inserção direta que viole cada CHECK | recusada |
| `UPDATE` e `DELETE` em `audit_events` e `transaction_revisions` | recusados (depois de FIN-021) |

## 8. Segurança

| Cenário | Resultado esperado |
| --- | --- |
| Cada rota financeira com id de outro household | 404, sem efeito |
| Papel só de leitura em cada rota de escrita | 403 |
| Credencial de API em rotas não permitidas | 403 |
| `NODE_ENV` em falta ou mal escrito | a API não arranca (FIN-026) |
| Erro 500 em produção | sem `exception.message` |

## 9. Frontend

| Cenário | Tipo |
| --- | --- |
| Escrita tecla a tecla em todos os campos de valor | CT |
| 400, 409, 503 e falha de rede em cada formulário de escrita | CT |
| Invalidação por mutação | CT |
| Conta em BRL: pré-visualização da importação sem «€» (FIN-052) | CT |
| Datas perto da meia-noite com fuso diferente de UTC (FIN-054) | UT |
| Pagamento de fatura de cartão; ligação de reembolso; desemparelhamento | E2E |
| Teste de contrato dos corpos de pedido contra o OpenAPI | UT |

## 10. O que correr antes de cada PR de correção

`pnpm typecheck`, `pnpm -r lint`, unitários da API e do web, e a suite de integração completa contra
uma base descartável em loopback com nome terminado em `_it`. Os E2E ficam para o proprietário.

## 11. Critério de aceitação da remediação

- Todos os testes das secções 1 e 2 existem, falhavam antes da correção e passam depois.
- Os invariantes da secção 3 correm em cada execução da suite de integração.
- Nenhum teste compara montantes com `Number()`.
- `pnpm lint` passa na raiz.
