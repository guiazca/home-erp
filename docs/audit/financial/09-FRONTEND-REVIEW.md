# 09 — Revisão do frontend

Referência: `origin/main` em `0f8d6547`. Caminhos relativos a `apps/web/src/`, salvo indicação.
Identificadores `FIN-nnn` em [15-ISSUES-BACKLOG.md](15-ISSUES-BACKLOG.md). **Nada foi verificado
num browser**; a única verificação por execução foi um teste de componente em jsdom (FIN-046).

## 1. Dinheiro no cliente

- Os montantes circulam como texto de ponta a ponta. `lib/amount.ts:76-115` recusa leituras ambíguas
  em vez de adivinhar; `:146-152` não reescreve valores guardados; a comparação usa `BigInt`
  (`:186-202`).
- `formatMoney` formata a string exata (`lib/format.ts:52-64`), com testes para moedas de 0 e 3 casas
  e para negativos.
- Não há `parseFloat`, `toFixed` nem soma de montantes no cliente. `Number()` sobre dinheiro aparece
  só para a escala de gráficos e a largura de barras (`BudgetPage.tsx:155`,
  `MonthlyTrendChart.tsx:29,64-70`, `BalanceTrendChart.tsx:27,51-53`, `UtilitiesPage.tsx:229,335`).
- A pré-visualização das prestações é calculada no cliente em unidades mínimas inteiras; o servidor
  faz a divisão que conta. Pode diferir um cêntimo na apresentação (dúvida de produto).
- Defeitos: a pré-visualização da importação mostra «€» numa conta noutra moeda (FIN-052); a
  pré-visualização do fim de uma recorrência não envia a moeda (FIN-051).

## 2. Datas

- «Hoje» e «mês corrente» vêm do fuso do household (`lib/format.ts:164-182`, definido em
  `App.tsx:208`); a aritmética de calendário é feita em UTC (`lib/calendar.ts:65-90`). Não há
  `new Date('AAAA-MM-DD')` nem `toISOString().slice(0,10)` sobre a hora local.
- Defeito: três sítios cortam um instante como data UTC e podem mostrar o dia errado perto da
  meia-noite; algumas datas aparecem em ISO cru (FIN-054).

## 3. Regras de negócio no frontend

Não foi encontrada nenhuma regra financeira decidida no cliente. `canWrite` está documentado como
apresentação apenas (`lib/permissions.ts:1-7`) e o servidor repete todas as verificações. As
validações do cliente (motivo obrigatório, `from ≤ to`, padrão com três caracteres, montante até ao
elegível) são conveniências que o backend também impõe. A regra do `AGENTS.md` («nunca escrever
regras de negócio no frontend, nem decidir autorização no frontend») é cumprida.

## 4. Robustez e tratamento de erros

| Problema | Issue | Evidência |
| --- | --- | --- |
| O formulário de recorrências chama `toApiDecimal` durante o render; um valor a meio da escrita (`45,`) lança uma exceção e, sem `ErrorBoundary` nem `errorElement`, a aplicação inteira é substituída | FIN-046 (P1) | EXECUÇÃO (jsdom) |
| `translateError` troca a mensagem do servidor por uma genérica nos formulários de movimento | FIN-047 (P2) | ESTÁTICA |
| Falhas de rede sem mensagem em vários formulários | FIN-048 (P2) | ESTÁTICA |
| Compra a prestações sem chave de idempotência e sem tratamento de resultado incerto | FIN-002 (P1) | EXECUÇÃO (backend) |
| Filtro de moeda do calendário envia códigos incompletos e o ecrã pisca em erro | FIN-053 | ESTÁTICA |
| Ações terminais sem confirmação; botões ativos durante o pedido | FIN-056 | ESTÁTICA |
| Importação de benefícios reconfirmável depois de resultado incerto | FIN-057 | RISCO |

Onde a idempotência existe, está bem tratada: `TransferForm.tsx:74` renova a chave só em 4xx,
`CardPaymentForm.tsx:112` distingue o 409 pelo código, `FiscalObligationsPanel.tsx:57` usa uma chave
determinística, e a importação de extratos bloqueia depois de um resultado incerto
(`modules/finance/pages/ImportPage.tsx:486-490`).

## 5. Estado e cache: mutação → chaves invalidadas

`staleTime` de 30 s e sem `refetchOnWindowFocus`: uma consulta não invalidada só se atualiza quando o
componente volta a montar depois desse tempo. Um painel que fica montado no mesmo ecrã não se
atualiza. Esta tabela sustenta FIN-049. As faltas mais certas estão a negrito; as restantes
baseiam-se no que cada consulta lê e não foram confirmadas no backend mutação a mutação.

| Mutação | Onde | Chaves invalidadas | Chaves em falta |
| --- | --- | --- | --- |
| Despesa, receita, transferência, prestações | `TransactionsPage.tsx:138-146` | `transactions`, `accounts`, `dashboard`, `cards`, `budget` | `statements`, `unassigned`, `calendar`, `report-monthly`, `report-annual`, `report-balances`, `inbox`, `inbox-counts`, `benefit-cards` |
| Anular, corrigir | `TransactionsPage.tsx:131,206-216` | as anteriores e `statements`, `calendar`, `report-monthly`, `report-balances`, `bill-settlement`, `contract-audit`, `inbox` | `report-annual`, `inbox-counts`, `refunds`, `recurring`, `benefit-*` |
| Recategorizar | `TransactionsPage.tsx:109-111` | `transactions`, `dashboard`, `budget` | `report-monthly`, `report-annual` |
| Pagamento de cartão | `CardPaymentForm.tsx:96` | `statements`, `cards`, `accounts`, `dashboard`, `transactions`, `calendar`, `report-balances`, `budget` | `report-monthly`, `inbox`, `inbox-counts`, `transfer-candidates` |
| Estorno, atribuir movimento | `CardTools.tsx:29-46` | `statements`, `unassigned`, `cards`, `accounts`, `dashboard`, `transactions`, `calendar`, `report-monthly`, `budget` | `refunds`, `report-annual`, `report-balances` |
| Ligar ou desligar reembolso | `RefundPanel.tsx:24` | `refunds`, `refund-candidates`, `transactions`, `dashboard`, `report-monthly`, `report-annual`, `budget` | `contract-audit`, `bill-settlement` |
| Emparelhar | `TransferPairingPage.tsx:51-64` | `transfer-candidates`, `transactions`, `accounts`, `dashboard`, `report-monthly`, `report-balances`, `cards`, `statements`, `calendar`, `budget` | `report-annual`, `inbox` |
| Câmbio | `RatesPage.tsx:69-70` | `exchange-rates`, `report-monthly` | `report-annual`, `dashboard` |
| Limite de orçamento | `BudgetPage` | `budget`, `dashboard` | — |
| Regra recorrente | `RecurringPage` | `recurring`, `dashboard`, `inbox-counts`, `budget` | `calendar`, `inbox` |
| Descartar cobrança | `DiscardCharge` | `recurring`, `calendar`, `dashboard`, `budget`, `inbox`, `inbox-counts` | — |
| Evento manual, ocorrência, **ligar cobrança a movimento** | `CalendarPage.tsx:308-311` | `calendar` | **`recurring`, `dashboard`, `inbox`, `inbox-counts`, `budget`** |
| Nova fatura de fornecedor | `UtilitiesPage.tsx:248-250` | `bill-history`, `bill-list`, `bill-consumption` | `calendar`, `dashboard`, `contract-bills`, `contract-audit`, `inbox`, `inbox-counts` |
| Ajuste de fatura | `BillSettlement.tsx:30` | `bill-settlement`, `contract-audit`, `bill-history`, `bill-list`, `calendar`, `inbox`, `inbox-counts`, `budget` | — |
| **Ligar ou desligar pagamento a fatura**, gravar conferência, contrato, fornecedor | `ContractsPage.tsx:31-48` | `contracts`, `providers`, `contract-bills`, `contract-audit`, `contract-history`, `provider-history`, `inbox`, `inbox-counts`, `budget` | **`bill-settlement`, `bill-list`, `bill-history`**, `calendar`, `dashboard`, `recurring` |
| Ações da inbox | `InboxPage.tsx:174-177` | `inbox`, `inbox-counts` | — |
| Conta | `AccountsPage` | `accounts`, `dashboard` | `report-balances` |
| Cartão | `CardsPage`, `CardActions` | `cards`, `accounts`, `dashboard` | — |
| Cartão de benefício (todas) | `BenefitCardsPage.tsx:41-60` | `benefit-*`, `accounts`, `dashboard`, `transactions`, `categories`, `calendar`, `budget` | `report-monthly`, `contract-audit` |
| Importação de extrato | `ImportPage.tsx:275-318` | `cards`, `statements`, `calendar`, `transactions`, `accounts`, `dashboard`, `budget`, `imports` | `report-*`, `inbox`, `inbox-counts`, `transfer-candidates`, `refunds`, `unassigned`, `recurring` |
| **Aprovar documento (cria despesa)** | `DocumentInboxPage.tsx:103-106` | `document-inbox`, `transactions` | **`accounts`, `cards`, `statements`, `dashboard`, `budget`**, `calendar`, `report-*` |
| Criar categoria na importação | `ImportCategoryForm.tsx:58` | `categories` | `categories-flat` (outra chave para o mesmo endpoint) |

Dois casos têm efeito no mesmo ecrã: ligar um débito a uma fatura não atualiza o painel de
liquidação logo abaixo, e aprovar um documento deixa saldos e dashboard com o valor anterior. Nenhum
dado gravado fica errado; o que fica errado é o número mostrado, até 30 s ou até sair e voltar.

## 6. Contratos com a API

Método, rota e corpo de todas as chamadas de `modules/finance` foram comparados com os DTO do
backend: não foi encontrada rota inexistente, campo que `forbidNonWhitelisted` recuse, nem enum
divergente. As respostas só foram comparadas campo a campo para a lista de movimentos, a
pré-visualização de importação e dois campos de benefícios. Os tipos são escritos à mão (FIN-058).
O ecrã de emparelhamento afirma que não existe desemparelhamento, e a API tem essa rota (FIN-050).

Rotas do backend sem uso no web: `POST /finance/transfers/:id/unpair`, `PATCH /finance/categories/:id`,
`PATCH /finance/transactions/:id/responsible`, `POST /finance/recurring/:id/generate`,
`POST /finance/bills/:id/analyse`, `GET /finance/reports/export/transactions.json`,
`GET /finance/accounts/totals`, `GET /finance/cards/statements/:statementId`, `GET /finance/budgets`,
`POST /finance/documents/inbox/qr`, e a edição de regras de categorização. Algumas podem servir o MCP
ou a CLI; não foi verificado.

## 7. Usabilidade e acessibilidade

- `DecimalInput` mostra o número entendido quando lê separadores de milhares; a paginação é explícita
  e não trunca em silêncio; a importação explica cada linha não importada.
- Pormenores: tabela de projeção sem legenda nem `scope`; uma ligação recarrega a aplicação; a
  correção mostra a categoria sem o caminho (FIN-059). Texto e moedas fixos fora do catálogo
  (FIN-055).
- A acessibilidade não foi auditada com ferramenta nem com leitor de ecrã.

## 8. Testes do frontend

1430 testes passam. Os 131 ficheiros de componente usam `mockApi`, com respostas escritas à mão:
verificam o que o ecrã envia, não o contrato. Todos usam `fireEvent.change` com valores completos;
nenhum escreve tecla a tecla, e por isso FIN-046 passa. 579 asserções usam verificadores fracos
(`toBeDefined`, `toBeTruthy` e semelhantes). Os 256 testes E2E não foram executados; pela leitura,
exercitam o ecrã real, mas preparam parte dos dados por chamadas diretas à API (71 ocorrências) e não
cobrem pagamento de fatura de cartão nem ligação de reembolsos.

## 9. Apreciação

O tratamento de dinheiro e de datas no cliente é exemplar e não há regras de negócio fora do
servidor. O que baixa a nota é a robustez: um erro de render derruba a aplicação, as mensagens do
servidor perdem-se nos formulários mais usados, e a invalidação de cache é mantida ecrã a ecrã.

**Nota: 6,5 em 10.**
