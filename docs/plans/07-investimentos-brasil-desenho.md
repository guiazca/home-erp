# Investimentos Brasil — estudo de desenho

**Estado:** proposta de desenho. **Nada deste documento está implementado.** O que é
verdade hoje está em [01-current-state.md](../operations/01-current-state.md).
Decisão formal e pontos que exigem aprovação:
[ADR-0015](../decisions/ADR-0015-investments-brazil-ledger-integration.md).
Origem: [issue #14](https://github.com/guiazca/home-erp/issues/14); mandato F2-INV em
[04-queued-mandates.md](04-queued-mandates.md).

> **Sem dados reais e sem fontes externas.** Todos os números abaixo são fictícios.
> Particularidades das classes de ativos descrevem a **estrutura** do que cada
> produto gera, não regras fiscais: alíquotas, prazos e isenções mudam com a
> legislação e **não são codificados** (requisito da issue: não inventar regras
> tributárias). O modelo deve ser validado com extratos reais do proprietário antes
> de qualquer importador.

---

## 1. Auditoria do ledger existente

| Facto no código | Consequência para investimentos |
| --- | --- |
| O ledger guarda `(montante, moeda)` por linha; não há quantidade, preço unitário nem lote | Quantidades e custo por lote têm de viver num sub-razão próprio |
| Cada linha toca conta **ou** categoria (CHECK na base de dados); a soma por moeda é zero | Uma carteira tem de ser uma **conta** do ledger para receber aportes |
| `AccountsService.listWithBalances/totalsByCurrency` somam **todas** as contas; o dashboard usa-os | Uma conta de investimento "normal" entraria nos saldos de caixa: tem de ser distinguida (tipo `INVESTMENT`) e excluída dos saldos de caixa |
| Relatórios e orçamentos filtram por **lista branca** de tipos (`EXPENSE`/`INCOME`; orçamentos só `EXPENSE`) | Um tipo de transação novo fica fora por omissão: **falha segura** |
| `TRANSFER` entre contas próprias não é receita nem despesa; existe emparelhamento de transferências | Aporte e devolução de capital já têm a semântica certa |
| O ledger recusa movimentos em contas arquivadas num único ponto | Mesmo ponto recusa lançamentos manuais (despesa/receita) numa conta de investimento |
| Instituições já existem (`Institution`, país obrigatório) | Reutilizar para corretoras e bancos |
| O módulo `investments` não está no catálogo; `assets` (Gate 9) é para bens | Exige alterar o catálogo de módulos e o roadmap (D1) |

## 2. Modelo proposto

Módulo novo **`investments`** (interface → aplicação → domínio → infraestrutura, como
os restantes). Fala com o ledger e com as contas **só por serviços públicos**, nunca
por tabelas de outro módulo.

### Entidades

| Entidade | Papel | Campos principais |
| --- | --- | --- |
| **Institution** (existente) | Corretora/banco | nome, país `BR` |
| **Portfolio** | Carteira de um household numa instituição | `householdId`, `institutionId?`, `name`, `currency` (fixa), `ownerMembershipId?`, `status` (ativa/arquivada), `ledgerAccountId` (conta `INVESTMENT`; ligada a partir da 2.ª etapa) |
| **Asset** | Cadastro do instrumento (por household) | `householdId`, `assetClass`, `code?` (ticker/título), `name`, `currency`, `quantityMode`, `issuer?`, `maturityDate?`, `indexer?` e `rateNote?` (**texto descritivo**, sem cálculo), `archived` |
| **InvestmentOperation** | Evento imutável | `householdId`, `portfolioId`, `assetId`, `type`, `tradeDate`, `settlementDate?`, `quantity?`, `unitPrice?`, `grossAmount`, `principalAmount?` (renda fixa), `currency`, `lotRef?` (renda fixa), `ledgerTransactionId?`, `provenance`, `note?`, `voidedAt?`, `voidReason?`, `replacesId?` |
| **OperationCharge** | Encargos de uma operação | `operationId`, `kind` (corretagem, emolumentos, custódia, IOF, IR retido, outro), `amount` |
| **Holding** | Linha de bloqueio por (carteira, ativo) para serializar operações; **não** é fonte de verdade | `portfolioId`, `assetId`, `version` |
| **Valuation** *(etapa posterior)* | Valor informado com data | `assetId` ou lote, `asOf`, `value`, `source`, `provenance` |

**Posição não é uma tabela de verdade:** é calculada por reprodução das operações
não anuladas, por (carteira, ativo) — ou por (carteira, ativo, lote) em renda fixa.
Pode haver uma cache reconstruível, nunca uma fonte.

`assetClass` extensível: `TESOURO_DIRETO`, `CDB`, `LCI`, `LCA`, `ACAO`, `FII`, `ETF`,
`FUNDO`, `OUTRO`. `quantityMode`: `UNITS` (ações, FIIs, ETFs, cotas de fundo,
títulos do Tesouro, com fracionário onde existir) ou `AMOUNT_LOT` (aplicações de
renda fixa bancária, sem quantidade, lote a lote).

Tipos numéricos: montantes `numeric(20,6)`, quantidades e preços unitários
`numeric(28,12)`, tudo em `decimal` na aplicação ([ADR-0013](../decisions/ADR-0013-decimal-money.md)).

## 3. Particularidades por classe

| Classe | Unidade e posição | Rendimentos típicos | O que o MVP **não** calcula |
| --- | --- | --- | --- |
| **Ações** | Quantidade inteira (também fracionário); preço médio ponderado com corretagem/emolumentos na compra | Dividendos, JCP (com imposto retido na fonte), bonificações, desdobramentos/grupamentos | Impostos sobre ganhos, isenções, day trade |
| **FIIs** | Cotas; preço médio | Rendimentos mensais, amortização de cotas (devolução de capital), bonificações | Tributação de rendimentos e ganhos |
| **ETFs** | Cotas; como ações | Raros (alguns distribuem) | Tributação de ganhos |
| **Tesouro Direto** | Frações de título por vencimento; preço unitário diário; preço médio por título | Cupons (juros semestrais) em alguns títulos; resgate com imposto retido | Preço unitário atual, marcação a mercado, rentabilidade |
| **CDB** | Aplicação/lote com principal, data e vencimento; indexador e taxa em texto | Rendimento só conhecido no resgate (ou saldo informado) | Rendimento acumulado, % do CDI, IR/IOF |
| **LCI / LCA** | Como CDB | Idem | Idem |
| **Fundos** | Cotas fracionárias; valor da cota diário; liquidação em D+n | Rendimento é a variação da cota; **come-cotas** reduz a quantidade | Valor da cota, come-cotas, impostos |

Não coberto no MVP (registo manual com nota, nunca por alteração silenciosa):
desdobramento/grupamento/bonificação (fase 2), come-cotas, subscrição, transferência
de custódia, aluguel de ações, previdência, criptoativos, moeda estrangeira.

## 4. Tipos de operação e efeitos

`Q` quantidade, `Custo` custo total da posição, `Caixa` conta do utilizador, `Ledger`
lançamentos. Sinais: dinheiro que entra na conta é positivo.

| Operação | Q | Custo | Caixa | Rendimento / resultado | Ledger (tipo) |
| --- | --- | --- | --- | --- | --- |
| **Compra / aplicação** | + | + (bruto + encargos capitalizáveis) | − (bruto + encargos) | — | caixa → conta da carteira, `TRANSFER` |
| **Venda / resgate** | − | − (custo libertado) | + (bruto − encargos − impostos retidos) | Resultado = líquido − custo libertado | `INVESTMENT_RESULT` |
| **Dividendo / JCP / juros / rendimento de FII** | = | = | + (bruto − imposto retido) | Rendimento = bruto | `INVESTMENT_RESULT` |
| **Amortização** | = | − (valor devolvido) | + | **Não** é rendimento (devolução de capital); excesso sobre o custo = rendimento | `TRANSFER` (excesso: `INVESTMENT_RESULT`) |
| **Taxa avulsa (custódia, etc.)** | = | = | − | Custo de investimento | `INVESTMENT_RESULT` |
| **Desdobramento / grupamento** *(fase 2)* | ± | = | = | — | nenhum |
| **Bonificação** *(fase 2)* | + | + (valor declarado, informado) | = | — | nenhum |

Quando o custo muda por amortização, o preço médio muda (custo ÷ quantidade), sem
alterar a quantidade.

**Distinções pedidas:** aplicação ≠ despesa; resgate de principal ≠ receita; rendimento
recebido (linha de rendimento) ≠ valorização não realizada (só com avaliação
registada); juros/dividendos/JCP são rendimento; amortização é capital; taxas e
impostos são linhas próprias, sempre visíveis, nunca fundidas no líquido.

## 5. Cálculo e exemplos (números fictícios)

### 5.1 Preço médio (ações, FIIs, ETFs, Tesouro, fundos)

| Passo | Cálculo | Custo total | Qtd | Preço médio |
| --- | --- | --- | --- | --- |
| Compra 1: 100 a 10,00 + 5,00 de encargos | 100 × 10,00 + 5,00 | 1 005,00 | 100 | 10,05 |
| Compra 2: 50 a 12,00 + 3,00 | 1 005,00 + 603,00 | 1 608,00 | 150 | 10,72 |
| Venda: 60 a 13,00, encargos 4,00 | bruto 780,00; líquido 776,00; custo libertado 1 608,00 × 60 ÷ 150 = 643,20; **resultado 132,80** | 964,80 | 90 | 10,72 |
| Amortização de 20,00 | custo 964,80 − 20,00 | 944,80 | 90 | 10,4977… |

Ledger da venda (soma zero): caixa **+776,00**; conta da carteira **−643,20**;
categoria de rendimento (resultado) **−132,80** (crédito). Saldo da conta da
carteira depois das duas compras e da venda = 1 005,00 + 603,00 − 643,20 = **964,80**
= custo da posição (invariante de reconciliação).

**Resíduo:** o preço médio nunca é guardado; vender uma a uma três cotas de custo
100,00 liberta 33,333333 + 33,333334 + **o restante exato** 33,333333 = 100,000000 —
sem sobras.

### 5.2 JCP com imposto retido (valores lidos do extrato)

Bruto 100,00; imposto retido 15,00 (informado, não calculado); caixa **+85,00**,
categoria de rendimento **−100,00**, categoria de imposto **+15,00** → soma 0.

### 5.3 CDB (lote), resgate total

Aplicação 1 000,00 (lote L1). Resgate: bruto 1 062,50 e imposto retido 10,00
**conforme o extrato**; líquido 1 052,50. Caixa **+1 052,50**; carteira **−1 000,00**
(principal do lote, informado); rendimento **−62,50**; imposto **+10,00** → soma 0.
O sistema não calculou 62,50: verificou `bruto − encargos = líquido` e
`líquido = principal + rendimento − imposto`.

### 5.4 Tesouro, fracionário

0,37 de título a 3 512,40 (preço lido da nota): bruto 1 299,588 → arredondado a
1 299,59 para o ledger (regra de arredondamento por moeda, [ADR-0013](../decisions/ADR-0013-decimal-money.md)); a
quantidade mantém 12 casas.

## 6. Integridade

- **Imutabilidade:** operações nunca são editadas nem apagadas. Anular exige motivo
  e cancela a transação do ledger ligada.
- **Reprodução determinística:** operações ordenadas por `tradeDate`, depois por
  `recordedAt`, depois por id.
- **Cascata de anulação:** só se pode anular ou inserir uma operação anterior a uma
  venda/amortização do mesmo ativo depois de anular essas (do mais recente para o
  mais antigo), para o preço médio já usado não mudar retroativamente.
- **Sem posição vendida:** venda acima da posição é recusada.
- **Concorrência:** operações da mesma (carteira, ativo) serializam-se com bloqueio
  na linha de `Holding`; a escrita no sub-razão e no ledger é **uma só transação**
  (mesmo padrão de contas/cartões e orçamentos).
- **Reconciliação:** Σ custo das posições abertas = saldo da conta da carteira, por
  moeda; divergência → item na Financial Inbox. Nada é corrigido automaticamente.
- **Isolamento:** `householdId` em todas as tabelas e consultas; testes negativos
  obrigatórios; o ativo e a carteira de uma operação têm de ser do mesmo household
  e da mesma moeda.
- **Auditoria:** cada operação e cada anulação na mesma transação do facto.
- **Moedas:** carteira, ativo e operação na mesma moeda; nunca somar moedas.

## 7. Impacto no código existente (a tratar na implementação)

| Área | Alteração necessária | Risco |
| --- | --- | --- |
| `AccountsService.listWithBalances/totalsByCurrency`, dashboard, `reports/balances` | Excluir contas `INVESTMENT` dos saldos de caixa; expor «investimentos a custo» à parte | Regressão em saldos — testes de integração dedicados |
| `LedgerService` | Recusar `EXPENSE`/`INCOME` manuais em contas `INVESTMENT`; só `investments` posta aí | Baixo |
| Formulários de transação, importação, recorrências | Não oferecer contas `INVESTMENT` | Baixo |
| Relatórios e orçamentos | Nenhuma por omissão (lista branca); `INVESTMENT_RESULT` ligado depois, de propósito (D4) | Baixo |
| Categorias | Categorias de sistema (rendimento, imposto, custo de investimento) por household (D8) | Médio — toca no modelo |
| Catálogo de módulos / roadmap | Registar `investments` e o Gate (D1) | Documental |

## 8. Plano de implementação incremental (depois de aprovado)

PRs pequenos, cada um com testes de integração PostgreSQL e isolamento entre households.

1. **Cadastro** (sem dinheiro): `Portfolio` e `Asset`, API e ecrãs de carteiras/ativos, arquivo/reativação, auditoria. **Sem alteração ao ledger nem enums** — é o primeiro incremento seguro assim que o Gate e o princípio do ADR forem aprovados.
2. **Compra e venda por quantidade** (ações, FIIs, ETFs, Tesouro, fundos): `INVESTMENT` e `Holding`, posição derivada, preço médio, ligação ao caixa (`TRANSFER`), anulação.
3. **Rendimentos, encargos e impostos** (`INVESTMENT_RESULT`, categorias de sistema, amortização).
4. **Renda fixa por lote** (CDB/LCI/LCA): aplicação, resgate com principal informado, saldo informado com proveniência.
5. **Reconciliação e património**: verificação custo × ledger, Inbox, linha «investimentos a custo» no dashboard.

Depois, por decisão própria de cada uma: eventos corporativos, importação (corretoras,
CSV, notas), avaliações/cotações com proveniência, apuração fiscal, benchmarks,
metas, simulações.

## 9. Testes planeados (PostgreSQL real, bases descartáveis)

- Cálculo: preço médio com encargos, venda parcial/total sem resíduo, amortização,
  fracionário, ordem das operações, reprodução idempotente.
- Ledger: aporte não aparece em receitas, despesas nem orçamentos; venda e
  rendimentos somam zero por moeda; saldo da conta = custo das posições.
- Isolamento: outro household não vê nem opera carteiras, ativos, operações;
  não liga ativo/conta alheios.
- Integridade: venda acima da posição recusada; operações concorrentes sobre o mesmo
  ativo; rollback atómico sub-razão + ledger; anulação em cascata; histórico
  preservado.
- Regressão: saldos, dashboard e relatórios existentes inalterados com contas de
  investimento presentes.
- Migrations sobre base com histórico (checksums antes/depois, como na 0.3.0).

## 10. Rascunho de Gate (para decisão do proprietário — **não aprovado**)

| Campo | Conteúdo |
| --- | --- |
| **Objetivo** | Registar carteiras, ativos e operações manuais de investimento em BRL, com custo e posição exatos, ligados ao caixa sem distorcer receitas, despesas nem orçamentos |
| **Escopo** | Módulo `investments`; carteiras, ativos, operações (compra, venda, rendimentos, amortização, encargos, impostos retidos); posição e preço médio; reconciliação com o ledger; ecrãs |
| **Não-objetivos** | Cotações automáticas, importação de corretoras/B3, apuração fiscal, rentabilidade percentual, benchmarks, simuladores, IA, execução de ordens, moeda estrangeira, cripto |
| **Entrada** | Gates 3 e 4 com relatório de aprovação; ADR-0015 aceite; roadmap e catálogo de módulos atualizados |
| **Aprovação** | Testes de isolamento e de ledger (secção 9) a passar; invariante de reconciliação verificada; nenhuma regressão nos relatórios existentes |
| **Testes** | Unitários, integração PostgreSQL, smoke HTTP com dois households, verificação em browser |
| **Evidência** | Relatório de testes e cenários reproduzíveis com dados fictícios |
| **Rollback** | Desativar o módulo preservando operações e ledger; migrations compatíveis |
| **Decisão do proprietário** | D1–D10 do ADR-0015 |

## 11. Perguntas abertas

1. Os rendimentos e resultados realizados contam como receita nos relatórios (D4)?
2. Valor mínimo de fracionário e regras de arredondamento por classe: validar com notas de negociação reais.
3. Formatos reais de extrato/nota de corretagem e do Tesouro Direto: só se podem desenhar importadores com amostras fornecidas pelo proprietário (anonimizadas).
4. Visibilidade das carteiras por pessoa (D10).
