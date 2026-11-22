# Especificação técnica — Investimentos Brasil

**Estado:** especificação para implementação futura, **não aprovada**. Não existe
código, migration nem modelo Prisma deste módulo, e nenhum pode ser criado antes da
aprovação do Gate e das decisões estruturais
([08-proposta-gate-investimentos-br.md](08-proposta-gate-investimentos-br.md)).
Tudo o que está aqui deriva do [ADR-0015](../decisions/ADR-0015-investments-brazil-ledger-integration.md)
e do [estudo de desenho](07-investimentos-brasil-desenho.md); em caso de conflito,
prevalece o ADR. Exemplos numéricos: dados fictícios.

**Limitação:** desenhado sem extratos reais. Regras de arredondamento por classe,
formatos de notas de negociação e do Tesouro Direto têm de ser validados com
amostras anonimizadas do proprietário antes de qualquer importador.

## 1. Visão geral

```mermaid
flowchart LR
  subgraph investments [Módulo investments]
    P[Portfolio] --> O[InvestmentOperation]
    A[Asset] --> O
    O --> C[OperationCharge]
    O -.reprodução.-> POS[(Posição derivada)]
  end
  O -- serviço público --> L[LedgerService]
  L --> T[Transaction + Postings]
  P -- conta INVESTMENT --> ACC[FinancialAccount]
  T --> REC{Σ custo = saldo da conta?}
  POS --> REC
  REC -- diverge --> INB[Financial Inbox]
```

Regras que atravessam tudo: dinheiro em `decimal` (strings na API); `householdId` em
todas as tabelas e consultas; sem cotações, taxas ou impostos inventados; operações
imutáveis; posições derivadas.

## 2. Instituições e titularidade

- **Instituição/corretora:** reutiliza a entidade existente `Institution` (por
  household: nome, país, `bic?`, `timezone?`, `website?`). Para o Brasil, `country=BR`
  e timezone `America/Sao_Paulo`. **Não** se cria lista embutida de corretoras:
  nomes e códigos (COMPE/ISPB) são livres e opcionais — uma lista fixa envelhece e
  seria uma fonte de «verdade» que o sistema não mantém. Um campo opcional de código
  nacional só se acrescenta com amostra real que o justifique.
- **Carteira (`Portfolio`):** pertence a **um household**, a **uma instituição**
  (opcional), tem moeda fixa e **uma conta `INVESTMENT`** no ledger (criada na mesma
  transação que a carteira, a partir do incremento 2).
- **Titularidade:** `ownerMembershipId` opcional (quem é o titular). Não define
  permissões: o modelo de papéis e a visibilidade pessoal/conjunta são decisões
  pendentes (D10). Até lá, **todos os membros do household veem todas as
  carteiras**, como acontece hoje com as contas.
- **Multiusuário e visibilidade futura:** o campo `visibility` (`HOUSEHOLD` por
  omissão; `PRIVATE` futuro) **só** é acrescentado quando D10 for decidida. Qualquer
  consulta passa já por um único ponto (`PortfolioAccessPolicy.canRead(membership,
  portfolio)`) que hoje devolve `true`, para a mudança futura não exigir reescrever
  controladores. Autorização nunca no frontend.

## 3. Contratos de dados

Convenção: tabelas `investment_*`, colunas camelCase como o resto do esquema,
`id` UUIDv7 ([ADR-0012](../decisions/ADR-0012-uuidv7-identifiers.md)). `numeric(20,6)`
para montantes, `numeric(28,12)` para quantidade e preço unitário.

### 3.1 `investment_portfolios`

| Campo | Tipo | Regra |
| --- | --- | --- |
| `id`, `householdId` | uuid | obrigatórios |
| `institutionId` | uuid? | tem de ser do mesmo household |
| `name` | text | 1–80, único por (`householdId`, `name`) entre ativas |
| `currency` | char(3) | imutável; MVP: `BRL` |
| ~~`ownerMembershipId`~~ | — | **Não criar na 1.ª versão** (D10 decidida em 22/11/2026): carteiras do household, sem titularidade |
| `ledgerAccountId` | uuid? | conta `INVESTMENT`; ligada a partir do incremento 2; único |
| `status` | enum `ACTIVE`/`ARCHIVED` | arquivar não altera operações |
| `createdAt`, `updatedAt` | timestamptz | |

### 3.2 `investment_assets`

| Campo | Tipo | Regra |
| --- | --- | --- |
| `householdId` | uuid | |
| `assetClass` | enum `TESOURO_DIRETO` `CDB` `LCI` `LCA` `ACAO` `FII` `ETF` `FUNDO` `OUTRO` | imutável |
| `code` | text? | ticker/código; obrigatório e único por (`householdId`, `assetClass`, `code`) em ACAO/FII/ETF; opcional nas restantes |
| `name` | text | 1–120 |
| `currency` | char(3) | igual à da carteira onde for usado |
| `quantityMode` | enum `UNITS` `AMOUNT_LOT` | derivado da classe (`CDB/LCI/LCA` → `AMOUNT_LOT`), **não editável** |
| `issuer` | text? | emissor/instituição (renda fixa) |
| `maturityDate` | date? | |
| `indexer`, `rateNote` | text? | **descritivos**, sem cálculo (ex.: «CDI», «110% do CDI») |
| `status` | `ACTIVE`/`ARCHIVED` | |

Não existem campos de cotação, rentabilidade ou taxa numérica.

### 3.3 `investment_operations` (imutável)

| Campo | Tipo | Regra |
| --- | --- | --- |
| `portfolioId`, `assetId` | uuid | mesmo household e mesma moeda |
| `type` | enum `BUY` `SELL` `APPLY` `REDEEM` `DIVIDEND` `JCP` `INTEREST` `AMORTIZATION` `FEE` | |
| `tradeDate` | date | |
| `quantity` | numeric(28,12)? | obrigatória em BUY/SELL de `UNITS`; > 0 |
| `unitPrice` | numeric(28,12)? | > 0 |
| `grossAmount` | numeric(20,6) | > 0; em BUY/SELL deve ser igual a `quantity × unitPrice` arredondado a 6 casas (verificado) |
| `principalAmount` | numeric(20,6)? | REDEEM: principal do lote resgatado (informado) |
| `lotId` | uuid? | renda fixa: ligação à operação `APPLY` de origem |
| `ledgerTransactionId` | uuid? | |
| `voidedAt`, `voidReason`, `replacesId` | | anulação e refazer |
| `provenance` | enum | `MANUAL` no MVP |
| `note` | text? | |
| `recordedAt`, `actorId` | | ordenação e auditoria |

Nada é editado: só se cria e se anula.

### 3.4 `investment_operation_charges`

`operationId`, `kind` (`BROKERAGE` `EXCHANGE_FEES` `CUSTODY` `IOF` `INCOME_TAX_WITHHELD` `OTHER`), `amount` > 0, `note?`. Montantes **copiados do extrato**; o sistema não os calcula.

### 3.5 `investment_holdings`

Linha de bloqueio por (`portfolioId`, `assetId`): `version`. Não guarda quantidades.

## 4. API REST

Prefixo `/api/v1`; JSON; DTOs próprios (os modelos Prisma nunca são contrato); erros
no formato Problem Details já usado; resposta 404 para recursos de outro household.
Autenticação de sessão como o resto.

| Método e rota | Incremento | Descrição | Erros relevantes |
| --- | --- | --- | --- |
| `GET /investments/portfolios` | 1 | Lista (`?status=`) | |
| `POST /investments/portfolios` | 1 | Cria `{name, institutionId?}`; moeda `BRL` | 400 nome duplicado; 404 instituição alheia |
| `GET /investments/portfolios/:id` | 1 | Detalhe; a partir do 2 inclui posições | 404 |
| `PATCH /investments/portfolios/:id` | 1 | `name`, `institutionId`; moeda não editável | 400/404 |
| `POST /investments/portfolios/:id/archive` · `/reactivate` | 1 | Como contas/cartões; com auditoria | 409 conflito; arquivar com posição aberta: permitido, só impede operações novas |
| `GET /investments/assets` | 1 | Lista (`?class=&status=&q=`) | |
| `POST /investments/assets` | 1 | Cria | 400 código duplicado/obrigatório; 400 classe ↔ `quantityMode` |
| `PATCH /investments/assets/:id` | 1 | `name`, `issuer`, `maturityDate`, `indexer`, `rateNote`; **não** classe/código/moeda se já tem operações | 409 |
| `POST /investments/assets/:id/archive` · `/reactivate` | 1 | Arquivar com posição aberta é recusado | 409 |
| `POST /investments/portfolios/:id/operations` | 2–4 | Regista operação (`Idempotency-Key` obrigatório) | 400 venda > posição; 400 carteira/ativo arquivado; 400 moeda; 404 |
| `GET /investments/portfolios/:id/operations` | 2 | Histórico paginado, inclui anuladas (`voided`) | |
| `POST /investments/operations/:id/void` | 2 | Anula `{reason}` | 409 se existir operação posterior dependente (cascata); 400 já anulada |
| `GET /investments/portfolios/:id/positions` | 2 | Posição por ativo (e lote): quantidade, custo, preço médio | |
| `GET /investments/portfolios/:id/income` | 3 | Rendimentos recebidos por período e tipo | |
| `GET /investments/reconciliation` | 5 | Σ custo × saldo da conta, por carteira | |

### Exemplo — compra (incremento 2)

```jsonc
// POST /investments/portfolios/{id}/operations   (Idempotency-Key: 7c1f…)
{
  "type": "BUY",
  "assetId": "…",
  "tradeDate": "2026-03-02",
  "quantity": "100",
  "unitPrice": "10.00",
  "grossAmount": "1000.00",
  "charges": [{ "kind": "BROKERAGE", "amount": "5.00" }],
  "fundingAccountId": "…"        // conta de caixa de onde sai o dinheiro
}
// 201
{ "id": "…", "ledgerTransactionId": "…",
  "position": { "quantity": "100", "totalCost": "1005.00", "averageCost": "10.050000000000" } }
```

Valores numéricos sempre **strings**. `averageCost` é derivado (custo ÷ quantidade) e
nunca persistido.

## 5. Cálculo de posição

Reprodução determinística das operações não anuladas, ordenadas por `tradeDate`,
`recordedAt`, `id`, por (carteira, ativo):

```
BUY / APPLY:   Q += q;  C += gross + capitalised charges
SELL:          released = C × q / Q   (guardado como diferença para não haver resíduo)
               Q -= q;  C -= released
               se Q == 0  →  C = 0 exato
AMORTIZATION:  C -= min(valor, C); excesso → rendimento
DIVIDEND/JCP/INTEREST/FEE: não alteram Q nem C
```

Regras: venda acima de `Q` recusada; última venda liberta **todo** o custo restante
(sem resíduo de arredondamento); `averageCost = C / Q` só na apresentação; renda fixa
por lote: `REDEEM` referencia o `lotId`, o principal é o informado, rendimento =
resgate bruto − principal, sem cálculo de juros. Exemplos verificados no estudo
(secção 5): 100@10+5 e 50@12+3 → custo 1608, médio 10,72; venda 60@13 com encargo 4 →
líquido 776, custo libertado 643,20, resultado 132,80, resta 964,80.

## 6. Lançamentos no ledger (receitas, despesas e orçamentos intactos)

Convenção do ledger: dinheiro que entra na conta é positivo; a linha de categoria de
receita é negativa. Cada receita abaixo soma **zero por moeda**.

| Operação | Tipo de transação | Linhas |
| --- | --- | --- |
| Compra / aplicação | `TRANSFER` | caixa `−(bruto+encargos)`; conta da carteira `+(bruto+encargos)` |
| Venda / resgate | `INVESTMENT_RESULT` | caixa `+líquido`; conta da carteira `−custo libertado`; categoria *Resultado* `−(bruto − custo libertado)`; categoria *Custos de investimento* `+encargos`; categoria *Impostos retidos* `+imposto` |
| Dividendo / JCP / juros | `INVESTMENT_RESULT` | caixa `+líquido`; *Rendimentos* `−bruto`; *Impostos retidos* `+imposto` |
| Amortização | `TRANSFER` (+ `INVESTMENT_RESULT` para o excesso) | caixa `+v`; conta da carteira `−min(v, custo)`; excesso em *Rendimentos* |
| Taxa avulsa | `INVESTMENT_RESULT` | caixa `−taxa`; *Custos de investimento* `+taxa` |

Verificação (venda do exemplo): `+776 −643,20 −136,80 +4 = 0` ✓. Dividendo/JCP
100/15/85: `+85 −100 +15 = 0` ✓. CDB 1000→1062,50 com IR 10: `+1052,50 −1000 −62,50 +10 = 0` ✓.

`TRANSFER` já é excluído de receitas e despesas; `INVESTMENT_RESULT` é ignorado por
omissão pelas listas brancas de relatórios e orçamentos (decisão D4 define se há uma
linha separada). **A verificar na implementação**: o uso de categorias de sistema
exige decidir D8 (as categorias hoje têm tipo `EXPENSE`/`INCOME`).

## 7. Integridade, correções, arquivo e isolamento

```mermaid
stateDiagram-v2
  [*] --> Registada: POST operação
  Registada --> Anulada: void(reason)
  Anulada --> [*]
  note right of Registada
    imutável; ledgerTransactionId ligado
  end note
  note right of Anulada
    cancela a transação do ledger;
    permanece no histórico;
    "refazer" = nova operação com replacesId
  end note
```

- **Correção auditável:** anular com motivo (cancela a transação do ledger na mesma
  transação) e registar nova operação com `replacesId`. Cascata: só se anula uma
  operação se não existir operação posterior do mesmo ativo cuja posição dependa
  dela; anula-se do mais recente para o mais antigo.
- **Concorrência:** bloqueio `FOR NO KEY UPDATE` na linha `investment_holdings` da
  (carteira, ativo) no início da transação; leitura das operações depois do
  bloqueio. Mesmo padrão do PR #16 (faturas de cartão), ainda em revisão.
- **Atomicidade:** operação, encargos, lançamentos do ledger e auditoria numa
  transação; ou existe tudo, ou nada.
- **Arquivo:** carteira ou ativo arquivados não recebem operações; leitura e
  posições mantêm-se; arquivar um ativo com posição aberta é recusado; reativar
  restaura. A conta `INVESTMENT` da carteira arquiva com ela, usando o bloqueio
  `FOR SHARE` já existente no ledger.
- **Isolamento:** `householdId` no `WHERE` de toda a leitura e escrita; carteira,
  ativo, instituição, conta de caixa e membro validados contra o household do
  pedido; 404 (não 403) para não revelar existência.
- **Reconciliação:** Σ custo das posições da carteira = saldo da conta `INVESTMENT`;
  divergência abre item na Financial Inbox; nada se corrige automaticamente.
- **Logs:** não registar montantes nem códigos de ativos em texto livre além do
  necessário; nunca dados de extratos.

## 8. Ecrãs (frontend sem regras de negócio)

| Ecrã | Incremento | Conteúdo |
| --- | --- | --- |
| Carteiras | 1 | Lista; criar/editar; arquivar/reativar com confirmação; etiqueta «Arquivada» (reutiliza `StatusBadge`) |
| Ativos | 1 | Lista filtrável por classe; criar/editar; arquivar/reativar; campos por classe (vencimento só em renda fixa) |
| Detalhe da carteira | 2 | Posições (quantidade, custo, preço médio), histórico, registar compra/venda |
| Rendimentos | 3 | Lista e total por período |
| Reconciliação | 5 | Estado custo × ledger |

Todos os cálculos vêm da API; o frontend só formata. Acessibilidade: rótulos,
`aria-live` nas mensagens de erro, confirmação por teclado.

## 9. Cenários de teste

PostgreSQL real em bases descartáveis (`*_it`), como `test/integration/*.itest.ts`.

**Incremento 1 — cadastro**
1. Criar/editar/arquivar/reativar carteira e ativo; auditoria com antes/depois.
2. Nome de carteira duplicado entre ativas recusado; duplicado depois de arquivar a outra, aceite.
3. `code` obrigatório e único em ACAO/FII/ETF; opcional em CDB.
4. Classe ↔ `quantityMode` coerentes; classe e moeda imutáveis com operações (a partir do 2).
5. **Isolamento:** household B não lista, lê, edita nem arquiva recursos de A; não associa instituição ou membro de A (404).
6. Arquivar ativo com posição aberta recusado (a partir do 2); arquivar carteira não toca em operações.
7. Concorrência: dois cadastros simultâneos com o mesmo nome — um falha com 4xx, nunca 5xx.
8. Regressão: saldos, dashboard e relatórios inalterados (nada tocou no ledger).

**Incremento 2 — operações e posições**
9. Exemplos numéricos do estudo, ao cêntimo e sem resíduo.
10. Venda acima da posição recusada; duas vendas simultâneas: só cabe uma.
11. Compra em conta de caixa arquivada recusada; a compra não aparece em receitas, despesas nem orçamentos.
12. Anulação em cascata; anular uma compra de que depende uma venda recusado.
13. Falha injetada a meio: nada fica gravado (operação e ledger).
14. Idempotência: o mesmo `Idempotency-Key` não duplica.
15. Fracionário (`UNITS` com 8–12 casas); fusão de ordem por `tradeDate`.

**Incrementos 3–5:** rendimentos/JCP/imposto somam zero; amortização acima do custo
gera rendimento só pelo excesso; resgate de lote com principal informado;
reconciliação em carga (centenas de operações) e divergência provocada abre Inbox;
migrations com checksums antes/depois das tabelas existentes.

## 10. Plano executável por incremento

Cada incremento é um PR pequeno e independente, com os testes da secção 9, sem
merge automático, e só começa com a autorização indicada.

| # | Incremento | Autorização necessária | Ficheiros prováveis | Migration | Endpoints | Ecrãs |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Cadastro de carteiras e ativos | D1 e D10 (aprovadas em 22/11/2026) | `apps/api/src/investments/{portfolios,assets}/*`, `investments.module.ts`, `app.module.ts`; `web/src/pages/{Portfolios,Assets}Page.tsx`; `test/integration/investments-registry.itest.ts`; ESLint boundaries | Tabelas `investment_portfolios`, `investment_assets` e enums; **sem** tocar em `AccountType`/`TransactionKind` | §4, incremento 1 | Carteiras, Ativos |
| 2 | Operações e posições | + D2, D3, D5, D6, D7 | `investments/operations/*`, `position.calculator.ts` (puro, com testes unitários), `LedgerService` (recusar manuais em `INVESTMENT`), `AccountsService`/dashboard (excluir `INVESTMENT` dos saldos de caixa) | `investment_operations`, `_charges`, `_holdings`; `AccountType.INVESTMENT` | §4, incremento 2 | Detalhe da carteira, formulário de operação |
| 3 | Rendimentos, encargos e impostos | + D4, D8 | `investments/income/*`; categorias de sistema; `TransactionKind.INVESTMENT_RESULT` | enum novo; categorias por household | `/income` | Rendimentos |
| 4 | Renda fixa por lote | — (usa 2–3) | `investments/fixed-income/*` | `lotId` já previsto | `APPLY`/`REDEEM` | Lotes no detalhe |
| 5 | Reconciliação e património | + D9 (só se houver avaliações) | `investments/reconciliation/*`; Inbox; linha «investimentos a custo» no dashboard | — | `/reconciliation` | Reconciliação |

**Dependências entre incrementos:** 1 → 2 → 3 → 4/5. O incremento 1 não altera o
ledger nem os enums e pode ser revertido sem efeito nos saldos.

### Trabalho da issue #7 que continua sem depender de investimentos

Independente e dentro do Gate já autorizado: correções de concorrência e
integridade (PRs #16 e #17), melhorias de orçamentos (reembolsos, taxas de
transferência, limites em categorias principais — decisões já aprovadas como
melhorias futuras), testes de frontend se se aprovar uma dependência de testes,
acessibilidade e validações de formulários. **Não** antecipar o dashboard nem os
relatórios avançados (adiados por ordem do proprietário).
