# 12 — Revisão dos testes e da cobertura

Referência: `origin/main` em `0f8d6547`. Identificadores `FIN-nnn` em
[15-ISSUES-BACKLOG.md](15-ISSUES-BACKLOG.md).

## 1. O que foi executado e com que resultado

Tudo correu na worktree da auditoria, em 26/12/2026. A base de dados dos testes de integração foi um
contentor PostgreSQL 17 descartável, criado para esta auditoria, em `127.0.0.1`, com uma base de nome
terminado em `_it`, e removido no fim.

| Passo | Comando | Resultado |
| --- | --- | --- |
| Instalação | `pnpm install --frozen-lockfile` | ok |
| Cliente Prisma | `pnpm db:generate` | ok |
| Tipos | `pnpm typecheck` | **passa** |
| Lint na raiz | `pnpm lint` | **falha**: 10 erros de parsing, 3 avisos (FIN-045) |
| Lint por pacote | `pnpm -r lint` | **passa** |
| API, unitários | `vitest run --coverage` em `apps/api` | 272 ficheiros, **2258 passam**, 1 `todo` |
| Web, unitários | `vitest run` em `apps/web` | 194 ficheiros, **1430 passam** |
| Servidor MCP | `vitest run` em `apps/mcp-server` | 12 ficheiros, **70 passam** |
| Build | `pnpm build` | **passa** |
| Migrations numa base vazia | `prisma migrate deploy` | 50 aplicadas, sem erro |
| Schema contra migrations | `prisma migrate diff --exit-code` | sem diferenças |
| API, integração | `vitest -c vitest.integration.config.ts --coverage` | 129 ficheiros, **1154 passam** |
| E2E (Playwright) | — | **não executados** |

Total: 4912 testes executados, nenhum falhou. Os E2E não foram executados nem tentados: precisam do
ambiente E2E com reposição da base de desenvolvimento, operação que neste projeto não é feita por
agentes. Ficam por validar pelo proprietário.

## 2. Cobertura medida

| Âmbito | Suite | Linhas | Ramos | Funções | Instruções |
| --- | --- | --- | --- | --- | --- |
| API inteira | unitários | 69,93 % | 60,36 % | 61,83 % | 68,35 % |
| API inteira | integração | 85,47 % | 73,6 % | 85,85 % | 82,83 % |
| `modules/finance` e `shared` | unitários | 65,4 % | 54,6 % | — | — |
| `modules/finance` e `shared` | integração | 93,6 % | 81,0 % | — | — |

Ficheiro financeiro com menor cobertura de integração: `reports/balances.ts`, 53,33 %. Submódulos
com menor cobertura unitária: `budgets` (25,2 %), `dashboard` (30,1 %), `benefit-cards` (37,0 %),
`investments` (37,0 %); a integração cobre-os. Não foi medida a cobertura do web.

A cobertura diz que linhas correram, não que o resultado foi verificado. Os três defeitos P1 estão
em linhas cobertas.

## 3. Contagens por script

| Conjunto | Ficheiros | Testes | `expect` | Observações |
| --- | --- | --- | --- | --- |
| API unitários, financeiro e `shared` | 145 | 981 | 1854 | 487 usos de mock; 12 `Number()` sobre montantes |
| API integração | 129 | 1107 | 3302 | 63 verificadores fracos; 29 `Number()` sobre montantes |
| Web, financeiro | 148 | 909 | 2118 | 579 verificadores fracos (`toBeDefined`, `toBeTruthy` e semelhantes) |
| E2E | 30 | 256 | 987 | 71 chamadas diretas à API; 513 `click` ou `fill` |

Não há `skip` nem `only`. Há um `it.todo` em
`src/modules/finance/imports/imports-deduplication-exact.spec.ts:123`.

## 4. Qualidade

**O que é bom.** As suites de integração correm os serviços reais contra PostgreSQL, com dados
sintéticos, rondas repetidas para corridas, e oráculos que leem as tabelas diretamente
(`settlement-races.itest.ts:86-101`, `charge-settlement.itest.ts:73-87`). Incluem casos negativos de
isolamento entre households. `ledger-safety-net.itest.ts` testa um desequilíbrio de 0,000001.
`session.guard.spec.ts` enumera as rotas reais por reflexão, de modo que uma rota nova sem decisão
explícita falha. As funções puras (`money`, `dates`, `rate-policy`, `duplicate-rule`) têm testes sem
mocks e com casos-limite.

**O que é fraco.**

| Problema | Onde |
| --- | --- |
| Teste que não exercita código de produção | `test/integration/import-encoding-and-description.itest.ts:8-30` |
| Testes de concorrência que só afirmam ausência de deadlock | `test/integration/concurrency.itest.ts:196-268` |
| Teste de carga que só afirma que não falha | `test/integration/prf-003-installment-load.itest.ts` |
| Teste que documenta a duplicação em vez de a impedir | `test/integration/installment-purchase-concurrency.itest.ts` (seis compras iguais, todas com sucesso) |
| Montantes comparados com `Number()` | 41 ocorrências em testes |
| Unitários que verificam a forma das chamadas ao Prisma | `idempotency.spec.ts`, `accounts.service.spec.ts`, `transfer-pairing.service.spec.ts` |
| Componentes testados só com valores completos | 73 ficheiros com `fireEvent.change`, nenhum com escrita tecla a tecla |
| Respostas simuladas à mão, sem contrato | `apps/web/src/test-utils.tsx:28-50` |
| Dois testes quase iguais; nomes «RED» em testes que já passam | `test/integration/import-atomic-confirmation.itest.ts:63-131`; `idempotency-concurrent.itest.ts` |
| Dependência entre testes por tempo, admitida em comentário | `test/integration/contracts-sweep-batches.itest.ts:139-142` |

Tudo isto está reunido em FIN-028.

## 5. Lacunas

| Fluxo sem teste | Issue |
| --- | --- |
| Reimportar depois de corrigir uma despesa importada | FIN-001 |
| Repetir uma compra a prestações | FIN-002 |
| Escrever um valor tecla a tecla no formulário de recorrências | FIN-046 |
| Cartão alimentação com saldo inicial negativo | FIN-003 |
| Mesma linha com outro identificador bancário | FIN-006 |
| Documento fiscal aprovado depois de o extrato trazer a mesma compra | FIN-007 |
| Ferramentas MCP contra as rotas permitidas à credencial | FIN-008 |
| Dashboard igual ao relatório mensal; saldos com movimentos futuros | FIN-010, FIN-011 |
| Projeção com cobrança variável paga | FIN-012 |
| Montante com três dígitos depois do separador | FIN-013 |
| Estado final do lote com duas confirmações simultâneas | FIN-015 |
| Cancelar pagamento de fatura vindo de emparelhamento | FIN-019 |
| Soma zero verificada por consulta independente no fim das suites de concorrência | FIN-005 |
| CHECKs da base de dados testados por inserção direta | FIN-005, FIN-025 |
| Idempotência depois de reiniciar a API e com resposta perdida | FIN-009 |
| Atualização com dados (migrations de preenchimento) | FIN-033 |
| Imutabilidade de `audit_events` | FIN-021 |
| Resposta 503 por tempo limite nos formulários | FIN-047, FIN-048 |
| E2E de pagamento de fatura de cartão e de ligação de reembolsos | FIN-028 |

## 6. Como foram avaliados os testes

Os corpos de cerca de quinze suites de integração e de alguns unitários foram lidos na íntegra. Os
restantes ficheiros foram avaliados pelos títulos dos casos, por excertos e por pesquisa de padrões.
As afirmações «não há teste para X» assentam em pesquisas de texto e podem falhar um teste escrito de
outra forma. As contagens da secção 3 são de expressões regulares e têm margem de erro.

## 7. Apreciação

A base de testes é larga, passa toda e a camada de integração é de qualidade acima do habitual. Mas
três defeitos de severidade alta passaram por ela, todos pelo mesmo motivo: os testes cobrem cada
funcionalidade isolada e com entradas bem formadas, e os defeitos estão no cruzamento de duas
funcionalidades ou numa entrada incompleta.

**Nota: 7,5 em 10.** Plano de testes em [17-TEST-PLAN.md](17-TEST-PLAN.md).
