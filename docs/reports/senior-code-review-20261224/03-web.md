# Revisão sénior — dia 3: frontend web (`apps/web`) e `packages/i18n`

Data da revisão: 24/12/2026 (execução do dia 3, antecipada pelo proprietário; o calendário escrito no roteiro dizia 26/12).
Commit revisto: `origin/main` em `8c52a256` (`feat(video-downloads): add domain rules for source URLs, file names, jobs and formats (#597)`). O branch de documentação está em `33697ae2`, atrás da `main`; o código foi lido numa worktree só de leitura de `origin/main`.
Âmbito: `apps/web/src` (páginas, componentes, estado, cliente da API, formulários, erros, carregamento, acessibilidade, stories, testes unitários e de componentes), `apps/web` configuração e `packages/i18n` (catálogo pt-PT, índice, pacote). **Fora do âmbito:** as specs E2E em `apps/web/e2e/` (ficam para o dia 4).
Método: 426 ficheiros de código, testes, stories, estilos e catálogo em 16 lotes, cada um lido por inteiro por um subagente de leitura (a regra era no máximo dois em paralelo, ver «Limitações do método»); 28 documentos de regras (ADR, padrão de engenharia, invariantes, estado atual, design system, skill de revisão) lidos por inteiro por outro subagente. A sessão principal releu no código as linhas dos dez achados altos. **Nenhum código, teste ou configuração foi alterado. A suite de testes não foi executada. Nada foi visto no browser.**

## Resumo

Nenhum achado crítico. **Dez achados altos**, todos confirmados por leitura da sessão principal nas linhas indicadas. Sobretudo: erros engolidos ou mostrados em bruto, datas que saem um dia antes em fusos a oeste de UTC, estado de edição que passa de um mês ou de um evento para outro, e regras financeiras no cliente (contra AGENTS.md, «Nunca»).

Total: **295 achados** — 0 críticos, 10 altos, 97 médios, 188 baixos. Por lote: ver a tabela da secção «Lotes e cobertura».

### Achados altos

- **WEB-02-01** — `apps/web/src/lib/format.ts` L66-80. `formatDate` e `formatDateShort` criam a data com `Date.UTC` mas formatam sem `timeZone: 'UTC'`; em fusos a oeste de UTC a data sai um dia antes (ex.: taxa de câmbio de 30/06/2026 aparece como 29 jun. em America/Sao_Paulo). Outros ecrãs que usam estas funções herdam o erro. Recomendação: `timeZone: 'UTC'` nas duas funções, com teste de regressão que fixe um fuso negativo antes da correção.
- **WEB-03-01** — `modules/finance/pages/BudgetPage.tsx` L266-267, L232-242. `LineCard` tem a chave `line.categoryId` sem o mês; com o mês seguinte em cache, o estado de edição mantém o limite do mês anterior e pode gravar um valor errado no mês atual. Recomendação: incluir o mês na `key` ou repor `value` e `storedLimit` ao abrir a edição.
- **WEB-03-02** — `modules/finance/pages/BenefitCardsPage.tsx` L823, L852, L954-989. Quota do cartão, validação de saldo, filtro de contas elegíveis e aritmética decimal própria no cliente, contra AGENTS.md («Escrever regras de negócio no frontend»: nunca) e o ADR-0017. Recomendação: a API calcula e devolve a quota e o aviso; o cliente só apresenta.
- **WEB-04-01** — `modules/finance/pages/CalendarPage.tsx` L80-83, L153-163. `<EventDetail>` sem `key`: o estado local (confirmação de remoção, data de «Mover», movimento escolhido em `MatchCharge`) sobrevive à troca de evento. Um clique a mais pode apagar ou mover o evento errado. Recomendação: `key={selected.id}`, e teste de troca de evento.
- **WEB-06-01** — `modules/finance/pages/FiscalObligationsPanel.tsx` L39, L57, L78-81. O estado «Adicionado ao calendário» indexa-se só pelo id da obrigação; ao mudar o ano, as datas são repostas mas o estado não, e a linha mostra «Adicionado» para um evento que não existe no novo ano. Recomendação: indexar por id e ano, ou limpar no `onChange` do ano.
- **WEB-06-02** — `modules/finance/pages/DocumentInboxPage.tsx` L97, L108-112. Aprovar um documento envia `currency` com o valor por omissão `'EUR'`, mesmo quando a conta ou o cartão escolhido está noutra moeda (ao contrário de `ExpenseForm`, que deriva a moeda do destino). Recomendação: derivar a moeda do destino, ou validar no servidor e mostrar o erro.
- **WEB-07-01** — `RatesPage.tsx` L75, `RecurringPage.tsx` L62 e L360, `InvestmentsPage.tsx` L54 (e os usos em L192, L252, L451, L528). Só `ApiError` é tratado; um `NetworkError` (classe distinta em `lib/api.ts`) não mostra nada, e o utilizador pode supor que o registo ficou guardado. Recomendação: tratar `NetworkError` no mesmo ramo, com mensagem do catálogo.
- **WEB-08-01** — `modules/finance/pages/TransactionsPage.tsx` L107-114. A mutação `createRule` não tem `onError` e `createRule.error` nunca é lido: se o servidor recusa a regra ou a ligação falha, o painel de proposta fica aberto sem mensagem. Recomendação: `ErrorAlert` junto ao painel e manter o painel aberto.
- **WEB-10-01** — `modules/finance/pages/import-confirmation.ts` L33-37. O `await fetchStatus(...)` dentro do ciclo de confirmação não tem try/catch; um erro de rede a meio de uma confirmação grande propaga-se em cru, sem o `IMPORT_CONFIRMATION_INTERRUPTED` que o comentário das L18-22 promete, e a pessoa pode repetir a importação. Impacto em dinheiro plausível, não reproduzido. Recomendação: converter qualquer falha do pedido de estado no 504 de interrupção, com teste de regressão antes da correção.
- **WEB-13-01** — `platform/pages/LoginPage.tsx` L67, L91, L99. Os erros de autenticação e de pré-visualização do convite mostram `problem.detail ?? problem.title` do servidor, em vez do `messageCode` do catálogo e de `problemMessage`. Viola ADR-0036 §3 e as regras de i18n e de erros resumidas no lote 00 (regras 7 e 8). Testes `LoginPage.test.tsx` L37 e `LoginPage-invite.test.tsx` L68 e L189 fixam o comportamento errado.

### Médios e baixos (resumo por tema)

- **Erros mostrados em bruto ou fora do catálogo** (ADR-0036; `problemMessage`): WEB-08-04 (erros com `detail` cru, a contornar o catálogo), WEB-11-01 (`import-outcome.tsx` L64 mostra `e.message` do servidor), lote 14 (`backup-display.ts` e `UsersSettingsPage`), WEB-13-01 (acima).
- **Erros engolidos ou tratados só para `ApiError`**: WEB-07-01 (acima), lote 14 (`UsersSettingsPage`, erros não-`ApiError` engolidos).
- **Textos fixos fora do catálogo**: lote 14 («Voltar», «Lido como»), WEB-15-01 (frases partidas em fragmentos concatenados no catálogo, ADR-0036 §1 e regra 9), WEB-16-01 (idem, no código que monta frases com duas chamadas a `t()`).
- **Dinheiro e moedas**: WEB-05-06 (candidatos a débito filtrados no cliente sobre páginas de moedas mistas), WEB-01-02 (leitura de «1.500» como 1500 em EUR sem pergunta; decisão D5 pendente, plausível), WEB-06-02 (acima), WEB-04-07 (seletor de conta de pagamento do cartão sem filtro de moeda, plausível).
- **Estado de formulários e dados perdidos**: WEB-05-01 (correção de despesa sem aviso de alterações não guardadas para data, categoria e estabelecimento), WEB-05-02 (fidelização fora do aviso no contrato), WEB-15-03 (`useIsDirty` nunca renova a linha de base), WEB-11-03 (botão de importar ativo após resultado incerto), WEB-06-24 («Recomeçar» descarta a pré-visualização sem confirmação), lote 14 (botão «Voltar» ativo durante `busy` em `ConfirmDialog`).
- **Estados de carregamento, vazio e erro em falta**: WEB-05-05 (histórico de contrato sem estados de carregamento e vazio).
- **Cliente da API e contratos**: WEB-01-01 (cliente da API escrito à mão contra o ADR-0008, confirmado).
- **Testes**: WEB-01-03 (testes de manutenção e de retry que passam sem verificar o comportamento, com TODO no teste), WEB-08-07 (eliminação de regra sem teste), lote 10 (testes de componentes que não exercitam o que dizem testar; achados dependentes marcados «plausível»), WEB-06-27 (troca de ano não testada), WEB-11-03 (teste que não verifica o que diz). A suite **não foi executada**; a qualidade foi avaliada por leitura.
- **Acessibilidade**: lote 12 (WCAG 2.5.3 no checkbox de `separate-movement.tsx`, confirmado; foco invisível no input de avatar, plausível), WEB-04-22 (tabelas sem legenda acessível, confirmado).
- **Calendário e fiscal**: demais achados em `CalendarPage` (lote 04) e `FiscalObligationsPanel` (lote 06), ver anexo.
- **Documentação e regras**: ver «Contradições e pendências nas regras» abaixo.

## Pontos de dias anteriores

- **FIN-29** (calendário mostra «Realizado» que a API nunca preenche): **não se confirma** no lote 04. Esse lote verifica que a API preenche `realized` com os movimentos PAID. Fica como divergência com o dia 1b a esclarecer; o achado do dia 1b não foi alterado aqui.
- **FIN-93** (formulário de despesa envia o valor original, contra o ADR-0047): **não confirmado como defeito**. O lote 12 mostra que o teste fixa o envio de `originalAmount`, mas o ADR-0047 §2 prevê estes campos como opcionais; o lote 06 classificou o desvio como plausível. Fica em aberto.
- **IMP-R01** (pré-visualização relida com erros falsos): não visto nos ficheiros do lote web; o efeito no ecrã não foi verificado.
- **IMP-R04** (linhas de prováveis duplicadas): não visto nos ficheiros do lote web; não verificado.
- **Aprovação/rejeição de documentos da pilha QR** (dia 1b, FIN-30): o lote 06 viu `DocumentInboxPage` e encontrou WEB-06-02; a atomicidade no servidor não é do âmbito deste dia.

## Contradições e pendências nas regras (documentos)

Extraídas do lote 00 (resumo de 26 regras, com 8 contradições e 9 pendências, feito a partir dos 28 documentos lidos por inteiro). Relevantes para a manutenção:

- **WCAG**: ADR-0043 diz WCAG 2.1; o design system (`03-acessibilidade-e-testes.md`) diz 2.2. Decidir uma versão.
- **Storybook no CI**: ADR-0043 e `08-reconciliacao-pos-19-12.md` dizem uma coisa; `05-plano-de-implementacao.md` (L25) diz outra.
- **Trabalho aceite mas por fazer**: ADR-0008 (cliente gerado), ADR-0036 (textos e códigos de erro, em particular o §3 que os ecrãs de autenticação não cumprem), ADR-0054 (estado em multi-aplicações) e ADR-0044 (revisão de 23/12, com trabalho por fazer). Um ADR aceite sem código é uma divergência a registar, não um defeito de código.

## Limitações do método (declaradas)

- **Concorrência**: a regra era no máximo dois subagentes em paralelo. A sessão principal lançou alguns lotes antes de os anteriores terminarem, e em alguns momentos houve até quatro a correr. Não afeta os resultados (cada lote tem o seu ficheiro e a sua lista), mas o controlo das rondas falhou e fica registado.
- **Subagentes criaram sugestões de tarefa por engano**: três lotes (02, 09 e 16) criaram sugestões de tarefa (uma de correção de fuso, uma «placeholder», uma de revisão), apesar de a tarefa o proibir. Foram retiradas com `dismiss_task` logo que detetadas; nenhuma foi iniciada.
- **Verificação**: os dez altos foram relidos na sessão principal. Médios e baixos são os que cada subagente marcou como «confirmado» (viu a prova no código) ou «plausível» (depende de código fora do lote ou de comportamento não verificado). Os plausíveis não foram revistos um a um.
- **Testes**: lidos por inteiro, mas não executados. Não se afirma que algum teste passa ou falha.
- **Browser**: nada foi visto no browser; achados de aparência ou de foco são de leitura de código.
- **Stories e estilos**: `styles.css` (26 KB) e as stories foram lidos; a adequação visual não foi avaliada.
- **Fora do âmbito**: E2E (dia 4); `apps/web/e2e/`.

## Lotes e cobertura

| Lote | Ficheiros | Lidos por inteiro | Achados (alto / médio / baixo) | Ficheiro de achados |
| --- | --- | --- | --- | --- |
| 01 |       31 |       31 de       31 | 0 / 3 / 12 | anexo, lote 01 |
| 02 |       28 |       28 de       28 | 1 / 6 / 13 | anexo, lote 02 |
| 03 |       13 |       13 de       13 | 2 / 8 / 10 | anexo, lote 03 |
| 04 |       14 |       14 de       14 | 1 / 11 / 11 | anexo, lote 04 |
| 05 |       10 |       10 de       10 | 0 / 7 / 11 | anexo, lote 05 |
| 06 |       19 |       19 de       19 | 2 / 8 / 18 | anexo, lote 06 |
| 07 |       14 |       14 de       14 | 1 / 8 / 13 | anexo, lote 07 |
| 08 |       12 |       12 de       12 | 1 / 6 / 17 | anexo, lote 08 |
| 09 |       22 |       22 de       22 | 0 / 6 / 15 | anexo, lote 09 |
| 10 |       26 |       26 de       26 | 1 / 8 / 8 | anexo, lote 10 |
| 11 |       22 |       22 de       22 | 0 / 4 / 6 | anexo, lote 11 |
| 12 |       38 |       38 de       38 | 0 / 2 / 15 | anexo, lote 12 |
| 13 |       24 |       24 de       24 | 1 / 8 / 9 | anexo, lote 13 |
| 14 |       42 |       42 de       42 | 0 / 4 / 12 | anexo, lote 14 |
| 15 |       60 |       60 de       60 | 0 / 5 / 8 | anexo, lote 15 |
| 16 |       51 |       51 de       51 | 0 / 3 / 10 | anexo, lote 16 |
| 00 (documentos) | 28 | 28 de 28 | — (26 regras extraídas) | resumido na secção «Contradições e pendências nas regras» |

Totais: 295 achados (0 críticos, 10 altos, 97 médios, 188 baixos). 426 ficheiros de código, testes, stories, estilos e catálogo, mais 28 documentos; **426 de 426 lidos por inteiro**, 28 de 28 documentos lidos por inteiro. Não lidos: nenhum.

## Cobertura por ficheiro

Lista de trabalho: `git ls-tree -r origin/main -- apps/web packages/i18n`, excluindo `apps/web/e2e/` (dia 4), binários e `node_modules`/`dist`. Estado de cada ficheiro: lido por inteiro pelo subagente do lote indicado.

### Lote 01
- `apps/web/.storybook/docs-container.tsx` — lido por inteiro
- `apps/web/.storybook/main.ts` — lido por inteiro
- `apps/web/.storybook/preview.tsx` — lido por inteiro
- `apps/web/.storybook/storybook.lock` — lido por inteiro
- `apps/web/index.html` — lido por inteiro
- `apps/web/package.json` — lido por inteiro
- `apps/web/public/config.js` — lido por inteiro
- `apps/web/scripts/keyboard-focus-webkit.mjs` — lido por inteiro
- `apps/web/src/App-routes.test.tsx` — lido por inteiro
- `apps/web/src/App.test.tsx` — lido por inteiro
- `apps/web/src/App.tsx` — lido por inteiro
- `apps/web/src/i18n.ts` — lido por inteiro
- `apps/web/src/lib/StatusBadge.test.tsx` — lido por inteiro
- `apps/web/src/lib/StatusBadge.tsx` — lido por inteiro
- `apps/web/src/lib/amount-decimal-point.test.ts` — lido por inteiro
- `apps/web/src/lib/amount.test.ts` — lido por inteiro
- `apps/web/src/lib/amount.ts` — lido por inteiro
- `apps/web/src/lib/api.test.ts` — lido por inteiro
- `apps/web/src/lib/api.ts` — lido por inteiro
- `apps/web/src/lib/benefits.ts` — lido por inteiro
- `apps/web/src/lib/calendar.test.ts` — lido por inteiro
- `apps/web/src/lib/calendar.ts` — lido por inteiro
- `apps/web/src/lib/catalog-record.test.ts` — lido por inteiro
- `apps/web/src/lib/catalog-record.ts` — lido por inteiro
- `apps/web/src/lib/contracts.test.ts` — lido por inteiro
- `apps/web/src/lib/contracts.ts` — lido por inteiro
- `apps/web/src/lib/field-errors.test.ts` — lido por inteiro
- `apps/web/src/lib/field-errors.ts` — lido por inteiro
- `apps/web/src/lib/focus-error.test.tsx` — lido por inteiro
- `apps/web/src/lib/focus-error.ts` — lido por inteiro
- `apps/web/src/lib/format.test.ts` — lido por inteiro

### Lote 02
- `apps/web/src/lib/format.ts` — lido por inteiro
- `apps/web/src/lib/idempotency.test.ts` — lido por inteiro
- `apps/web/src/lib/idempotency.ts` — lido por inteiro
- `apps/web/src/lib/installation.test.ts` — lido por inteiro
- `apps/web/src/lib/installation.ts` — lido por inteiro
- `apps/web/src/lib/investments.test.ts` — lido por inteiro
- `apps/web/src/lib/investments.ts` — lido por inteiro
- `apps/web/src/lib/people.test.tsx` — lido por inteiro
- `apps/web/src/lib/people.tsx` — lido por inteiro
- `apps/web/src/lib/permissions.ts` — lido por inteiro
- `apps/web/src/lib/problem-text.test.ts` — lido por inteiro
- `apps/web/src/lib/problem-text.ts` — lido por inteiro
- `apps/web/src/lib/refunds.ts` — lido por inteiro
- `apps/web/src/lib/today.test.ts` — lido por inteiro
- `apps/web/src/lib/use-cursor-paging.test.tsx` — lido por inteiro
- `apps/web/src/lib/use-cursor-paging.ts` — lido por inteiro
- `apps/web/src/main.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/AccountsPage-states.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/AccountsPage.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/AccountsPage.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/AnnualReportPage-details.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/AnnualReportPage.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/AnnualReportPage.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/BalanceTrendChart.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/BalanceTrendChart.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/BenefitCardsPage-actions.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/BenefitCardsPage-forms.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/BenefitCardsPage.test.tsx` — lido por inteiro

### Lote 03
- `apps/web/src/modules/finance/pages/BenefitCardsPage.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/BenefitImport.test.ts` — lido por inteiro
- `apps/web/src/modules/finance/pages/BenefitImport.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/BenefitImportConfirmation-lines.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/BenefitImportConfirmation.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/BenefitImportDone.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/BenefitImportFileStep.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/BenefitReport.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/BenefitReport.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/BillSettlement.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/BudgetPage.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/BudgetPage.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/CalendarPage-occurrences.test.tsx` — lido por inteiro

### Lote 04
- `apps/web/src/modules/finance/pages/CalendarPage.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/CalendarPage.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/CardActions.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/CardLineChoice.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/CardPaymentForm.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/CardTools.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/CardsPage.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/CardsPage.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/CategoryTable.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/CategoryTable.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/ConsumptionPanel.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/ConsumptionPanel.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/ContractPartiesAndPrice.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/ContractPriceChange.tsx` — lido por inteiro

### Lote 05
- `apps/web/src/modules/finance/pages/ContractTermsFields.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/ContractsPage-checks.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/ContractsPage-edit-state.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/ContractsPage-form-fields.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/ContractsPage-states.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/ContractsPage.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/ContractsPage.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/CorrectExpenseForm.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/CorrectExpenseForm.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/DashboardPage.test.tsx` — lido por inteiro

### Lote 06
- `apps/web/src/modules/finance/pages/DashboardPage.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/DiscardCharge.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/DocumentInboxPage-details.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/DocumentInboxPage.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/DocumentInboxPage.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/ExpenseForm.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/ExportPanel.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/FiscalObligationsPanel.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/FiscalObligationsPanel.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/FormShell.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/FormShell.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/ImportBatchLines.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/ImportCategoryForm.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/ImportFileSteps.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/ImportFileSteps.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/ImportHistory.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/ImportMappingForm.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/ImportPage.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/ImportPreviewSummary.tsx` — lido por inteiro

### Lote 07
- `apps/web/src/modules/finance/pages/InboxPage.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/InboxPage.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/IncomeForm.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/IncomeForm.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/InstallmentForm.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/InvestmentsPage.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/InvestmentsPage.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/LinkedMovementChoice.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/MonthlyTrendChart.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/RatesPage.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/RecurringPage-actions.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/RecurringPage.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/RefundCell.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/RefundPanel.test.tsx` — lido por inteiro

### Lote 08
- `apps/web/src/modules/finance/pages/RefundPanel.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/ReportPage.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/ReportPage.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/RulesPage-actions.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/RulesPage.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/StatementList.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/TransactionsPage.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/TransferForm.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/TransferForm.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/TransferPairingPage-details.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/TransferPairingPage.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/UtilitiesPage-forms.test.tsx` — lido por inteiro

### Lote 09
- `apps/web/src/modules/finance/pages/UtilitiesPage.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/accounts-read-only.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/amounts.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/api-error-states.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/benefit-cards-focus.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/benefit-cards-read-only.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/benefit-import-characterization.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/benefit-import-focus.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/benefit-import-model.test.ts` — lido por inteiro
- `apps/web/src/modules/finance/pages/benefit-import-model.ts` — lido por inteiro
- `apps/web/src/modules/finance/pages/benefit-import-stale.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/benefit-movements-paging.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/benefit-purchase-guards.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/benefit-redeclare.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/bill-payments-read-only.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/bill-settlement.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/budget-focus.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/budget-read-only.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/card-inline-focus.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/card-line-stale.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/card-stale-data.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/cards-read-only.test.tsx` — lido por inteiro

### Lote 10
- `apps/web/src/modules/finance/pages/cards.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/confirmations.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/consumption-panel.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/contract-draft.ts` — lido por inteiro
- `apps/web/src/modules/finance/pages/contract-form-characterization.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/contracts-focus.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/contracts-read-only.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/decisions.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/decode-statement.test.ts` — lido por inteiro
- `apps/web/src/modules/finance/pages/decode-statement.ts` — lido por inteiro
- `apps/web/src/modules/finance/pages/discard-read-only.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/formshell-focus.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/import-account-required.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/import-batch-lines-focus.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/import-card-inline-category.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/import-category-focus.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/import-category-kept.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/import-characterization.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/import-confirmation.test.ts` — lido por inteiro
- `apps/web/src/modules/finance/pages/import-confirmation.ts` — lido por inteiro
- `apps/web/src/modules/finance/pages/import-declaration.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/import-detection.test.ts` — lido por inteiro
- `apps/web/src/modules/finance/pages/import-detection.ts` — lido por inteiro
- `apps/web/src/modules/finance/pages/import-encoding.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/import-file-steps.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/import-focus.test.tsx` — lido por inteiro

### Lote 11
- `apps/web/src/modules/finance/pages/import-history.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/import-inline-category.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/import-link-manual.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/import-mapping.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/import-network-errors.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/import-ofx-pdf.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/import-outcome.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/import-outcomes.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/import-pairing-limit.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/import-read-only.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/import-redeclare.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/import-restart.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/inbox-read-only.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/investments-focus.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/investments-read-only.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/load-errors.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/misleading-states.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/pagination-charges-inbox.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/pagination-regression.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/paging-contracts-invites.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/preferred-currency.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/rates-entry.test.tsx` — lido por inteiro

### Lote 12
- `apps/web/src/modules/finance/pages/rates-paging.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/rates-read-only.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/recurring-end-date.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/recurring-focus.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/recurring-read-only.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/remaining-error-states.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/reportDates.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/rules-read-only.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/separate-movement.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/transactions-budget-invalidation.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/transactions-cancel.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/transactions-correct.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/transactions-direction.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/transactions-forms.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/transactions-installment-label.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/transactions-list.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/transactions-narrow.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/transactions-read-only.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/transfer-pairing-confirmation.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/transfer-pairing-focus.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/transfer-read-only.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/utilities-average-price-label.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/utilities-bill-payments.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/utilities-focus.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/utilities-history-paging.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/utilities-read-only.test.tsx` — lido por inteiro
- `apps/web/src/modules/finance/pages/utilities-variance.test.tsx` — lido por inteiro
- `apps/web/src/modules/game-deals/README.md` — lido por inteiro
- `apps/web/src/modules/mail/README.md` — lido por inteiro
- `apps/web/src/modules/price-tracking/README.md` — lido por inteiro
- `apps/web/src/modules/video-downloads/README.md` — lido por inteiro
- `apps/web/src/platform/modules/nav-groups.test.ts` — lido por inteiro
- `apps/web/src/platform/modules/nav-groups.ts` — lido por inteiro
- `apps/web/src/platform/modules/navigation.test.ts` — lido por inteiro
- `apps/web/src/platform/modules/navigation.ts` — lido por inteiro
- `apps/web/src/platform/pages/AccessSection.tsx` — lido por inteiro
- `apps/web/src/platform/pages/AvatarSection.test.tsx` — lido por inteiro
- `apps/web/src/platform/pages/AvatarSection.tsx` — lido por inteiro

### Lote 13
- `apps/web/src/platform/pages/BackupJobsHistory.tsx` — lido por inteiro
- `apps/web/src/platform/pages/BackupPage-states.test.tsx` — lido por inteiro
- `apps/web/src/platform/pages/BackupPage.test.tsx` — lido por inteiro
- `apps/web/src/platform/pages/BackupPage.tsx` — lido por inteiro
- `apps/web/src/platform/pages/BackupRestoreForm.tsx` — lido por inteiro
- `apps/web/src/platform/pages/BackupScheduleForm.tsx` — lido por inteiro
- `apps/web/src/platform/pages/BackupSetsTable.tsx` — lido por inteiro
- `apps/web/src/platform/pages/ChangePassword.test.tsx` — lido por inteiro
- `apps/web/src/platform/pages/ChangePassword.tsx` — lido por inteiro
- `apps/web/src/platform/pages/FamilyPage-people-invites.test.tsx` — lido por inteiro
- `apps/web/src/platform/pages/FamilyPage.test.tsx` — lido por inteiro
- `apps/web/src/platform/pages/FamilyPage.tsx` — lido por inteiro
- `apps/web/src/platform/pages/LoginPage-invite.test.tsx` — lido por inteiro
- `apps/web/src/platform/pages/LoginPage-password.test.tsx` — lido por inteiro
- `apps/web/src/platform/pages/LoginPage.test.tsx` — lido por inteiro
- `apps/web/src/platform/pages/LoginPage.tsx` — lido por inteiro
- `apps/web/src/platform/pages/OAuthConsentPage.test.tsx` — lido por inteiro
- `apps/web/src/platform/pages/OAuthConsentPage.tsx` — lido por inteiro
- `apps/web/src/platform/pages/ProfilePage.test.tsx` — lido por inteiro
- `apps/web/src/platform/pages/ProfilePage.tsx` — lido por inteiro
- `apps/web/src/platform/pages/ResetPasswordPage-states.test.tsx` — lido por inteiro
- `apps/web/src/platform/pages/ResetPasswordPage.test.tsx` — lido por inteiro
- `apps/web/src/platform/pages/ResetPasswordPage.tsx` — lido por inteiro
- `apps/web/src/platform/pages/UsersSettingsPage-failures.test.tsx` — lido por inteiro

### Lote 14
- `apps/web/src/platform/pages/UsersSettingsPage.test.tsx` — lido por inteiro
- `apps/web/src/platform/pages/UsersSettingsPage.tsx` — lido por inteiro
- `apps/web/src/platform/pages/access-read-only.test.tsx` — lido por inteiro
- `apps/web/src/platform/pages/access.test.tsx` — lido por inteiro
- `apps/web/src/platform/pages/backup-characterization.test.tsx` — lido por inteiro
- `apps/web/src/platform/pages/backup-display.test.ts` — lido por inteiro
- `apps/web/src/platform/pages/backup-display.ts` — lido por inteiro
- `apps/web/src/platform/pages/backup-read-only.test.tsx` — lido por inteiro
- `apps/web/src/styles.css` — lido por inteiro
- `apps/web/src/test-setup.ts` — lido por inteiro
- `apps/web/src/test-utils.tsx` — lido por inteiro
- `apps/web/src/theme/ThemeSelect.test.tsx` — lido por inteiro
- `apps/web/src/theme/ThemeSelect.tsx` — lido por inteiro
- `apps/web/src/theme/installed-themes.test.ts` — lido por inteiro
- `apps/web/src/theme/theme.test.ts` — lido por inteiro
- `apps/web/src/theme/theme.ts` — lido por inteiro
- `apps/web/src/theme/themeContract.ts` — lido por inteiro
- `apps/web/src/ui/BrandLogo.tsx` — lido por inteiro
- `apps/web/src/ui/DataTable.tsx` — lido por inteiro
- `apps/web/src/ui/NavMenu.tsx` — lido por inteiro
- `apps/web/src/ui/README.md` — lido por inteiro
- `apps/web/src/ui/brand-logo.test.tsx` — lido por inteiro
- `apps/web/src/ui/brand-palette.test.ts` — lido por inteiro
- `apps/web/src/ui/checkbox-date-badge.test.tsx` — lido por inteiro
- `apps/web/src/ui/completude.test.ts` — lido por inteiro
- `apps/web/src/ui/confirm-dialog-focus.test.tsx` — lido por inteiro
- `apps/web/src/ui/confirm-dialog-reason.test.tsx` — lido por inteiro
- `apps/web/src/ui/contrast.test.ts` — lido por inteiro
- `apps/web/src/ui/feedback/EmptyState.tsx` — lido por inteiro
- `apps/web/src/ui/feedback/Loading.tsx` — lido por inteiro
- `apps/web/src/ui/feedback/QueryState.tsx` — lido por inteiro
- `apps/web/src/ui/feedback/messages.tsx` — lido por inteiro
- `apps/web/src/ui/field-error.test.tsx` — lido por inteiro
- `apps/web/src/ui/fields/Checkbox.tsx` — lido por inteiro
- `apps/web/src/ui/fields/DateField.tsx` — lido por inteiro
- `apps/web/src/ui/fields/DecimalInput.tsx` — lido por inteiro
- `apps/web/src/ui/fields/SelectField.tsx` — lido por inteiro
- `apps/web/src/ui/fields/TextField.tsx` — lido por inteiro
- `apps/web/src/ui/index.tsx` — lido por inteiro
- `apps/web/src/ui/patterns/ConfirmDialog.tsx` — lido por inteiro
- `apps/web/src/ui/patterns/FormCard.tsx` — lido por inteiro
- `apps/web/src/ui/patterns/StatCard.tsx` — lido por inteiro

### Lote 15
- `apps/web/src/ui/patterns/UnsavedChangesGuard.test.tsx` — lido por inteiro
- `apps/web/src/ui/patterns/UnsavedChangesGuard.tsx` — lido por inteiro
- `apps/web/src/ui/patterns/useFocusOnOpen.ts` — lido por inteiro
- `apps/web/src/ui/primitives/Alert.tsx` — lido por inteiro
- `apps/web/src/ui/primitives/Badge.tsx` — lido por inteiro
- `apps/web/src/ui/primitives/Button.tsx` — lido por inteiro
- `apps/web/src/ui/primitives/Field.tsx` — lido por inteiro
- `apps/web/src/ui/primitives/Input.tsx` — lido por inteiro
- `apps/web/src/ui/read-only-refusal.test.tsx` — lido por inteiro
- `apps/web/src/ui/stories/campos/caixa-selecao.stories.tsx` — lido por inteiro
- `apps/web/src/ui/stories/campos/campos-data.stories.tsx` — lido por inteiro
- `apps/web/src/ui/stories/campos/campos-montante.stories.tsx` — lido por inteiro
- `apps/web/src/ui/stories/campos/campos-selecao.stories.tsx` — lido por inteiro
- `apps/web/src/ui/stories/campos/campos-texto.stories.tsx` — lido por inteiro
- `apps/web/src/ui/stories/campos/decimal.stories.tsx` — lido por inteiro
- `apps/web/src/ui/stories/feedback/carregamento.stories.tsx` — lido por inteiro
- `apps/web/src/ui/stories/feedback/consulta.stories.tsx` — lido por inteiro
- `apps/web/src/ui/stories/feedback/dados-antigos.stories.tsx` — lido por inteiro
- `apps/web/src/ui/stories/feedback/erro-api.stories.tsx` — lido por inteiro
- `apps/web/src/ui/stories/feedback/vazio.stories.tsx` — lido por inteiro
- `apps/web/src/ui/stories/padroes/alteracoes-nao-guardadas.stories.tsx` — lido por inteiro
- `apps/web/src/ui/stories/padroes/cartao-valor.stories.tsx` — lido por inteiro
- `apps/web/src/ui/stories/padroes/composicao.stories.tsx` — lido por inteiro
- `apps/web/src/ui/stories/padroes/confirmacao.stories.tsx` — lido por inteiro
- `apps/web/src/ui/stories/padroes/formulario.stories.tsx` — lido por inteiro
- `apps/web/src/ui/stories/padroes/menu-navegacao.stories.tsx` — lido por inteiro
- `apps/web/src/ui/stories/padroes/tabela-dados.stories.tsx` — lido por inteiro
- `apps/web/src/ui/stories/primitivos/acoes.stories.tsx` — lido por inteiro
- `apps/web/src/ui/stories/primitivos/alertas.stories.tsx` — lido por inteiro
- `apps/web/src/ui/stories/primitivos/campos-base.stories.tsx` — lido por inteiro
- `apps/web/src/ui/stories/primitivos/estado-etiqueta.stories.tsx` — lido por inteiro
- `apps/web/src/ui/stories/primitivos/field.stories.tsx` — lido por inteiro
- `apps/web/src/ui/stories/primitivos/select-base.stories.tsx` — lido por inteiro
- `apps/web/src/ui/stories/visao-geral/campos.mdx` — lido por inteiro
- `apps/web/src/ui/stories/visao-geral/como-criar-campo.mdx` — lido por inteiro
- `apps/web/src/ui/stories/visao-geral/feedback.mdx` — lido por inteiro
- `apps/web/src/ui/stories/visao-geral/padroes.mdx` — lido por inteiro
- `apps/web/src/ui/stories/visao-geral/primitivos.mdx` — lido por inteiro
- `apps/web/src/ui/stories/visao-geral/tokens.mdx` — lido por inteiro
- `apps/web/src/ui/stories/visao-geral/tokens.tsx` — lido por inteiro
- `apps/web/src/ui/ui.test.tsx` — lido por inteiro
- `apps/web/tsconfig.json` — lido por inteiro
- `apps/web/vite.config.ts` — lido por inteiro
- `packages/i18n/locales/pt-PT/accounts.json` — lido por inteiro
- `packages/i18n/locales/pt-PT/annual-report.json` — lido por inteiro
- `packages/i18n/locales/pt-PT/backup.json` — lido por inteiro
- `packages/i18n/locales/pt-PT/benefits.json` — lido por inteiro
- `packages/i18n/locales/pt-PT/budget.json` — lido por inteiro
- `packages/i18n/locales/pt-PT/calendar.json` — lido por inteiro
- `packages/i18n/locales/pt-PT/cards.json` — lido por inteiro
- `packages/i18n/locales/pt-PT/common.json` — lido por inteiro
- `packages/i18n/locales/pt-PT/consumption.json` — lido por inteiro
- `packages/i18n/locales/pt-PT/contracts-terms.json` — lido por inteiro
- `packages/i18n/locales/pt-PT/contracts.json` — lido por inteiro
- `packages/i18n/locales/pt-PT/dashboard.json` — lido por inteiro
- `packages/i18n/locales/pt-PT/documents.json` — lido por inteiro
- `packages/i18n/locales/pt-PT/errors-accounts.json` — lido por inteiro
- `packages/i18n/locales/pt-PT/errors-attachments.json` — lido por inteiro
- `packages/i18n/locales/pt-PT/errors-auth.json` — lido por inteiro
- `packages/i18n/locales/pt-PT/errors-backup.json` — lido por inteiro

### Lote 16
- `packages/i18n/locales/pt-PT/errors-benefit-cards.json` — lido por inteiro
- `packages/i18n/locales/pt-PT/errors-bills.json` — lido por inteiro
- `packages/i18n/locales/pt-PT/errors-budgets.json` — lido por inteiro
- `packages/i18n/locales/pt-PT/errors-calendar.json` — lido por inteiro
- `packages/i18n/locales/pt-PT/errors-cards.json` — lido por inteiro
- `packages/i18n/locales/pt-PT/errors-categorias.json` — lido por inteiro
- `packages/i18n/locales/pt-PT/errors-contracts.json` — lido por inteiro
- `packages/i18n/locales/pt-PT/errors-documents.json` — lido por inteiro
- `packages/i18n/locales/pt-PT/errors-exchange-rates.json` — lido por inteiro
- `packages/i18n/locales/pt-PT/errors-health.json` — lido por inteiro
- `packages/i18n/locales/pt-PT/errors-http.json` — lido por inteiro
- `packages/i18n/locales/pt-PT/errors-import-reasons.json` — lido por inteiro
- `packages/i18n/locales/pt-PT/errors-imports.json` — lido por inteiro
- `packages/i18n/locales/pt-PT/errors-inbox.json` — lido por inteiro
- `packages/i18n/locales/pt-PT/errors-instance.json` — lido por inteiro
- `packages/i18n/locales/pt-PT/errors-investments.json` — lido por inteiro
- `packages/i18n/locales/pt-PT/errors-ledger.json` — lido por inteiro
- `packages/i18n/locales/pt-PT/errors-people.json` — lido por inteiro
- `packages/i18n/locales/pt-PT/errors-providers.json` — lido por inteiro
- `packages/i18n/locales/pt-PT/errors-recurring.json` — lido por inteiro
- `packages/i18n/locales/pt-PT/errors-refunds.json` — lido por inteiro
- `packages/i18n/locales/pt-PT/errors-reports.json` — lido por inteiro
- `packages/i18n/locales/pt-PT/errors-system.json` — lido por inteiro
- `packages/i18n/locales/pt-PT/errors-transactions.json` — lido por inteiro
- `packages/i18n/locales/pt-PT/errors-transfers.json` — lido por inteiro
- `packages/i18n/locales/pt-PT/errors-validation.json` — lido por inteiro
- `packages/i18n/locales/pt-PT/errors-visibility.json` — lido por inteiro
- `packages/i18n/locales/pt-PT/errors.json` — lido por inteiro
- `packages/i18n/locales/pt-PT/family.json` — lido por inteiro
- `packages/i18n/locales/pt-PT/forms.json` — lido por inteiro
- `packages/i18n/locales/pt-PT/imports.json` — lido por inteiro
- `packages/i18n/locales/pt-PT/inbox.json` — lido por inteiro
- `packages/i18n/locales/pt-PT/investments.json` — lido por inteiro
- `packages/i18n/locales/pt-PT/labels.json` — lido por inteiro
- `packages/i18n/locales/pt-PT/login.json` — lido por inteiro
- `packages/i18n/locales/pt-PT/oauth.json` — lido por inteiro
- `packages/i18n/locales/pt-PT/profile.json` — lido por inteiro
- `packages/i18n/locales/pt-PT/rates.json` — lido por inteiro
- `packages/i18n/locales/pt-PT/recurring.json` — lido por inteiro
- `packages/i18n/locales/pt-PT/refunds.json` — lido por inteiro
- `packages/i18n/locales/pt-PT/report.json` — lido por inteiro
- `packages/i18n/locales/pt-PT/reset-password.json` — lido por inteiro
- `packages/i18n/locales/pt-PT/rules.json` — lido por inteiro
- `packages/i18n/locales/pt-PT/settings.json` — lido por inteiro
- `packages/i18n/locales/pt-PT/shell.json` — lido por inteiro
- `packages/i18n/locales/pt-PT/transactions.json` — lido por inteiro
- `packages/i18n/locales/pt-PT/transfers.json` — lido por inteiro
- `packages/i18n/locales/pt-PT/utilities.json` — lido por inteiro
- `packages/i18n/package.json` — lido por inteiro
- `packages/i18n/src/index.ts` — lido por inteiro
- `packages/i18n/tsconfig.json` — lido por inteiro

### Lote 00 (documentos, por inteiro)
- `docs/decisions/ADR-0003-react-vite-frontend.md` — lido por inteiro
- `docs/decisions/ADR-0008-generated-api-client.md` — lido por inteiro
- `docs/decisions/ADR-0012-uuidv7-identifiers.md` — lido por inteiro
- `docs/decisions/ADR-0020-access-control.md` — lido por inteiro
- `docs/decisions/ADR-0033-decisoes-auditoria-cartoes-calendario.md` — lido por inteiro
- `docs/decisions/ADR-0035-papeis-do-agregado.md` — lido por inteiro
- `docs/decisions/ADR-0036-textos-e-codigos-de-erro.md` — lido por inteiro
- `docs/decisions/ADR-0040-tokens-de-tema-com-light-dark.md` — lido por inteiro
- `docs/decisions/ADR-0042-temas-nomeados-sobre-a-camada-primitiva.md` — lido por inteiro
- `docs/decisions/ADR-0043-design-system-storybook-e-acessibilidade.md` — lido por inteiro
- `docs/decisions/ADR-0044-gestao-de-estado-no-frontend.md` — lido por inteiro
- `docs/decisions/ADR-0047-compra-cartao-moeda-estrangeira.md` — lido por inteiro
- `docs/decisions/ADR-0048-idioma-da-instalacao.md` — lido por inteiro
- `docs/decisions/ADR-0054-estado-frontend-em-multi-aplicacoes.md` — lido por inteiro
- `docs/engineering/01-engineering-standard.md` — lido por inteiro
- `docs/constitution/03-security-invariants.md` — lido por inteiro
- `docs/operations/01-current-state.md` — lido por inteiro
- `skills/home-erp-review/SKILL.md` — lido por inteiro
- `skills/home-erp-review/references/pedir-e-reportar.md` — lido por inteiro
- `docs/design-system/01-inventario-e-tokens.md` — lido por inteiro
- `docs/design-system/02-padroes-de-componente.md` — lido por inteiro
- `docs/design-system/03-acessibilidade-e-testes.md` — lido por inteiro
- `docs/design-system/04-planeamento-storybook.md` — lido por inteiro
- `docs/design-system/05-plano-de-implementacao.md` — lido por inteiro
- `docs/design-system/06-organizacao-no-monorepo.md` — lido por inteiro
- `docs/design-system/07-necessidades-por-modulo.md` — lido por inteiro
- `docs/design-system/08-reconciliacao-pos-19-12.md` — lido por inteiro
- `docs/design-system/README.md` — lido por inteiro

## Anexo — achados por lote

Conteúdo integral dos ficheiros de achados de cada subagente (um por lote), com títulos rebaixados. Os IDs são `WEB-NN-MM`, em que `NN` é o número do lote.

#### Revisão de código web, lote 01 (apps/web e packages/i18n)

Revisão só de leitura sobre origin/main (raiz `main-ro`). Não se correram testes, não se alterou nada no repositório.

Contagem: crítico 0, alto 0, médio 3, baixo 12. Sem achados críticos nem altos neste lote.

Descartados após verificação (não são achados):
- Chaves de catálogo usadas pelos ficheiros do lote: todas existem em `packages/i18n/locales/pt-PT` (verificado por leitura dos JSON).
- `idempotencyKey` no corpo JSON (BenefitCardsPage.tsx:750, CalendarPage.tsx:581): o servidor lê-o (`apps/api/src/modules/finance/benefit-cards/benefit-cards.controller.ts:75`). Não é perda de idempotência; ver WEB-01-06 para o ramo morto.
- Preferência de idioma: `App.tsx:282-283` aplica-a só a formatos (números e datas), por decisão expressa no código. Não é texto em falta.

---

##### Achados

#### WEB-01-01 · médio · confirmado · Cliente da API escrito à mão, contra o ADR-0008
- **Ficheiro:** `apps/web/src/lib/api.ts:1-10` (cabeçalho «Provisório»), tipos de contrato em `api.ts:144-744`.
- **Problema:** o ADR-0008 decide que o cliente é gerado do OpenAPI. Este ficheiro declara ser provisório e os tipos (`Me`, `Transaction`, `Account`, `InboxItem`, `BackupJob`, etc.) são escritos à mão. Há campos de estado como `string` livre (`Transaction.kind`, `Transaction.status`, `CalendarEvent.status`) enquanto outros são uniões literais (`Account.status`).
- **Risco:** deriva silenciosa entre a API e a UI. Um campo renomeado no backend não dá erro de compilação.
- **Cenário:** a API passa a devolver outro nome ou valor de estado; o ecrã continua a compilar e mostra o valor cru ou nada.
- **Recomendação:** gerar o cliente e os tipos do OpenAPI publicado (dívida já registada pelo autor; não é regressão). Enquanto isso, fechar os estados com uniões literais onde o backend os define.

#### WEB-01-02 · médio · plausível · Leitura de montantes com ponto: «1.500» é lido como 1500 sem pergunta
- **Ficheiros:** `apps/web/src/lib/amount.ts:70, 84-95, 98-113`; `apps/web/src/lib/amount.test.ts` (linhas 15-16 e 23 ss.); `amount-decimal-point.test.ts:1-4, 11-16`; `apps/web/src/lib/contracts.ts:110-111` (`editable`).
- **Problema:** `DOT_GROUPED` lê «1.500» como milhares em qualquer moeda com 2 casas (EUR). Só pergunta quando a moeda tem 3 ou 4 casas (`amount.ts:86`). O próprio ficheiro de teste diz que é comportamento provisório, «not a decision», à espera de decisão do proprietário (D5). Além disso, `editable` (`contracts.ts:110-111`) produz texto com ponto (p. ex. «39.90») e `amountFieldText` escreve com vírgula: o mesmo tipo de campo monetário fica em duas notações.
- **Cenário:** o utilizador escreve «1.500» num campo em euros a querer dizer 1,5 €; o valor 1500 é aceite e enviado. Não verifiquei se a UI mostra a leitura (`grouped`) antes de gravar; isso está fora do lote.
- **Recomendação:** até o proprietário decidir a regra, recusar ou pedir confirmação quando um ponto é seguido de exatamente três dígitos em moeda de até 2 casas, mostrando o valor lido. Unificar o preenchimento de campos numa só função (`amountFieldText`) e não usar `editable` para montantes.

#### WEB-01-03 · médio · confirmado · Testes de maintenance e de retry dão verde sem verificar o comportamento
- **Ficheiro:** `apps/web/src/App.test.tsx:302-316` e `318-347`.
- **Problema 1 (302-316):** o teste chama-se «handles server maintenance (500/503) in check and informs user», mas só verifica que a página não foi recarregada e que a conta continua visível. O próprio comentário diz «Should show maintenance screen or alert (TODO: implement in code)». Um TODO ficou no teste, e o teste passa sem o comportamento.
- **Problema 2 (318-347):** «requires retry of verification after network failure» não verifica nenhuma nova chamada a `/auth/me` após a rede voltar. Passaria se o evento fosse ignorado. O comentário «if ended, should leave» não tem caso correspondente.
- **Cenário:** o servidor responde 503 a `/auth/me`; a app continua a mostrar dados sem aviso e a suíte fica verde.
- **Recomendação:** implementar o ecrã/aviso ou remover o teste e o TODO. Asserir a contagem de chamadas a `/auth/me` no caso de retry e o estado mostrado após 503.

#### WEB-01-04 · baixo · confirmado · Erro sem JSON de qualquer estado mostra «rede indisponível»
- **Ficheiros:** `apps/web/src/lib/api.ts:85-94` (`problemOf`); `apps/web/src/ui/feedback/messages.tsx:19-21` (`problemMessage` prefere `messageCode`).
- **Problema:** qualquer resposta de erro sem objeto JSON (400, 403, 404, 409, 500 em HTML) recebe `messageCode: 'NETWORK_UNAVAILABLE'`, e `problemMessage` usa esse código primeiro. O texto é «A rede ou o servidor pode estar indisponível. Tente novamente.», mesmo quando o servidor respondeu.
- **Cenário:** um proxy devolve 404 em HTML; o utilizador lê que a rede está em baixo, repete a ação e volta a receber 404.
- **Recomendação:** usar `NETWORK_UNAVAILABLE` só sem resposta ou em 502/503/504. Para os restantes estados, usar o texto por estado (`api.status.*`, que existe para 408/500/502/503/504) e um erro genérico. `api.test.ts` não verifica a mensagem mostrada nestes casos.

#### WEB-01-05 · baixo · confirmado · Fallback mostra o código de estado cru
- **Ficheiro:** `apps/web/src/lib/calendar.ts:61-62`.
- **Problema:** `statusLabel` devolve `STATUS_LABELS[event.status]?.label ?? event.status`. Um estado que não esteja no catálogo aparece ao utilizador como código (p. ex. um valor novo da API).
- **Recomendação:** devolver um texto genérico do catálogo e registar o código na consola, sem dados financeiros. Esta regra vale para qualquer rótulo vindo da API.

#### WEB-01-06 · baixo · confirmado · Ramo morto do `Idempotency-Key` e dois geradores de chave
- **Ficheiros:** `apps/web/src/lib/api.ts:96-99` (parâmetro `idempotencyKey` e cabeçalho) e `api.ts:134` (`post` não o recebe); `apps/web/src/lib/benefits.ts:72-78` (`newIdempotencyKey`, com `crypto.getRandomValues`); `apps/web/src/lib/idempotency.ts:8-13` (`generateIdempotencyKey`, com `Math.random`, fora do lote).
- **Problema:** ninguém pode passar a chave pelo cabeçalho, porque `api.post` não tem esse argumento. Os chamadores (`BenefitCardsPage.tsx:750`, `CalendarPage.tsx:581`) põem a chave no corpo, que é o que o servidor lê. O ramo do cabeçalho é código morto e engana quem lê. Há também duas funções para gerar a mesma coisa, uma com `Math.random`.
- **Recomendação:** remover o ramo do cabeçalho ou usá-lo de facto. Ficar com um só gerador, o criptográfico de `benefits.ts`, e remover `generateIdempotencyKey` se não tiver chamadores (confirmar antes, fora do lote).

#### WEB-01-07 · baixo · confirmado · Teste do 504 não verifica nada de útil; estado global não restaurado
- **Ficheiro:** `apps/web/src/lib/api.test.ts:110-124`, `14`, `17-19`, `129`, `138`.
- **Problema:** o teste do 504 (HTML) só faz `rejects.toThrow()`. Passa com qualquer erro, incluindo um erro de programação. Não verifica `ApiError`, o estado 504 nem o título, apesar do comentário «Should not throw SyntaxError… but ApiError». `global.fetch` é atribuído sem restauro (`:14`); o `afterEach` só faz `clearAllMocks` (`:17-19`). O spy de `console.warn` só é restaurado no caminho feliz (`:129`, `:138`).
- **Recomendação:** asserir `ApiError` com `status === 504` e o título esperado; restaurar `fetch` com `vi.unstubAllGlobals()` ou guardar o original; restaurar o spy em `finally`.

#### WEB-01-08 · baixo · confirmado · Fixture de sessão não corresponde ao contrato `Me`, e o cast esconde isso
- **Ficheiro:** `apps/web/src/App-routes.test.tsx:16-24`.
- **Problema:** `ME` tem `id`, `name`, `email` no topo, sem `user`, sem `household.timezone` e com `preferences` parcial. O contrato em `api.ts:144-151` exige `user: {id, email, displayName}` e `household.timezone`. O cast `as unknown as Me` (linha 24) impede o compilador de apontar a diferença. `App.tsx:201` lê `me.household.timezone`.
- **Recomendação:** tipar a fixture com `Me` sem cast, como `App.test.tsx` já faz com `test-utils`.

#### WEB-01-09 · baixo · confirmado · Teste de acesso às definições só tem o caso positivo
- **Ficheiro:** `apps/web/src/App-routes.test.tsx:107-113`.
- **Problema:** o teste chama-se «offers the settings page only to the instance administrator», mas só verifica que o administrador vê o link. Não há caso em que um utilizador sem essa função não o veja.
- **Recomendação:** acrescentar o caso negativo (`isInstanceAdmin: false` → sem link «Configurações»). Lembrar que isto é só apresentação: a autorização real está no servidor.

#### WEB-01-10 · baixo · confirmado no código; impacto plausível · Fuso horário definido durante o render
- **Ficheiros:** `apps/web/src/App.tsx:200-201`; `apps/web/src/lib/format.ts:138` (`setHouseholdTimeZone`, estado de módulo).
- **Problema:** `setHouseholdTimeZone(me?.household.timezone)` é chamado no corpo do componente, em cada render. Altera um estado global partilhado, e volta a `undefined` enquanto `me` não existe (início, ou após terminar a sessão). A formatação de datas passa a depender da ordem de renders.
- **Recomendação:** passar o fuso por contexto, ou definir o fuso num efeito que dependa de `me?.household.timezone`.

#### WEB-01-11 · baixo · confirmado no código; impacto plausível · Objeto `view` recriado em cada render
- **Ficheiros:** `apps/web/src/App.tsx:283` (`const view: Me = …`), usado em quase todas as rotas (329-353). `App.tsx:346` passa `me` (não `view`) a `ProfilePage`.
- **Problema:** `view` é um objeto novo em cada render do `App`. Qualquer página que use `me` como dependência de `useEffect`/`useMemo`, ou que esteja memorizada, volta a executar. Além disso, `ProfilePage` recebe `me` e as outras recebem `view`; não sei se é intencional.
- **Recomendação:** memorizar `view` com `useMemo` sobre `me`. Confirmar a intenção do `ProfilePage`.

#### WEB-01-12 · baixo · plausível · Token de recuperação fica no hash da URL
- **Ficheiro:** `apps/web/src/App.tsx:262-264` (`resetTokenFromUrl()` a cada render); `App-routes.test.tsx:97` (hash `#recuperar=…`).
- **Problema:** o token de recuperação de palavra-passe vem no fragmento da URL. Se não for removido do histórico após ser lido, fica no histórico do browser até ser usado. Não verifiquei a limpeza em `ResetPasswordPage` (fora do lote).
- **Recomendação:** confirmar que `ResetPasswordPage` faz `history.replaceState` após ler o token. Se não fizer, fazê-lo.

#### WEB-01-13 · baixo · confirmado · Script WebKit não fecha o browser em caso de erro e tem referências a PRs
- **Ficheiro:** `apps/web/scripts/keyboard-focus-webkit.mjs:71-115`; comentários nas linhas 9-11 e 83.
- **Problema:** não há `try/finally`. Se `openPage` ou um check lançar, o browser WebKit e os contextos ficam abertos. Os comentários citam PRs #522 e #524 como pré-requisitos, que ficam obsoletos após o merge. Na linha 83 falta uma aspa de fecho no texto «Guardar').
- **Recomendação:** envolver o corpo em `try/finally` com `browser.close()`. Trocar os números de PR por uma descrição do pré-requisito.

#### WEB-01-14 · baixo · confirmado · Testes com asserções fracas ou ruído
- **Ficheiros:** `apps/web/src/lib/format.test.ts:110` (aceita «-5,3» ou «-5,2», por isso não fixa a regra de arredondamento); `apps/web/src/lib/amount.test.ts:28-29` (linha duplicada «1 234,56»); `apps/web/src/lib/field-errors.test.ts:8, 16, 23` (`as never` em vez de um `ProblemDetails` válido); `apps/web/src/lib/format.test.ts:45` (só `toContain('1.500')`).
- **Recomendação:** fixar o arredondamento esperado para `-5,25` numa só resposta; remover a linha duplicada; tipar as fixtures de erro.

#### WEB-01-15 · baixo · plausível · `compareDecimal` aceita mal entradas com vírgula e trunca em silêncio
- **Ficheiro:** `apps/web/src/lib/amount.ts:185-196`.
- **Problema:** a função é documentada como comparação exata, mas `BigInt` lança `SyntaxError` se o texto tiver vírgula (`split('.')` não separa), e `(fraction + '0'.repeat(12)).slice(0, 12)` descarta em silêncio decimais além de 12. Hoje os valores guardados têm até 6 casas, por isso o impacto é baixo. Usado em `BenefitCardsPage.tsx`.
- **Recomendação:** validar a entrada e lançar um erro explícito, ou aceitar só o formato da API.

---

##### Cobertura

Os 31 ficheiros da lista foram lidos por inteiro com Read, sem `offset` nem `limit`, e nenhuma leitura foi truncada.

- `apps/web/.storybook/docs-container.tsx`: lido por inteiro
- `apps/web/.storybook/main.ts`: lido por inteiro
- `apps/web/.storybook/preview.tsx`: lido por inteiro
- `apps/web/.storybook/storybook.lock`: lido por inteiro (ficheiro gerado pelo Storybook, sem achados)
- `apps/web/index.html`: lido por inteiro
- `apps/web/package.json`: lido por inteiro
- `apps/web/public/config.js`: lido por inteiro
- `apps/web/scripts/keyboard-focus-webkit.mjs`: lido por inteiro
- `apps/web/src/App-routes.test.tsx`: lido por inteiro
- `apps/web/src/App.test.tsx`: lido por inteiro
- `apps/web/src/App.tsx`: lido por inteiro
- `apps/web/src/i18n.ts`: lido por inteiro
- `apps/web/src/lib/StatusBadge.test.tsx`: lido por inteiro
- `apps/web/src/lib/StatusBadge.tsx`: lido por inteiro
- `apps/web/src/lib/amount-decimal-point.test.ts`: lido por inteiro
- `apps/web/src/lib/amount.test.ts`: lido por inteiro
- `apps/web/src/lib/amount.ts`: lido por inteiro
- `apps/web/src/lib/api.test.ts`: lido por inteiro
- `apps/web/src/lib/api.ts`: lido por inteiro
- `apps/web/src/lib/benefits.ts`: lido por inteiro
- `apps/web/src/lib/calendar.test.ts`: lido por inteiro
- `apps/web/src/lib/calendar.ts`: lido por inteiro
- `apps/web/src/lib/catalog-record.test.ts`: lido por inteiro
- `apps/web/src/lib/catalog-record.ts`: lido por inteiro
- `apps/web/src/lib/contracts.test.ts`: lido por inteiro
- `apps/web/src/lib/contracts.ts`: lido por inteiro
- `apps/web/src/lib/field-errors.test.ts`: lido por inteiro
- `apps/web/src/lib/field-errors.ts`: lido por inteiro
- `apps/web/src/lib/focus-error.test.tsx`: lido por inteiro
- `apps/web/src/lib/focus-error.ts`: lido por inteiro
- `apps/web/src/lib/format.test.ts`: lido por inteiro

Total: 31 de 31 lidos por inteiro. Não lidos: nenhum.

Fora do lote (usados só como contexto por grep, não revistos): `lib/format.ts`, `lib/problem-text`, `lib/idempotency.ts`, `ui/feedback/messages.tsx`, `modules/finance/pages/*`, `apps/api` (só o controlador de `benefit-cards`, para confirmar a leitura de `idempotencyKey`). Os pontos de dias anteriores (FIN-29, FIN-93, IMP-R01, IMP-R04, aprovação de documentos QR) não aparecem nos ficheiros deste lote e não foram verificados.

#### Achados, lote 02 (apps/web, leitura de lib/ e páginas de finanças)

Revisão só de leitura sobre origin/main (raiz `scratchpad/main-ro`). Nada foi alterado, nenhum teste foi corrido. Caminhos abaixo relativos a `apps/web/src/`.

Contagem: alto 1, médio 6, baixo 13 (total 20).

---

##### Achados

#### WEB-02-01 · alto · confirmado · formatação de datas no fuso do dispositivo
- Ficheiro: `lib/format.ts` L66-74 (`formatDate`, `Intl.DateTimeFormat` na L69-73) e L76-80 (`formatDateShort`, L79).
- Problema: a data civil é convertida com `new Date(Date.UTC(y, m-1, d))`, que é meia-noite UTC, mas o `Intl.DateTimeFormat` não recebe `timeZone: 'UTC'`. Formata-se assim no fuso local do dispositivo. Em qualquer fuso a oeste de UTC, a data sai um dia antes. O próprio ficheiro `modules/finance/pages/BalanceTrendChart.tsx` L32 usa `timeZone: 'UTC'`, o que mostra que a intenção era outra.
- Cenário: utilizador com dispositivo em America/Sao_Paulo (UTC-3) abre o relatório anual. A taxa de câmbio com `referenceDate` `2026-06-30` aparece como «29 jun. 2026» (`modules/finance/pages/AnnualReportPage.tsx` L191). Qualquer outro ecrã que use `formatDate` (93 chamadas fora deste lote) herda o erro.
- Cobertura: `lib/installation.test.ts` L71-81 só compara textos entre locales, não o dia. `lib/today.test.ts` testa `todayIso`, não `formatDate`. Nenhum teste fixa o dia formatado.
- Recomendação: acrescentar `timeZone: 'UTC'` às duas funções. Teste de regressão que fixe um fuso negativo (ex.: `formatDate('2026-06-30', 'pt-PT')` tem de conter «30»), antes da correção.

#### WEB-02-02 · médio · confirmado · tradução de erros por frases e texto cru da API
- Ficheiro: `lib/idempotency.ts` L18-41 (`translateError`); usado em `modules/finance/pages/FormShell.tsx` L40 e L59.
- Problema: a função procura fragmentos em português no `detail` (`negativo`, `categoria`, `moeda`, `fatura`, L32-35), o que contraria a regra de não interpretar frases (ADR-0036 §3). Se nenhum casar, devolve o `detail` cru (L38) ou o `title` cru (L39), o que contraria a regra de não mostrar mensagens da API nem texto por omissão. Existe já `problemMessage` em `ui/feedback/messages.tsx` L11-31, que usa códigos do catálogo. Os formulários de despesa, receita e transferência usam a versão errada.
- Cenário (plausível quanto ao texto exato): a API recusa uma transferência com detail «o saldo ficaria negativo». O formulário mostra «O valor não pode ser negativo.», que é a causa errada. Com detail em inglês, o utilizador vê inglês.
- Testes: `lib/idempotency.test.ts` L29-51 e L53-54 fixam este comportamento como correto, incluindo o texto cru.
- Recomendação: substituir por `problemMessage`/`ErrorAlert` nos formulários e remover a interpretação por frases. Ajustar os testes.

#### WEB-02-03 · médio · confirmado · mensagens de erro com texto cru da API em vez do helper partilhado
- Ficheiro: `modules/finance/pages/AccountsPage.tsx` L89 (`error.detail ?? error.title`), L275 (`problem.detail ?? problem.title`), L347 (`problem?.detail ?? …`), L354 (`problem.detail ?? problem.title`).
- Problema: o ecrã ignora `ErrorAlert`/`problemMessage` (importados noutros pontos e usados em L144), que tratam `messageCode`, `inlineFields` e o fallback de servidor. Mostra-se o texto cru da API, contra ADR-0036 §3 e INV I7.
- Cenário: o servidor responde a um nome repetido com uma mensagem em inglês do class-validator. O utilizador vê essa frase no alerta de criação.
- Testes: `AccountsPage.test.tsx` L98 e `AccountsPage-states.test.tsx` L69, L136, L152 fixam o texto cru como esperado.
- Recomendação: usar `ErrorAlert` com `inlineFields` nos quatro pontos; ajustar testes para o código do catálogo.

#### WEB-02-04 · médio · confirmado · alterações de uma conta perdem-se ao editar outra
- Ficheiro: `modules/finance/pages/AccountsPage.tsx` L155 (`{editing && <AccountEditor key={editing.id} …/>}`), L170 (`onEdit={setEditing}`), L335 (`UnsavedChangesGuard` dentro do editor).
- Problema: o `UnsavedChangesGuard` só protege a navegação de rota (`useBlocker`). Trocar de conta com «Editar» muda a `key`, desmonta o editor e descarta o estado sujo sem aviso. Também não há confirmação ao usar «Cancelar» (L378-379).
- Cenário: o utilizador altera o nome da conta A, clica em «Editar» na conta B. As alterações de A desaparecem sem aviso.
- Cobertura: nenhum teste cobre este caso (ver WEB-02-05).
- Recomendação: pedir confirmação quando `editorDirty` for verdadeiro antes de trocar de conta, ou bloquear a troca. Teste de regressão antes da correção.

#### WEB-02-05 · médio · confirmado · estados de carregamento e erro e alterações não guardadas sem teste
- Ficheiros: `modules/finance/pages/AccountsPage-states.test.tsx` (ficheiro inteiro), `AccountsPage.test.tsx` (ficheiro inteiro).
- Problema: o ficheiro chamado «states» não testa nenhum estado. Não há teste ao erro da lista (`accountsQuery.isError`, AccountsPage.tsx L142-145) nem ao carregamento (L61). Não há teste de que o `UnsavedChangesGuard` protege o formulário de criação (L80) nem o editor (L335). Em `BenefitCardsPage-forms.test.tsx` L78-89 o teste intitulado «no overdraw warning until a purchase is submitted» só verifica que não abre diálogo; o aviso de saldo insuficiente nunca é testado.
- Cenário: uma regressão que deixe a lista de contas em branco quando a API falha passa em todos os testes deste lote.
- Recomendação: acrescentar testes ao erro e ao carregamento da lista, ao guard e ao aviso de saldo. Renomear o ficheiro «states» se não cobrir estados, ou completá-lo.

#### WEB-02-06 · médio · confirmado · testes de números do relatório anual fracos
- Ficheiros: `modules/finance/pages/AnnualReportPage-details.test.tsx` L44-68, L99-116; `AnnualReportPage.test.tsx` L33-70.
- Problema: nenhum teste verifica os valores formatados do relatório (totais por moeda, mensal, base). L44-68 só conta ocorrências de «Ano anterior:», sem o valor. L99-116 verifica «1 BRL = » sem o valor formatado (`formatRate`, que devia dar «0,17») e sem a data. L33-70 verifica só o URL pedido. Por isso o erro de WEB-02-01 não é apanhado.
- Recomendação: afirmar valores exatos (com separador normalizado) e data de referência em `AnnualReportPage-details.test.tsx`.

#### WEB-02-07 · médio · plausível · motivos de sugestão de reembolso como texto livre
- Ficheiros: `lib/refunds.ts` L30-40 (`reasons: string[]`); consumidor `modules/finance/pages/RefundPanel.tsx` L296-297 (`item.reasons.join(', ')`).
- Problema: o contrato de motivos é uma lista de strings, enquanto a pré-visualização de importação usa `Reason { code, params }` com catálogo (`lib/problem-text.ts` L31-39). Se a API enviar códigos, o utilizador vê códigos crus; se enviar texto em português, o texto não passa pelo catálogo. A decisão de qual é o caso depende do contrato da API (fora deste lote), que não verifiquei.
- Recomendação: alinhar o contrato com `Reason` e traduzir com `reasonText`.

#### WEB-02-08 · baixo · plausível · textos vindos da API mostrados diretamente
- Ficheiro: `modules/finance/pages/AnnualReportPage.tsx` L183 (`conversionPolicy`), L192 (`source`, passado a `rateLine`, que mostra «fonte: manual» na L114 do teste).
- Problema: o servidor envia `conversionPolicy` já como texto (`textOrCode`, `apps/api/src/modules/finance/reports/reports.service.ts` L201, L226) e o código de fonte `manual` aparece cru ao utilizador. Ambos contrariam a regra de textos só pelo catálogo.
- Recomendação: enviar código e parâmetros e traduzir no cliente, ou documentar a exceção no ADR-0036.

#### WEB-02-09 · baixo · confirmado · frases compostas por concatenação ou junção
- Ficheiros: `lib/people.tsx` L54 (`${t('people.loadFailed')} ${problemMessage(...)}`); `modules/finance/pages/AnnualReportPage.tsx` L166-178 (`items` juntos com `.join('; ')`); `modules/finance/pages/AccountsPage.tsx` L347 (`<strong>…</strong> {…}`).
- Problema: contraria a regra de não concatenar frases (ADR-0036 §1). O separador `'; '` é pontuação portuguesa fixa.
- Recomendação: usar uma chave com interpolação para cada frase e `Intl.ListFormat` para listas.

#### WEB-02-10 · baixo · confirmado · quatro geradores de chave de idempotência
- Ficheiros: `lib/idempotency.ts` L8-13 (`Math.random`, formato `key-…`); `lib/benefits.ts` L76-78 (`crypto.getRandomValues`, 32 hex); `modules/finance/pages/CardTools.tsx` L47 e `CardPaymentForm.tsx` L23 (`randomUUID` com fallback `Math.random`).
- Problema: a implementação duplicada e com `Math.random` contraria a reutilização do partilhado. Os formatos diferentes tornam impossível validar um padrão único.
- Recomendação: um único gerador, o de `lib/benefits.ts`, que é o único com entropia criptográfica; remover os outros.

#### WEB-02-11 · baixo · confirmado · `hasValue` repete `signOf`
- Ficheiros: `lib/refunds.ts` L47-48 (`hasValue`); `lib/format.ts` L120-129 (`signOf`, que diz para usar em vez de `Number(x) > 0`).
- Problema: a mesma verificação de valor não nulo em duas formas.
- Recomendação: substituir `hasValue(v)` por `signOf(v) !== 0`.

#### WEB-02-12 · baixo · confirmado · estado de carregamento não partilhado e cabeçalho some
- Ficheiro: `modules/finance/pages/AccountsPage.tsx` L61 (`<div className="empty">{t('loading')}</div>`, antes de qualquer cabeçalho).
- Problema: `AnnualReportPage.tsx` L91 usa o componente partilhado `Loading`. Aqui o título e o botão «Nova conta» desaparecem durante o carregamento, e o padrão de estados (DS 02 §3) não é seguido.
- Recomendação: usar `QueryState` ou `Loading` e manter o cabeçalho.

#### WEB-02-13 · baixo · plausível · teste do mês frágil perto da mudança de mês
- Ficheiro: `modules/finance/pages/BenefitCardsPage.test.tsx` L44.
- Problema: a rota mockada usa `new Date().toISOString().slice(0, 7)` (mês UTC). `modules/finance/pages/BenefitReport.tsx` L13 usa `currentMonth()` (fuso do agregado, via `todayIso`). Entre o fim do mês no fuso do agregado e a meia-noite UTC, o mock não coincide e o teste falha.
- Recomendação: obter o mês com `currentMonth()` (de `lib/format`).

#### WEB-02-14 · baixo · plausível · mês sem saldo tratado como zero no gráfico
- Ficheiro: `modules/finance/pages/BalanceTrendChart.tsx` L49 (`?? '0'`).
- Problema: quando uma moeda não existe num mês (por exemplo, conta aberta depois), o gráfico desenha um saldo zero, e a tabela L106 mostra «0,00». Isto é uma leitura de dados ausentes como saldo real.
- Recomendação: tratar a ausência como lacuna (ponto omitido ou marcado). Teste que cubra uma moeda que começa a meio da série.

#### WEB-02-15 · baixo · confirmado · teste de `loadInstallation` depende da rede
- Ficheiro: `lib/installation.test.ts` L35-43.
- Problema: faz um `fetch` real a `127.0.0.1:9`. Se houver um processo a escutar nessa porta, o teste falha; é um teste de integração disfarçado de unitário.
- Recomendação: simular o `fetch` com um rejeitado ou com um `AbortError`.

#### WEB-02-16 · baixo · plausível · campo de ano diverge do relatório apresentado
- Ficheiro: `modules/finance/pages/AnnualReportPage.tsx` L17-20 e L76-81.
- Problema: escrever «1999» ou apagar o campo deixa `year` no valor anterior, enquanto o campo mostra outro número. Não há aviso de ano inválido nem reposição ao sair do campo.
- Cenário: o utilizador escreve «1999», o campo mostra 1999 e o relatório continua a ser do ano atual.
- Recomendação: mostrar erro de ano fora do intervalo ou repor o campo ao sair.

#### WEB-02-17 · baixo · plausível · chave de lista pode colidir
- Ficheiro: `modules/finance/pages/AnnualReportPage.tsx` L186 (`key={`${r.fromCurrency}-${r.referenceDate}-${r.rate}`}`).
- Problema: duas fontes de taxa com a mesma data e o mesmo valor produzem chaves iguais, o que causa aviso do React e possível erro de renderização. O servidor pode devolver essa combinação, mas não verifiquei o contrato.
- Recomendação: usar o índice combinado com `source` ou um identificador da taxa.

#### WEB-02-18 · baixo · plausível · comparação de saldos como texto
- Ficheiro: `modules/finance/pages/AccountsPage.tsx` L393 (`current !== account.balance`).
- Problema: a comparação é textual. `'1000.00'` e `'1000.0000'` são o mesmo montante, mas a linha «previsto» aparece por engano. Depende de o servidor enviar sempre a mesma escala.
- Recomendação: comparar como decimais exatos, com uma função de `lib/format` ou `lib/amount`.

#### WEB-02-19 · baixo · plausível · classificação de cartões no ecrã de contas
- Ficheiro: `modules/finance/pages/AccountsPage.tsx` L64 (`a.type !== 'MEAL_BENEFIT'`).
- Problema: a decisão de que um tipo de conta não aparece nesta lista é uma regra de domínio no frontend (regra «Escrever regras de negócio no frontend»). Se a API mudar a classificação, o ecrã esconde ou mostra contas sem aviso.
- Recomendação: o servidor devolve a lista já filtrada ou um campo `listing`.

#### WEB-02-20 · baixo · plausível · duas fontes de locale
- Ficheiros: `modules/finance/pages/AccountsPage.tsx` L16 (`me.household.locale`), `lib/format.ts` (padrões com `installationLocale()`, por exemplo L66 e L87).
- Problema: a formatação usa `me.household.locale` em algumas páginas (35 ocorrências no código de produção) e a língua da instalação noutras. ADR-0048 define a língua por instância. Se os dois valores divergirem, o mesmo montante ou data aparece em formatos diferentes no mesmo ecrã.
- Recomendação: uma única fonte, a língua da instalação, ou documentar o uso de `household.locale` no ADR.

---

##### Cobertura

Lido por inteiro (28/28), com a ferramenta Read sem `offset`/`limit`:

- `apps/web/src/lib/format.ts`: lido por inteiro
- `apps/web/src/lib/idempotency.test.ts`: lido por inteiro
- `apps/web/src/lib/idempotency.ts`: lido por inteiro
- `apps/web/src/lib/installation.test.ts`: lido por inteiro
- `apps/web/src/lib/installation.ts`: lido por inteiro
- `apps/web/src/lib/investments.test.ts`: lido por inteiro
- `apps/web/src/lib/investments.ts`: lido por inteiro
- `apps/web/src/lib/people.test.tsx`: lido por inteiro
- `apps/web/src/lib/people.tsx`: lido por inteiro
- `apps/web/src/lib/permissions.ts`: lido por inteiro
- `apps/web/src/lib/problem-text.test.ts`: lido por inteiro
- `apps/web/src/lib/problem-text.ts`: lido por inteiro
- `apps/web/src/lib/refunds.ts`: lido por inteiro
- `apps/web/src/lib/today.test.ts`: lido por inteiro
- `apps/web/src/lib/use-cursor-paging.test.tsx`: lido por inteiro
- `apps/web/src/lib/use-cursor-paging.ts`: lido por inteiro
- `apps/web/src/main.tsx`: lido por inteiro
- `apps/web/src/modules/finance/pages/AccountsPage-states.test.tsx`: lido por inteiro
- `apps/web/src/modules/finance/pages/AccountsPage.test.tsx`: lido por inteiro
- `apps/web/src/modules/finance/pages/AccountsPage.tsx`: lido por inteiro
- `apps/web/src/modules/finance/pages/AnnualReportPage-details.test.tsx`: lido por inteiro
- `apps/web/src/modules/finance/pages/AnnualReportPage.test.tsx`: lido por inteiro
- `apps/web/src/modules/finance/pages/AnnualReportPage.tsx`: lido por inteiro
- `apps/web/src/modules/finance/pages/BalanceTrendChart.test.tsx`: lido por inteiro
- `apps/web/src/modules/finance/pages/BalanceTrendChart.tsx`: lido por inteiro
- `apps/web/src/modules/finance/pages/BenefitCardsPage-actions.test.tsx`: lido por inteiro
- `apps/web/src/modules/finance/pages/BenefitCardsPage-forms.test.tsx`: lido por inteiro
- `apps/web/src/modules/finance/pages/BenefitCardsPage.test.tsx`: lido por inteiro

Não lidos: nenhum.

Verificações de contexto (grep, não contam como leitura): usos de `translateError`, `generateIdempotencyKey`, `newIdempotencyKey`, `timeZone` em `format.ts`, `problemMessage`/`ErrorAlert` em `ui/feedback/messages.tsx`, `catalogRecord` (lazy, por isso não há achado sobre rótulos eager), `api.get` com `signal` (`lib/api.ts` L133), `conversionPolicy` na API, `BenefitReport.tsx` L13-17.

Pontos de dias anteriores (FIN-29, FIN-93, IMP-R01, IMP-R04, QR) não aparecem neste lote; não os verifiquei.

#### Revisão de frontend, lote 03 (apps/web, finance/pages)

Base: origin/main, só leitura (`/private/tmp/claude-501/s/905094575573/scratchpad/main-ro`). Nenhum teste foi corrido, nenhum ficheiro foi alterado.
Regras de referência: `/private/tmp/claude-501/s/905094575573/scratchpad/dia3/regras-frontend.md`.
Ficheiros em `apps/web/src/modules/finance/pages/` (linhas indicadas sem prefixo, salvo indicação).

##### Achados

Ordenados por severidade. «Confirmado» = prova vista no código; «plausível» = depende de comportamento de API, de cache ou de UX que não verifiquei.

#### WEB-03-01 (alto, confirmado no código; cenário depende de cache)
**Ficheiro:** `BudgetPage.tsx:266-267`, `:232-242`, `:146-148`. Teste: `BudgetPage.test.tsx:322-340`.
**Problema:** `LineCard` inicializa `storedLimit` e `value` só no primeiro render (`useState(() => …)`). A chave da linha é `line.categoryId` dentro de `CurrencySection`, que por sua vez tem chave por moeda. Quando o mês seguinte já está em cache do React Query, `budget` devolve dados de imediato, não há desmontagem (o ramo `!status` só desmonta quando não há dados) e as `LineCard` mantêm o estado do mês anterior.
**Cenário:** abrir dezembro (limite 200,00 em Alimentação), depois novembro (em cache, limite 150,00). Em novembro, «Editar limite» mostra 200,00. Guardar sem alterar envia `plannedAmount: '200'` para novembro, e o limite desse mês fica reescrito. `storedLimit` também não se atualiza depois de guardar.
**Recomendação:** incluir o mês na chave (`key={`${month}-${line.categoryId}`}`) ou inicializar `value` e `storedLimit` ao abrir a edição. Teste de regressão: navegar entre dois meses com valores diferentes em cache e verificar o campo ao editar. O teste atual só cobre o mês inicial.

#### WEB-03-02 (alto, confirmado: a regra existe no cliente)
**Ficheiro:** `BenefitCardsPage.tsx:823` (contas elegíveis para o pagamento misto), `:852` (`wouldOverdraw` decide o diálogo), `:954-963` (`cardShare`, com clamp a `'0'` em `:958`), `:966-979` (`subtractDecimal`, aritmética decimal própria), `:982-989` (`overdrawnBalance`, usado no texto «saldo após»).
**Problema:** a quota do cartão, a validação de saldo e o filtro de contas elegíveis são regras financeiras no cliente. AGENTS.md (Nunca) proíbe regras de negócio no frontend, e ADR-0017 diz que a API aceita a compra acima do saldo e é ela que calcula o saldo. O cliente tem ainda uma aritmética decimal própria, que pode divergir da do servidor.
**Cenário:** pagamento misto em que o outro meio excede o total: `cardShare` devolve `'0'` em vez de rejeitar, `wouldOverdraw` dá falso e nenhum aviso aparece. Com um saldo já alterado no servidor, `card.balance` vem de uma leitura anterior e o diálogo mostra um «saldo após» que não é o que a API vai gravar.
**Recomendação:** a API devolve a quota e o aviso de saldo (pré-cálculo sem gravar) e o cliente só apresenta. Mover para a API o filtro de contas elegíveis. Remover `cardShare`, `subtractDecimal` e `overdrawnBalance` do cliente. Não li os testes fora deste lote (p. ex. `benefit-purchase-guards.test.tsx`), por isso não afirmo que a regra não tem cobertura.

#### WEB-03-03 (médio, confirmado)
**Ficheiro:** `BudgetPage.tsx:288` e `:325` (`LineCard`), `:415` e `:433` (`LimitForm`). Teste: `BudgetPage.test.tsx:301-320`.
**Problema:** o erro é mostrado com `problem.detail ?? problem.title`, em bruto. `problemMessage` (`ui/feedback/messages.tsx:19-21`) usa primeiro `messageCode` pelo catálogo, e o resto do lote usa `ErrorAlert`. Isto contraria ADR-0036 §3 e as regras 7 e 8.
**Cenário:** a API devolve um código estável com `messageCode`, mas o cliente mostra o texto do servidor (ou uma mensagem por omissão do class-validator, em inglês). O teste `BudgetPage.test.tsx:301-320` fixa esse comportamento, porque espera o `detail` em bruto.
**Recomendação:** usar `ErrorAlert` ou `problemMessage` nos quatro sítios e corrigir o teste para verificar o código/catálogo.

#### WEB-03-04 (médio, confirmado)
**Ficheiro:** `BenefitImportConfirmation.tsx` (ficheiro inteiro, sem `UnsavedChangesGuard` nem `useIsDirty`). `BenefitImport.tsx:187` e `:213-229`: `dirty` só é passado a `BenefitImportFileStep`.
**Problema:** na etapa de confirmação não há guarda de alterações não guardadas (ADR-0044 §3). O botão «Cancelar» (`BenefitImportConfirmation.tsx:206`, `onClose`) e o fecho do ecrã perdem todas as escolhas sem aviso.
**Cenário:** o utilizador classifica 40 linhas (categoria, tipo, declarações) e carrega em «Cancelar». Todas as escolhas desaparecem sem aviso.
**Recomendação:** renderizar `UnsavedChangesGuard` também nesta etapa. Atenção: `useIsDirty` inclui `preview` e `readError`, por isso na confirmação ficaria sempre sujo logo após a pré-visualização. O `dirty` desta etapa deve comparar apenas as escolhas do utilizador com o estado inicial.

#### WEB-03-05 (médio, confirmado no código; cenário plausível)
**Ficheiro:** `BenefitCardsPage.tsx:168-180`, `:194-205`.
**Problema:** `if (overview.isLoading) return …` e `if (overview.isError) return <ErrorAlert/>` substituem a página inteira, incluindo o filtro «Ver cartões de» e qualquer formulário aberto. O filtro usa a chave `['benefit-cards', personId]`, por isso trocar de pessoa sem cache leva ao ramo de carregamento.
**Cenário:** o utilizador preenche «Novo cartão» e muda o filtro para uma pessoa cuja lista não está em cache. O formulário é desmontado e os dados perdem-se sem aviso. Em caso de erro, não há filtro nem botão «Novo cartão» e só um recarregamento recupera a página.
**Recomendação:** manter o cabeçalho e o filtro fora do ramo de carregamento e de erro (`QueryState` ou aviso dentro da secção), e usar `placeholderData: keepPreviousData` na consulta do overview.

#### WEB-03-06 (médio, confirmado)
**Ficheiro:** `BillSettlement.tsx:90`.
**Problema:** `formatDate(a.createdAt.slice(0, 10), locale)` corta a data UTC do instante. A regra 12 pede datas no fuso do agregado, e `todayIso` (`lib/format.ts:152-158`) já usa esse fuso.
**Cenário:** um ajuste registado a 1 de julho às 00:30 em Lisboa (30 de junho às 23:30 UTC) aparece como 30/06.
**Recomendação:** formatar o instante no fuso do agregado com um helper de `lib/format`, não por substring.

#### WEB-03-07 (médio, confirmado)
**Ficheiro:** `BenefitCardsPage.tsx:601`.
**Problema:** texto fixo em português fora do catálogo: `` ` · + ${…} de ${o.accountName}` `` (a preposição «de» e o «+» são literais). Regra 9 e ADR-0036 §1.
**Cenário:** num agregado com outro idioma, o movimento com pagamento misto mostra «de» em português.
**Recomendação:** chave de i18n com interpolação (ex.: `detail.otherPayment`).

#### WEB-03-08 (médio, plausível)
**Ficheiro:** `BenefitImport.tsx:55` (estornável), `:113-114` (pré-seleção), `:135-137` (tipo de linha pelo sinal), `:174-179` (`ready`). Espelha-se em `BenefitCardsPage.tsx:589` (estornável).
**Problema:** o cliente decide o que é despesa e o que é crédito a partir do sinal (`startsWith('-')`), que linhas começam pré-selecionadas, quando uma compra é estornável (`status !== 'CANCELLED' && reversibleAmount !== '0.000000'`, duplicado nos dois ficheiros) e o que está pronto a importar. Isto é regra de negócio no frontend.
**Cenário:** se a pré-visualização devolver o sinal de outra convenção, a linha aparece como crédito e a opção errada fica pré-selecionada. Se as duas cópias da regra de estornável divergirem, o botão «Estornar» aparece em movimentos que a API recusa.
**Recomendação:** a pré-visualização devolve `kind`, `preselect` e `reversible` por linha, e o cliente só apresenta.

#### WEB-03-09 (médio, plausível)
**Ficheiro:** `BenefitCardsPage.tsx:243-246` (trocar de cartão), `:508-517` e `:558-566` (trocar de ação). `UnsavedChangesGuard` só protege a navegação de rota (ADR-0044 §3).
**Problema:** escolher outra ação ou outro cartão desmonta o formulário em curso (`CardForm`, `TopUpForm`, `PurchaseForm`, `ReversalForm`) sem qualquer aviso, mesmo com campos preenchidos.
**Cenário:** o utilizador escreve um carregamento (valor e data) e carrega em «Comprar». O carregamento desaparece sem aviso.
**Recomendação:** confirmar quando o formulário está sujo antes de mudar de ação ou de cartão, ou preservar o estado do formulário enquanto a ação não muda.

#### WEB-03-10 (médio, plausível)
**Ficheiro:** `BenefitCardsPage.tsx:746-756` (`useMovement`), chave criada em `:748`.
**Problema:** a chave de idempotência é criada uma vez por formulário aberto e reutilizada em todas as submissões, mesmo que o corpo mude.
**Cenário:** a primeira tentativa falha por rede depois de o servidor gravar. O utilizador corrige o valor e reenvia com a mesma chave. Se a API devolver a resposta anterior para essa chave, o valor corrigido não é gravado e o formulário fecha como se estivesse tudo certo.
**Recomendação:** nova chave quando o corpo muda (ou por cada submissão recusada), após confirmar o contrato de idempotência da API.

#### WEB-03-11 (baixo, confirmado)
**Ficheiro:** `BenefitCardsPage.tsx:262` (`formatDate(s.validUntil)`), `:943` (`formatMoney(card.balance, card.currency)`).
**Problema:** sem o locale do agregado. Usam o locale por omissão da instalação (`lib/format.ts:52`, `:66`), enquanto o resto do ecrã usa `locale`.
**Cenário:** num agregado com locale diferente da instalação, datas e montantes do mesmo ecrã aparecem em formatos diferentes.
**Recomendação:** passar `locale` (em `PurchaseForm` é preciso recebê-lo como prop).

#### WEB-03-12 (baixo, plausível)
**Ficheiro:** `BenefitCardsPage.tsx:265`.
**Problema:** `card.validity.expired !== '0'` compara um montante em string com `'0'`, enquanto o resto do lote usa `'0.000000'` (`BenefitImport.tsx:55`, `BenefitCardsPage.tsx:589`). O formato depende da API.
**Cenário:** se a API devolver `'0.00'`, aparece «expirado 0,00».
**Recomendação:** usar `hasValue` (de `lib/refunds`, já usado no lote) ou `signOf`.

#### WEB-03-13 (baixo, confirmado)
**Ficheiro:** `BillSettlement.tsx:44-45`.
**Problema:** sem estado de carregamento. Enquanto `query` está pendente, `s` é `undefined`, `ErrorAlert error={undefined}` não renderiza nada (`ui/feedback/messages.tsx:34-36`), e a secção desaparece em silêncio. Regra 14.
**Recomendação:** `QueryState` ou um aviso «a carregar».

#### WEB-03-14 (baixo, confirmado)
**Ficheiro:** `BenefitCardsPage.tsx:59-117` (`Form`), `:119-126` (`Field`), `:390-461` (inputs crus).
**Problema:** o `Form` local reimplementa `FormCard` (`ui/patterns/FormCard.tsx`), que `BenefitImportFileStep` já usa com as mesmas props (`title`, `hint`, `dirty`, `error`, `pending`). Os campos usam `<input>`/`<select>` crus em vez de `TextField`, `SelectField` e `DecimalInput` da `ui/`. Divergência de comportamento garantida ao longo do tempo.
**Recomendação:** usar `FormCard` e os campos da `ui/`.

#### WEB-03-15 (baixo, confirmado)
**Ficheiro:** `BenefitCardsPage.tsx:224-283` e `:291-303`.
**Problema:** duas tabelas sem legenda nem `aria-label`, ao contrário do `DataTable` usado noutros ecrãs deste lote. Regra 15 e ADR-0043.
**Recomendação:** legenda ou `aria-label` nas duas tabelas.

#### WEB-03-16 (baixo, confirmado)
**Ficheiro:** `BenefitImport.tsx:8` e `:79`; `decode-statement.ts:4` (fora do lote; visto por grep).
**Problema:** `UNREADABLE_STATEMENT = i18next.t(…)` é avaliado ao carregar o módulo. Se o i18n não estiver inicializado nessa altura, ou se o idioma mudar depois, a mensagem fica com a chave ou com o idioma antigo.
**Recomendação:** função chamada no momento do erro, ou leitura do catálogo dentro do componente.

#### WEB-03-17 (baixo, confirmado)
**Ficheiro:** invalidações duplicadas: `BenefitImport.tsx:156-166`, `BenefitCardsPage.tsx:42-55`, `BillSettlement.tsx:30`, `BudgetPage.tsx:83-84`. Chaves sem prefixo: `['categories']` em `BenefitImport.tsx:53`, `BudgetPage.tsx:78`, `BenefitCardsPage.tsx:819`; `['bill-settlement', …]`, `['budget', …]`, `['benefit-report', …]` (ADR-0054 §2 e regra 2, para código novo).
**Problema:** listas de chaves copiadas em quatro sítios. Uma chave nova esquecida deixa dados desatualizados depois de gravar.
**Recomendação:** um helper de invalidação por domínio, com prefixo de aplicação. Não é urgente, mas facilita a migração do P5.

#### WEB-03-18 (baixo, confirmado: lacunas de teste)
**Ficheiro:** `CalendarPage-occurrences.test.tsx:101-113`; `BenefitReport.test.tsx` (ficheiro inteiro); `BudgetPage.test.tsx:114-115`.
**Problema:**
- Calendário: testa-se só o caminho «manter o evento». Nenhum teste prova que confirmar a remoção envia o DELETE (ação destrutiva).
- Relatório: não há teste de estado de erro (`QueryState`) nem de troca de mês (`setMonth`, `BenefitReport.tsx:25`).
- Orçamentos: `/1\D?000,00/` aceita duas formatações diferentes do milhar, e a asserção não prova qual é a esperada.
**Recomendação:** acrescentar os testes em falta; apertar a regex para a formatação do locale do agregado.

#### WEB-03-19 (baixo, confirmado)
**Ficheiro:** `BenefitImportConfirmation-lines.test.tsx:152-157`.
**Problema:** `getAllByRole('cell').some(c => c.textContent === '—')` é verdadeiro por causa da coluna «Repetida» (`BenefitImportConfirmation.tsx:143`), que mostra `'—'` nas linhas NEW. A asserção não prova que a célula de «Valor» da linha sem montante é `'—'`.
**Recomendação:** localizar a célula da coluna «Valor» da linha 5 e verificar o seu conteúdo.

#### WEB-03-20 (baixo, confirmado)
**Ficheiro:** `BenefitReport.tsx:17`, `BudgetPage.tsx:74`, `:274`, `:285`, `:408`.
**Problema:** o dia `15` é número mágico que representa o mês nas chamadas à API, repetido sem helper.
**Recomendação:** helper único do tipo `monthApiDate(month)`, com comentário sobre a razão (fuso).

##### Cobertura

Lido por inteiro (13/13):
- `apps/web/src/modules/finance/pages/BenefitCardsPage.tsx`: lido por inteiro, em quatro blocos (1-260, 261-520, 521-780, 781-1024).
- `apps/web/src/modules/finance/pages/BenefitImport.test.ts`: lido por inteiro.
- `apps/web/src/modules/finance/pages/BenefitImport.tsx`: lido por inteiro.
- `apps/web/src/modules/finance/pages/BenefitImportConfirmation-lines.test.tsx`: lido por inteiro.
- `apps/web/src/modules/finance/pages/BenefitImportConfirmation.tsx`: lido por inteiro.
- `apps/web/src/modules/finance/pages/BenefitImportDone.tsx`: lido por inteiro.
- `apps/web/src/modules/finance/pages/BenefitImportFileStep.tsx`: lido por inteiro.
- `apps/web/src/modules/finance/pages/BenefitReport.test.tsx`: lido por inteiro.
- `apps/web/src/modules/finance/pages/BenefitReport.tsx`: lido por inteiro.
- `apps/web/src/modules/finance/pages/BillSettlement.tsx`: lido por inteiro.
- `apps/web/src/modules/finance/pages/BudgetPage.test.tsx`: lido por inteiro, em dois blocos (1-190, 191-368).
- `apps/web/src/modules/finance/pages/BudgetPage.tsx`: lido por inteiro, em dois blocos (1-230, 231-457).
- `apps/web/src/modules/finance/pages/CalendarPage-occurrences.test.tsx`: lido por inteiro.

Não lidos: nenhum.

Fora do lote, só consultado por grep para contexto (não contam como lidos): `lib/format.ts`, `lib/amount.ts`, `lib/problem-text.ts`, `ui/feedback/messages.tsx`, `ui/patterns/FormCard.tsx`, `modules/finance/pages/decode-statement.ts`. Os outros testes de `BenefitCardsPage` existentes no módulo (`BenefitCardsPage*.test.tsx`, `benefit-purchase-guards.test.tsx`, etc.) não foram lidos.

Pontos de dias anteriores (FIN-29, FIN-93, IMP-R01, IMP-R04, QR): não aparecem no código deste lote, por isso não foram verificados aqui.

#### Achados lote 04: apps/web (finance/pages, calendário, cartões, consumo, contratos)

Revisão só de leitura sobre a raiz `/private/tmp/claude-501/s/905094575573/scratchpad/main-ro` (origin/main). Nenhum teste foi corrido e nada foi alterado no repositório. Caminhos abaixo são relativos a `apps/web/src/modules/finance/pages/` salvo indicação em contrário.

Legenda de marcas: «confirmado» = prova vista no código lido; «plausível» = depende de comportamento que não foi verificado neste lote (ex.: validação na API, componente partilhado).

##### Achados

#### WEB-04-01 (alto, confirmado): estado do detalhe do calendário passa de um evento para outro

- Ficheiro: `CalendarPage.tsx`, linhas 153-163 (`<EventDetail ... event={selected}>` sem `key`), 328 (`newDate` inicializado com `event.date` uma vez), 337 (`confirmingRemoval`), 406 (`disabled={!newDate || newDate === event.date}`), 447 (`MatchCharge` dentro de `EventDetail`), 470 (`transactionId` em `MatchCharge`).
- Problema: `openEvent` (linhas 80-83) só troca `selected`. Como `EventDetail` não tem `key` e fica na mesma posição do árvore, o React reutiliza a instância e o estado local sobrevive à troca de evento. Nada é reposto.
- Cenário 1 (remoção): o utilizador abre o evento manual A, carrega em «Remover evento» (fica «Confirmar remoção») e, sem fechar, clica no evento manual B na grelha. O painel mostra B já no passo de confirmação; um clique apaga B.
- Cenário 2 (mover): abre A (o campo «Mover» fica com a data de A) e depois B. O botão «Mover» fica ativo (a data de A é diferente da de B) e, ao carregar, move B para a data de A.
- Cenário 3 (ligar pagamento): A é uma cobrança esperada com movimento escolhido no seletor; ao abrir a cobrança B, o seletor continua com o movimento de A e «Ligar» associa esse movimento a B.
- Recomendação: `key={selected.id}` em `EventDetail` (e no `MatchCharge`/`DiscardCharge`), ou repor o estado em `openEvent`. Teste de regressão: abrir A, alterar estado, abrir B, verificar que o estado está limpo. Os testes de `CalendarPage.test.tsx` não cobrem a troca de evento.

#### WEB-04-02 (médio, confirmado): mensagens de erro do servidor mostradas em bruto

- Ficheiros: `CardsPage.tsx` linhas 68 e 95 (`error.detail ?? error.title` diretamente); `CardActions.tsx` linhas 60-61 e 69-72 (mesmo padrão).
- Problema: a mensagem vem do campo `detail`/`title` da API e não passa pelo catálogo (`problemMessage`/`catalogText` em `ui/feedback/messages.tsx` e `lib/problem-text`). Viola ADR-0036 §3 e as regras 7 e 8 (tradução por código, nunca texto do servidor ou do class-validator).
- Agravante: `CardsPage.test.tsx` linhas 188-206 asserta que o texto `detail` da API aparece no ecrã, o que codifica o padrão errado.
- Cenário: a API devolve 422 com `detail` em texto não catalogado; o utilizador vê essa frase técnica, e uma alteração de texto no servidor muda o ecrã sem passar pelo i18n.
- Recomendação: usar `problemMessage(error)` (ou o mesmo caminho do `ErrorAlert`) nos dois sítios; ajustar o teste para verificar o código/texto do catálogo.

#### WEB-04-03 (médio, confirmado): falha ao carregar faturas na linha de cartão fica muda

- Ficheiro: `CardLineChoice.tsx`, linhas 119-123 (query de `statements`, `enabled` só para PAYMENT) e 200 (`statements.data && statements.isError && <StaleDataAlert />`), 207-219 (opções).
- Problema: `StaleDataAlert` só aparece quando já existem dados (`data` anterior). Numa falha inicial, `data` é `undefined`, a condição é falsa e não há mensagem. O seletor de fatura fica só com «Adiantamento». O componente não mostra `statements.error` em lado nenhum.
- Cenário: o utilizador marca uma linha do cartão como «Pagamento»; o pedido de faturas falha; o seletor de fatura só tem «Adiantamento» e nenhuma explicação. Pode registar um adiantamento por engano em vez de pagar a fatura em aberto.
- Contraste: `CardPaymentForm.tsx` linhas 156-163 trata o caso (`statementsMissing`). Os testes `card-line-stale.test.tsx` e `misleading-states.test.tsx` (lidos só por grep) cobrem a falha em atualização, não a falha inicial desta linha.
- Recomendação: mostrar `ErrorAlert` quando `statements.isError` e não há dados, e distinguir «a carregar» de «sem faturas» como em `CardPaymentForm`. Teste de regressão com falha inicial.

#### WEB-04-04 (médio, confirmado): erros de carregamento escondidos no reembolso e nos movimentos por atribuir

- Ficheiro `CardTools.tsx`:
  - `CardRefundForm`, linhas 65-76: `categories` e `purchases` não mostram `error` salvo com `data` anterior (linhas 140 e 161, `data && isError`). Numa falha inicial, o seletor de categoria fica vazio com um campo `required` e nenhuma mensagem. O `FormCard` só recebe `save.error` (linha 126). A lista de compras fica vazia sem explicação.
  - `UnassignedMovements`, linhas 201-214 e 223: quando há `cursor` (página seguinte) ou dados já carregados, `list.error` nunca é apresentado (o `ErrorAlert` da linha 223 só mostra `assign.error`). O botão «Página seguinte» fica ativo, mas uma falha não mostra nada.
- Cenário 1: o pedido de categorias falha; o utilizador não consegue gravar o reembolso (categoria obrigatória) e não sabe porquê.
- Cenário 2: o utilizador clica em «Página seguinte» e o pedido falha; a secção fica com a lista anterior ou vazia, sem aviso.
- Recomendação: `ErrorAlert` para `categories.error`, `purchases.error` e `list.error` (com `StaleDataAlert` apenas para dados antigos). Regra 14 (estados de erro obrigatórios).

#### WEB-04-05 (médio, confirmado): formulário de novo cartão não é reposto depois de criar

- Ficheiro: `CardsPage.tsx`, linhas 42-44 (estado do formulário no componente da página), 59-65 (`onSuccess`: `setShowForm(false)` e `setName('')`), 78 (botão que alterna `showForm`).
- Problema: só o nome é reposto. `closingDay`, `dueDay`, `creditLimit`, `currency`, `paymentAccountId` e `holderPersonId` mantêm os valores do cartão anterior. Cancelar com o botão também não limpa nada.
- Cenário: cria o cartão «A» com limite 1500, titular P1 e conta de pagamento X. Ao carregar em «Novo cartão» para criar «B», o formulário já vem com limite 1500, titular P1 e conta X. Se o utilizador só escrever o nome e submeter, «B» é criado com os dados de «A» sem aviso.
- Recomendação: repor todos os campos em `onSuccess` e ao fechar o formulário (ou montá-lo com `key` novo a cada abertura). Teste: criar dois cartões seguidos e verificar o segundo corpo do POST.

#### WEB-04-06 (médio, confirmado): preço unitário de consumo arredondado para duas casas

- Ficheiro: `ConsumptionPanel.tsx`, linha 75 (`formatMoney(b.unitPriceNet, b.currency, locale)`).
- Problema: `formatMoney` (`lib/format.ts` 52-60) força as casas decimais da moeda (`minimumFractionDigits = maximumFractionDigits = minorUnits`), ou seja 2 para EUR. O preço unitário líquido (ex.: €/kWh) tem normalmente mais decimais. O teste (`ConsumptionPanel.test.tsx`, linhas 70-75) usa `'0.18'`, pelo que não apanha o problema.
- Cenário: a fatura tem `unitPriceNet` 0.1834; o ecrã mostra «0,18 €». Duas faturas com 0.1834 e 0.1801 aparecem iguais, e a comparação de preços deixa de ser possível.
- Recomendação: formatar o preço unitário com as casas decimais que a API devolve (formatação decimal, não de moeda), mantendo o contrato de string. Teste com valor de 4 casas.

#### WEB-04-07 (médio, plausível): seletor de conta de pagamento do cartão sem filtro de moeda

- Ficheiro: `CardsPage.tsx` linhas 121-127 (criação) e `CardActions.tsx` linhas 113-119 (edição). Comparar com `CardLineChoice.tsx` linha 193 e `CardPaymentForm.tsx` linha 70, que filtram por `a.currency === currency`.
- Problema: o seletor oferece contas ASSET de qualquer moeda para um cartão com outra moeda.
- Cenário: cartão em EUR com conta de pagamento em BRL; o pedido é aceite pela UI e a API decide. Não foi verificado se `cards` valida a moeda da conta de pagamento (só se encontrou um spec de criação com `paymentAccountId` e moeda EUR).
- Recomendação: filtrar pela moeda do cartão nos dois sítios, e confirmar a validação na API.

#### WEB-04-08 (médio, plausível): saldo disponível mostrado como zero quando não se conhece

- Ficheiro: `CardsPage.tsx`, linha 228 (`formatMoney(card.availableLimit ?? '0', ...)`), dentro do bloco `card.creditLimit &&` (linha 220).
- Problema: um `availableLimit` nulo com limite definido aparece como «Disponível 0,00 €». Um valor desconhecido é apresentado como zero (regra de «nunca inventar zero» da API para `withoutAmount`, e a mesma ideia no calendário).
- Cenário: a API devolve limite sem disponível calculado; o utilizador lê que o cartão está sem crédito.
- Recomendação: mostrar traço ou texto «desconhecido» quando `availableLimit` é nulo. Confirmar quando a API o devolve nulo com limite.

#### WEB-04-09 (médio, plausível): total anual de consumo na moeda da primeira fatura, com fallback fixo para EUR

- Ficheiro: `ConsumptionPanel.tsx`, linha 132 (`formatMoney(y.amount, data.bills[0]?.currency ?? 'EUR', locale)`).
- Problema: a linha anual é formatada com a moeda da primeira fatura da lista, e existe um literal `'EUR'` como fallback. A regra 11 (totais por moeda, sem somar EUR e BRL) não se aplica aqui porque a linha anual não traz moeda no modelo usado pelo componente (os fixtures de `ConsumptionPanel.test.tsx` linhas 109-125 também não a trazem).
- Cenário: um fornecedor com faturas em mais de uma moeda, ou com a primeira fatura em moeda diferente da do ano, mostra o total anual com moeda errada.
- Recomendação: a API devolver `currency` em cada linha anual (ou por moeda), e o componente não inventar a moeda nem usar literal.

#### WEB-04-10 (médio, plausível): filtro de moeda do calendário envia códigos parciais a cada tecla

- Ficheiro: `CalendarPage.tsx`, linha 144 (`onChange` do filtro «Moeda»: só converte para maiúsculas com 0 ou 3 caracteres; com 1 ou 2 grava `filters.currency` tal como está), linha 49 (`params.set(key, value)` para qualquer valor não vazio), linhas 54 e 60 (chaves de consulta dependem de `filters`).
- Problema: cada tecla com 1 ou 2 letras cria uma consulta com `currency=B` ou `currency=BR`.
- Cenário: o utilizador escreve «BRL»; são enviados pedidos com `currency=B` e `currency=BR`. Se a API rejeitar códigos que não são ISO 4217 de três letras, aparece erro (`ErrorAlert`) durante a escrita.
- Não verificado: a validação do parâmetro `currency` no endpoint do calendário.
- Recomendação: aplicar o filtro só com três letras (ou valor vazio), ou com `debounce`, e não enviar códigos incompletos.

#### WEB-04-11 (médio, plausível): chave de idempotência reutilizada com corpo alterado

- Ficheiro: `CardPaymentForm.tsx`, linha 51 (`idempotencyKey` por abertura do formulário), linhas 82-94 (corpo do pedido) e 103-108 (`pay.reset` ao mudar conta, montante ou data).
- Problema: a mesma chave segue com um corpo diferente quando o utilizador muda montante, fatura ou conta depois de uma recusa (por exemplo o 409 `CARD_PAYMENT_BANK_EXPENSE`). O comentário «sending it twice pays once» pressupõe o mesmo pedido.
- Cenário: o primeiro pedido falha com 409; o utilizador corrige o montante e volta a submeter com a mesma chave. Se o servidor devolver o resultado do primeiro pedido (ou aceitar o novo montante sem verificar), o registo fica inconsistente com o que o utilizador vê. Depende do comportamento da API para chaves repetidas com corpo diferente.
- Recomendação: gerar nova chave quando o corpo muda (ou quando a recusa é anterior), e confirmar a regra do servidor para chave repetida com corpo diferente.

#### WEB-04-12 (médio, plausível): regras de decisão do pagamento de cartão duplicadas no frontend

- Ficheiro: `CardLineChoice.tsx`, função `cardSelection` (linhas 27-56), em particular a linha 30 (REFUND exato sem declaração de movimento separado fica «incomplete») e a linha 44 (adiantamento exige `allowExcess`). Também `CardPaymentForm.tsx` linhas 114-115 (quando mostrar o aviso de conflito).
- Problema: a decisão de o que está completo ou o que é permitido é uma regra de negócio no frontend, contra a regra «nenhuma regra de negócio no frontend». Se o servidor já valida, a cópia pode divergir; se não valida, o estado «incomplete» é a única barreira.
- Recomendação: o frontend só mostra o que o servidor indica (por exemplo, um `status` de elegibilidade por linha). Se a regra já estiver no servidor, remover a cópia e confiar na resposta. Verificar a validação no endpoint de `card-statement import`.

#### WEB-04-13 (baixo, confirmado): erros de carregamento silenciosos em categorias e nomes

- Ficheiros: `ContractPartiesAndPrice.tsx` linhas 44-52 (lista de categorias vazia quando `categories.isError`, sem mensagem); `CalendarPage.tsx` linhas 675 e 718-719 (`name()` devolve `'…'` para sempre se a lista de categorias ou contratos falhar, sem aviso).
- Cenário: o pedido de categorias falha; o contrato é gravado sem categoria aparente, e o calendário mostra «…» nas linhas da projeção.
- Recomendação: `ErrorAlert`/`StaleDataAlert` nestes pontos, como nos casos de WEB-04-04.

#### WEB-04-14 (baixo, confirmado): rascunho de edição de cartão não é reposto e nasce de props antigas

- Ficheiro: `CardActions.tsx`, linhas 13-17 (estado inicializado uma vez a partir de `card`), 14 (`storedLimit` fixo na montagem), 74-75 (cancelar só alterna `editing`) e 63 (`useIsDirty` sobre os valores).
- Problema: depois de «Cancelar», os valores editados ficam e reaparecem na próxima abertura, sem indicação. Depois de uma gravação ou de uma atualização do cartão a partir do servidor, `storedLimit` e os campos continuam com os valores da montagem. `toApiDecimal(limit, ..., storedLimit)` usa esse valor antigo.
- Cenário: o utilizador escreve um limite, cancela e reabre: vê o valor que já não é o gravado, sem aviso.
- Recomendação: repor o estado ao abrir a edição (ou montar o formulário com `key` a cada abertura). Teste: editar, cancelar, reabrir e verificar que o valor é o do servidor.

#### WEB-04-15 (baixo, confirmado): texto fixo e frases montadas fora do catálogo

- `CalendarPage.tsx` linha 451: `label={`${event.title} de ${formatDate(...)}`}` é texto em português fixo (o « de » fica fora de `t()`). Regra 9.
- `CardTools.tsx` linhas 107-110: o aviso de reembolso junta três chaves traduzidas (`done`, `linked`, `unidentified`) numa só frase.
- `CardTools.tsx` linhas 269-270: `t('closing')` + `t('willCreate')` + `'.'` fixo; a pontuação fica fora do catálogo.
- Recomendação: uma chave por frase completa, com interpolação de parâmetros. Regra 9 (sem concatenar frases).

#### WEB-04-16 (baixo, confirmado): número mágico 365 para decidir se um ano está completo

- Ficheiro: `ConsumptionPanel.tsx` linha 129 (`y.coveredDays < 365`).
- Problema: a regra de ano parcial está no frontend com um literal. Não tem em conta anos bissextos: um ano bissexto com 365 dias cobertos (falta 1 dia) não é marcado como parcial.
- Recomendação: a API indicar `partial` por linha; se ficar no frontend, usar constante com nome e cálculo com o calendário.

#### WEB-04-17 (baixo, plausível): texto do servidor mostrado no lugar da chave de catálogo

- Ficheiro: `ConsumptionPanel.tsx` linha 97 (`reason: c.reason ?? ''`).
- Problema: `c.reason` é uma string produzida no servidor (`api/.../consumption-series.ts` linhas 110-125, via `textOrCode`). Se o catálogo não tiver o código, o ecrã mostra o próprio código. O contrato é diferente do de `CardLineChoice` (`reasonText(code, params)`), o que é inconsistente.
- Recomendação: a API devolver `reason` como `{ code, params }` e o frontend traduzir com `reasonText`.

#### WEB-04-18 (baixo, confirmado): código duplicado e comentário órfão

- `CardPaymentForm.tsx` linha 23 e `CardTools.tsx` linha 47: `newKey` duplicado, com fallback para `Math.random` na chave de idempotência. Extrair para `lib/`.
- `CardPaymentForm.tsx` linha 24: comentário `/** "13.000000" → "13.00", ... */` não documenta nenhuma função (a função não existe neste ficheiro) e fica colado ao `JSDoc` do componente. Remover ou mover.

#### WEB-04-19 (baixo, plausível): parâmetros de consulta sem `encodeURIComponent`

- `MatchCharge` (`CalendarPage.tsx` linha 477: `cursor=${pageParam}`) e `CardPaymentForm.tsx` linha 79 (`fromAccountId`, `amount`, `date` por interpolação). `CardTools.tsx` usa `URLSearchParams` (correto).
- Risco: um cursor opaco com `+` ou `=` chega mal formado ao servidor. Baixo enquanto os valores forem identificadores UUID.
- Recomendação: `URLSearchParams` em todos os sítios.

#### WEB-04-20 (baixo, confirmado): testes com asserções fracas

- `ConsumptionPanel.test.tsx` linhas 40-46: «renders nothing» espera 20 ms com `setTimeout` e verifica ausência de `section`. Passa também antes de a resposta chegar (falso positivo e temporização arbitrária).
- `CardsPage.test.tsx` linhas 377-391: «Pagar cartão» só verifica `aria-expanded`; não confirma que o formulário de pagamento aparece.
- `CategoryTable.test.tsx`: o formatador é um stub (`${v} EUR`); o teste verifica a ligação e não o formato de dinheiro. Aceitável como teste de ligação.
- Falta cobertura de: troca de evento no calendário (WEB-04-01), reposição do formulário de cartão (WEB-04-05), falha inicial de faturas e categorias (WEB-04-03/04), precisão do preço unitário (WEB-04-06).

#### WEB-04-21 (baixo, plausível): checkbox de «confirmar data passada» aparece sem data

- Ficheiro: `ContractPriceChange.tsx` linha 36 (`priceFrom < todayIso()`).
- Problema: com `priceFrom` vazio, `'' < '2026-…'` é verdadeiro e a caixa de confirmação aparece sem data escolhida (se o pai inicializar com `''`; não verificado, o estado vem de `ContractPartiesAndPrice`/pai fora do lote).
- Também: a regra «período passado exige confirmação» é só visual; confirmar que a API a aplica no servidor.
- Recomendação: mostrar a caixa só com data válida; a validação fica no servidor.

#### WEB-04-22 (baixo, confirmado): tabelas sem legenda acessível

- `ConsumptionPanel.tsx` linhas 49-79 e 108-140: tabelas sem `<caption>` nem `aria-label` (a secção tem `aria-labelledby`, mas a tabela não). `CalendarPage.tsx` linhas 697-731 (projeção) também. ADR-0043 e regra 18. Usar `DataTable` (já usado noutros ecrãs com `caption`).
- `ConsumptionPanel.tsx` linha 134: `{actual} / {estimated} / {unknown}` sem legenda da ordem.

#### WEB-04-23 (baixo, plausível): validação do montante só no botão «Terminar série»

- Ficheiro: `CalendarPage.tsx` linhas 562 (`amountReadable`) e 643 (só o botão «Terminar série» a usa). O envio normal (linha 598, `save.mutate(false)`) não verifica `amountReadable`; `toApiDecimal` (linha 574) é chamado dentro de `mutationFn` e pode lançar.
- Não verificado: se `FormCard`/`MoneyField` já bloqueiam montante inválido. Se não bloquearem, o erro sai como exceção genérica.
- Recomendação: verificar `amountReadable` no envio, ou confirmar que `MoneyField` o garante.

##### Observações sobre pontos de dias anteriores (não são achados deste lote)

- **FIN-29 («Realizado» nunca preenchido):** neste lote não se confirma. A projeção (`CalendarPage.tsx` linhas 727 e 708) mostra `realized`, e a API preenche-o com a soma dos montantes `PAID` (`apps/api/src/modules/finance/calendar/events.ts` linhas 219-243). O ponto pode referir-se a outro caminho; não foi verificado fora deste lote.
- **FIN-93, IMP-R01, IMP-R04, aprovação/rejeição QR:** nenhum destes ficheiros pertence ao lote 04; não foram avaliados.

##### Cobertura

Lido por inteiro (14 de 14), com a ferramenta Read sem `offset`/`limit` (ficheiros inteiros devolvidos):

- `CalendarPage.test.tsx` (294 linhas): lido por inteiro
- `CalendarPage.tsx` (735 linhas): lido por inteiro
- `CardActions.tsx` (133 linhas): lido por inteiro
- `CardLineChoice.tsx` (234 linhas): lido por inteiro
- `CardPaymentForm.tsx` (213 linhas): lido por inteiro
- `CardTools.tsx` (291 linhas): lido por inteiro
- `CardsPage.test.tsx` (392 linhas): lido por inteiro
- `CardsPage.tsx` (251 linhas): lido por inteiro
- `CategoryTable.test.tsx` (31 linhas): lido por inteiro
- `CategoryTable.tsx` (22 linhas): lido por inteiro
- `ConsumptionPanel.test.tsx` (132 linhas): lido por inteiro
- `ConsumptionPanel.tsx` (145 linhas): lido por inteiro
- `ContractPartiesAndPrice.tsx` (119 linhas): lido por inteiro
- `ContractPriceChange.tsx` (44 linhas): lido por inteiro

Não lido por inteiro (contexto, não conta como cobertura do lote): `apps/web/src/lib/format.ts` (`formatMoney`, `todayIso`), `apps/web/src/lib/amount.ts` (`amountRule`), `apps/web/src/ui/feedback/messages.tsx`, `apps/web/src/lib/problem-text.ts`, `apps/api/src/modules/finance/calendar/events.ts` (trecho 185-250), `apps/api/src/modules/finance/bills/consumption-series.ts` (trecho 95-130), `apps/api/src/shared/error-catalog.ts` (trecho 108-115), e os testes `card-line-stale.test.tsx`, `card-stale-data.test.tsx`, `misleading-states.test.tsx` (só grep).

Não lidos: nenhum ficheiro da lista do lote.

##### Severidade (contagem)

- Alto: 1 (WEB-04-01)
- Médio: 11 (WEB-04-02 a WEB-04-12), dos quais confirmados: 02, 03, 04, 05, 06; plausíveis: 07, 08, 09, 10, 11, 12
- Baixo: 11 (WEB-04-13 a WEB-04-23), dos quais plausíveis: 17, 19, 21, 23
- Total: 23

#### Achados do lote 05 (apps/web, módulo finance/pages)

Revisão só de leitura sobre origin/main (raiz `main-ro`). Nada foi alterado, nenhum teste foi corrido.
Caminhos abreviados: `CP` = `apps/web/src/modules/finance/pages/ContractsPage.tsx`; `CEF` = `CorrectExpenseForm.tsx`; `CTF` = `ContractTermsFields.tsx`.
Os ficheiros de teste são citados como `*.test.tsx` na mesma pasta.

Resumo por severidade: crítico 0, alto 0, médio 7, baixo 11 (total 18).

Nota sobre os pontos de dias anteriores: FIN-29, FIN-93, IMP-R01, IMP-R04 e a pilha QR não aparecem neste lote (o formulário de correção `CEF` não é o formulário de compra de FIN-93, e o calendário não está aqui). Não foram verificados.

---

##### Achados

#### WEB-05-01: a proteção de alterações não guardadas ignora campos editáveis do formulário de correção
- **Severidade:** médio
- **Marca:** confirmado
- **Ficheiro:** `apps/web/src/modules/finance/pages/CorrectExpenseForm.tsx`, linha 67
- **Descrição:** `dirty = amount !== … || description !== … || reason !== ''`. Os campos `date`, `categoryId` e `merchantName` (linhas 41, 40, 42 e os seus `onChange` nas linhas 96, 104 e 115) não entram no cálculo. O `FormShell` recebe esse `dirty` e é ele que monta o `UnsavedChangesGuard`.
- **Cenário de falha:** o utilizador troca só a categoria e a data, depois carrega em Cancelar (ou navega para outra página). Não aparece o aviso de alterações não guardadas e as alterações perdem-se em silêncio.
- **Recomendação:** calcular `dirty` sobre todos os campos, por exemplo com `useIsDirty([amount, description, categoryId, date, merchantName, reason])`, como já se faz em `CP` (linha 220). Acrescentar um teste que altere só a categoria e verifique que o guarda fica ativo.

#### WEB-05-02: o formulário de contrato não considera o tipo de fidelização como alteração
- **Severidade:** médio
- **Marca:** confirmado
- **Ficheiro:** `CP`, linhas 454 (estado `lockPreset`) e 508 (`dirty`)
- **Descrição:** `dirty = useIsDirty([JSON.stringify(f), priceFrom, confirmPast])`. O `lockPreset` é estado separado, fora de `f`. Quando o utilizador escolhe um preset fixo (6, 12 ou 24 meses) em `CTF` (linha 50 só altera `f` para `CUSTOM`), `f` pode ficar igual e `dirty` continua falso.
- **Cenário de falha:** num contrato existente, o utilizador muda só «Fidelização» para «12 meses» e carrega em Cancelar. Não há aviso, e a escolha perde-se.
- **Recomendação:** incluir `lockPreset` na lista de `useIsDirty`. Teste: alterar só o preset e verificar que `dirty` fica verdadeiro.

#### WEB-05-03: histórico de preços formata montantes e datas de forma diferente do resto do ecrã e concatena fragmentos traduzidos
- **Severidade:** médio
- **Marca:** confirmado
- **Ficheiro:** `CP`, componente `PriceHistory`, linhas 580-587
- **Descrição:**
  - Linha 580: `t('priceHistory.since', { date: v.effectiveFrom })` passa a data ISO crua (`2026-01-01`). Na linha 585, `discountEndsOn` também vai em ISO. O resto do ecrã usa `formatDate` (linhas 152, 161, 977).
  - Linhas 583, 585 e 587: os montantes passam por `editable(...)` e saem com ponto decimal e código de moeda («39.90 EUR»), enquanto a linha 147 usa `formatMoney` («39,90 €»).
  - Linhas 583-587 montam frases com template strings e concatenação de fragmentos traduzidos (`${t(...)}${...}`), o que vai contra a regra 9 (sem concatenar frases).
  - O teste `ContractsPage-states.test.tsx`, linhas 284-286, fixa o texto «Desde 2026-01-01: 39.90 EUR, desconto 5.00 até 2026-06-30…», ou seja, o comportamento atual está a ser validado como correto.
- **Cenário de falha:** o utilizador vê na linha de um contrato «39,90 €» e, no histórico de preços do mesmo contrato, «39.90 EUR» e «2026-01-01». Os formatos não batem, e a data ISO não é a que o resto da app mostra.
- **Recomendação:** usar `formatMoney` e `formatDate` com o `locale` do agregado e mover a frase inteira para uma chave de catálogo com interpolação. Atualizar o teste de `states` em conformidade.

#### WEB-05-04: textos de conferência e de histórico vindos do servidor são mostrados tal como chegam
- **Severidade:** médio
- **Marca:** confirmado (renderização); violação de ADR-0036 plausível porque o ADR está proposto (pendência P2 das regras do lote)
- **Ficheiros:** `CP`, linhas 961-963 (`finding.title` e `finding.explanation`), 966-970 (`r.notes`) e 624 (`h.changes`, texto do histórico do contrato)
- **Descrição:** o comentário das linhas 27-28 diz que «as explicações vêm da API; este ecrã só as mostra». Na prática, o frontend renderiza frases em português que o servidor monta, com montantes formatados por ele (por exemplo, `ContractsPage.test.tsx` linha 75: «Contratado 39.90 EUR, debitado 49.90 EUR: diferença de 10.00 EUR»). Isto contraria a regra 7 (o frontend traduz pelo catálogo a partir de códigos e não interpreta frases) e a regra 9 (textos visíveis via i18n). Também contraria a regra 10, porque os montantes saem sem formatação de locale.
- **Cenário de falha:** com outro idioma de instalação ou de agregado, as explicações continuam em português e com ponto decimal. Num registo com texto mal formado, o ecrã mostra o texto tal como veio, sem tradução.
- **Recomendação:** o servidor devolver códigos estáveis e parâmetros (montantes como decimais e datas ISO), e o frontend montar a frase pelo catálogo. Se a decisão for manter o texto do servidor, registar isso num ADR, porque o ADR-0036 é proposto e ainda não está aceite.

#### WEB-05-05: histórico do contrato sem estados de carregamento nem de vazio
- **Severidade:** médio
- **Marca:** confirmado
- **Ficheiro:** `CP`, componente `History`, linhas 603-636, em particular a linha 617
- **Descrição:** `if (changes.length === 0 && !history.hasNextPage) return <ErrorAlert error={history.error} />;`. Enquanto a primeira página carrega, não há `isLoading` e `history.error` é `undefined`, por isso o componente não mostra nada. Quando a primeira página chega sem alterações registáveis, também não mostra nada. A regra 14 exige estados de carregamento, vazio e erro. O `ProviderHistory` (linhas 354-356) tem os três, o que mostra que o padrão existe e não foi aplicado aqui.
- **Cenário de falha:** o utilizador abre a edição de um contrato sem alterações registadas e a secção «Histórico» não diz nada, nem «a carregar» nem «sem alterações». Pode concluir que a secção falhou ou que não existe.
- **Recomendação:** acrescentar tratamento de `isLoading` (texto de carregamento) e uma mensagem de vazio, como em `ProviderHistory`. Acrescentar teste para o estado vazio do histórico de contrato, que hoje não existe.

#### WEB-05-06: candidatos a débito filtrados no cliente, sem pesquisa com atraso (debounce) e com uma regra de negócio no frontend
- **Severidade:** médio
- **Marca:** confirmado (código); impacto no utilizador plausível
- **Ficheiro:** `CP`, `useDebitOptions`, linhas 643-655; `DebitSelect`, linhas 716-719 e 735-744
- **Descrição:**
  - Linha 655: `options = items.filter((t) => t.currency === currency && !t.reversalOfId)`. A escolha do que é um débito candidato (moeda, estorno) é uma regra de negócio no frontend, o que a regra de «nunca» proíbe. O servidor já recebe `kind=EXPENSE` e `limit=200` sem filtrar por moeda.
  - Como o filtro é feito depois da paginação, uma página de 200 despesas em BRL pode ter zero em EUR. A mensagem das linhas 737-738 (chave `debit.noneOnPage`) diz que não há débitos nesta página, mas o utilizador precisa de carregar várias páginas para ver os débitos.
  - Linhas 716-719: cada tecla na pesquisa dispara um novo pedido e repõe o cursor, sem atraso.
  - Linhas 735-744: a mensagem de «nenhum débito» aparece mesmo quando a consulta falhou (o erro só é mostrado no topo do `Checks`, linha 784).
- **Cenário de falha:** a conta tem muitas despesas em BRL. O utilizador abre «Débito sem fatura» em EUR, vê «não há débitos neste página» e tem de clicar em «Próxima página» várias vezes. Ao escrever «Netflix» na pesquisa, saem um pedido por letra.
- **Recomendação:** pedir ao servidor a moeda e a exclusão de estornos (filtros do endpoint), com um pedido por pesquisa com atraso. Mostrar a mensagem de vazio só quando a consulta teve sucesso.

#### WEB-05-07: `CP` é um ficheiro de 1036 linhas com dez componentes e padrões duplicados
- **Severidade:** médio
- **Marca:** confirmado
- **Ficheiro:** `CP`, linhas 1-1036. Componentes no mesmo ficheiro: `ContractsPage` (50), `Providers` (175), `ProviderHistory` (342), `ContractForm` (411), `PriceHistory` (572), `History` (603), `useDebitOptions` (639), `DebitSelect` (678), `Checks` (763), `BillPayments` (856, exportado), `AuditPanel` (883).
- **Descrição:** `ProviderHistory` (linhas 342-387) e `History` (603-636) são quase o mesmo `useInfiniteQuery` com cursor e «Mostrar mais», e os dois mantêm o mesmo tipo de estados. O cursor de paginação e os botões «Primeira/Próxima página» estão no `DebitSelect` (745-758) e não são reaproveitados. A regra de componentes gigantes do projeto pede separação por responsabilidade. Como o projeto tem um só mantenedor, esta dimensão pesa mais.
- **Cenário de falha:** uma correção ao padrão de paginação tem de ser feita em dois sítios (e já divergiu: `History` tem o estado vazio em falta, ver WEB-05-05).
- **Recomendação:** separar por secção (fornecedores, contratos, conferência, histórico) e extrair um hook único de histórico paginado.

#### WEB-05-08: o código de país é normalizado só na edição do fornecedor
- **Severidade:** baixo
- **Marca:** confirmado
- **Ficheiro:** `CP`, linha 201 (`country.toUpperCase()` no PATCH) e linha 207 (`country || undefined` no POST)
- **Descrição:** a criação não converte para maiúsculas, a edição converte. O teste `ContractsPage-form-fields.test.tsx` (linhas 201-215) só cobre o PATCH. Se a API não normalizar, o mesmo fornecedor pode ficar com «pt» ou «PT» conforme foi criado ou editado.
- **Recomendação:** usar a mesma normalização nos dois casos (ou deixá-la à API, nos dois). Acrescentar teste para o POST.

#### WEB-05-09: estado de conferência sem valor por omissão
- **Severidade:** baixo
- **Marca:** confirmado (código); o disparo depende de a API devolver um estado novo (plausível)
- **Ficheiro:** `CP`, linhas 929 e 955; `apps/web/src/lib/contracts.ts`, linha 93 (`AUDIT_STATUS`)
- **Descrição:** `AUDIT_STATUS[r.status]` não tem fallback. Se o servidor devolver um estado que o mapa não conhece, `status` é `undefined` e `status.badge`/`status.label` lançam erro e derrubam o ecrã. Na linha 159, `FREQUENCY_LABELS[c.frequency] ?? c.frequency` já tem fallback, o que mostra que o padrão existe.
- **Recomendação:** fallback explícito («estado desconhecido» traduzido) ou validação do contrato da API na fronteira.

#### WEB-05-10: código de ação do histórico de fornecedor mostrado tal como chega
- **Severidade:** baixo
- **Marca:** confirmado
- **Ficheiro:** `CP`, linha 364 (`: e.action`, fallback que mostra o código bruto); `ContractsPage-states.test.tsx`, linhas 208-231
- **Descrição:** para ações fora do mapa, o ecrã mostra o código (`provider.merged`). O teste fixa esse comportamento como esperado. Isto é uma string técnica visível ao utilizador, fora do catálogo (regras 7 e 9).
- **Cenário de falha:** uma ação nova do servidor aparece no ecrã como «provider.merged», em inglês e com ponto.
- **Recomendação:** mostrar uma frase genérica traduzida («Alteração registada») e deixar o código apenas no registo técnico. Atualizar o teste.

#### WEB-05-11: chaves de lista instáveis ou duplicáveis
- **Severidade:** baixo
- **Marca:** plausível
- **Ficheiros:** `CP`, linha 623 (`key={h.occurredAt}` no histórico do contrato); linha 961 (`key={finding.type}`); linha 967 (`key={note}`)
- **Descrição:** o histórico usa a data como chave. Se uma só gravação gerar duas entradas de auditoria com o mesmo `occurredAt` (por exemplo, preço e tolerância alterados no mesmo PATCH), há chaves duplicadas. O React avisa e pode repetir ou omitir linhas. A mesma situação pode ocorrer nas conferências com dois achados do mesmo tipo e em notas repetidas.
- **Recomendação:** chave composta (índice mais data, ou id de auditoria se existir na API). Para achados, usar o índice ou um id.

#### WEB-05-12: datas do histórico de fornecedor com UTC cortado e sem o locale do agregado
- **Severidade:** baixo
- **Marca:** plausível
- **Ficheiro:** `CP`, linha 363 (`formatDate(e.occurredAt.slice(0, 10))`, sem `locale`), linha 624 (`h.occurredAt.slice(0, 10)`, sem `formatDate`)
- **Descrição:** `occurredAt` é um instante em UTC. Cortar os primeiros dez caracteres dá o dia UTC, e não o dia civil do agregado. Uma alteração feita logo após a meia-noite do fuso do agregado pode aparecer com o dia anterior. A linha 363 também não recebe o `locale` do agregado (todas as outras chamadas a `formatDate` recebem), por isso usa o da instalação.
- **Recomendação:** converter o instante para o dia civil do agregado (o `todayIso` já usa o fuso do agregado, ver `apps/web/src/lib/format.ts`, linha 152) e passar o locale.

#### WEB-05-13: a visibilidade da correção repete regras de negócio do servidor
- **Severidade:** baixo
- **Marca:** confirmado
- **Ficheiro:** `CEF`, linhas 13-22 (`canCorrect`)
- **Descrição:** a função repete as condições do servidor (sem parcelamento, sem estorno, sem cancelamento, uma só conta de tipo ASSET). O comentário diz que o servidor decide e que o frontend só esconde. Mesmo assim, é uma cópia da regra no frontend, e a regra proíbe escrever regras de negócio no frontend. Se o servidor mudar e esta função não, aparece o botão para ações que falham, ou esconde-se uma correção permitida.
- **Recomendação:** o servidor devolver uma flag de «pode corrigir» por transação, e o frontend usar essa flag.

#### WEB-05-14: estado de erro redundante e asserções não nulas sem proteção
- **Severidade:** baixo
- **Marca:** confirmado
- **Ficheiros:** `CEF`, linhas 44, 63 e 76 (`errorStatus` repete `mutation.isPending` e `mutation.error`); linhas 19 e 49 (`accounts[0]!`); `CP`, linha 909 (`audit.data!.currency`) e o comentário da linha 906, que fala de `r` quando o código usa `audit.data!`
- **Descrição:** o estado `errorStatus` duplica o que o `useMutation` já expõe, e pode divergir (por exemplo, `pending` sem `isPending` após um erro). As asserções `!` são seguras hoje por causa de condições noutros pontos, mas um refactor pode tornar a chamada inválida sem aviso. O comentário da linha 906 está desatualizado.
- **Recomendação:** derivar o estado de `mutation.status` e `mutation.error`. Substituir os `!` por guardas explícitas e corrigir o comentário.

#### WEB-05-15: `lockInMonths` não é limpo quando o preset passa a «sem fidelização» ou «personalizada»
- **Severidade:** baixo
- **Marca:** plausível (depende de como a API trata o campo ausente)
- **Ficheiro:** `CP`, linhas 404-409 (`lockInFieldsFor`) e 485
- **Descrição:** com preset `NONE`, a função envia só `lockInUntil: null`. Com `CUSTOM`, envia só a data. `lockInMonths` não é enviado, por isso um contrato que tinha 12 meses pode continuar com esse valor no servidor. O `lockPresetOf` (linha 389) depende de `lockInUntil`, pelo que a UI volta a mostrar «sem fidelização», mas os dados ficam inconsistentes.
- **Recomendação:** enviar `lockInMonths: null` nos casos `NONE` e `CUSTOM` na edição, ou confirmar que a API limpa o campo. Acrescentar teste.

#### WEB-05-16: testes com asserções fracas, esperas fixas e nomes que não correspondem ao que verificam
- **Severidade:** baixo
- **Marca:** confirmado
- **Ficheiros e linhas:**
  - `DashboardPage.test.tsx`, linha 207: `getAllByText(...).length > 0` não distingue o valor certo de um valor errado.
  - `DashboardPage.test.tsx`, linhas 104-114: o teste acopla-se a classes CSS (`badge badge--neutral`) em vez de ao texto acessível.
  - `ContractsPage.test.tsx`, linha 54: o nome «shows the three levels…» não corresponde ao que se verifica (dois elementos).
  - `ContractsPage-edit-state.test.tsx`, linhas 84-88, e `ContractsPage-form-fields.test.tsx`, linhas 245-247: esperas com `setTimeout` de 20 ms para afirmar que algo não aparece. São frágeis e podem passar sem teste real.
  - `CorrectExpenseForm.test.tsx`: nenhum teste verifica o `amount` nem a `currency` enviados, nem o aviso de alterações não guardadas. O fluxo de sucesso confirma só data, categoria e estabelecimento.
  - Sem teste para o estado vazio do histórico de contrato (WEB-05-05), para o POST do país (WEB-05-08) nem para o preset de fidelização como alteração suja (WEB-05-02).
- **Recomendação:** esperas por evento (`waitFor`/`findBy`) em vez de `setTimeout`; asserções exatas (valor e moeda); testes de regressão para os achados 01, 02, 05 e 08.

#### WEB-05-17: acessibilidade e números mágicos
- **Severidade:** baixo
- **Marca:** plausível
- **Ficheiros:** `CTF`, linhas 73-75 (`lockInComputed`) e 107 (`documentHint`): os textos de ajuda não estão ligados ao campo (sem `aria-describedby`), por isso um leitor de ecrã não os anuncia junto do campo (ADR-0043). `CTF`, linha 84: `max={730}` duplica uma regra do servidor sem constante. `CP`, linha 155: `endsWithin(..., 60)`, limiar de aviso sem nome.
- **Recomendação:** ligar as dicas com `aria-describedby`. Passar 730 e 60 para constantes com nome, idealmente vindas do mesmo sítio que a validação da API.

#### WEB-05-18: chaves de consulta sem prefixo de aplicação
- **Severidade:** baixo
- **Marca:** confirmado; dívida já conhecida (ADR-0054, P5 do roadmap de regras), sem ação nova neste lote
- **Ficheiros:** `CP`, linhas 57-58 (`['contracts']`, `['providers']`), 424 (`['categories']`), 644 (`['transactions', 'debit-options', …]`), 771 (`['contract-bills', …]`) e 902 (`['contract-audit', …]`)
- **Descrição:** a regra 2 pede prefixo de aplicação em código novo. Estas chaves são anteriores à regra e fazem parte da migração em curso. Aponto-as só para que a migração as inclua.
- **Recomendação:** incluir estes ficheiros na migração de ADR-0054 §2.

---

##### Cobertura

Todos os ficheiros da lista foram lidos por inteiro com a ferramenta Read (`CP` foi lido em três partes, 1-330, 331-700 e 700-1036). Também li integralmente as regras do lote (`regras-frontend.md`). Consultas por grep a `ui/primitives/Button.tsx` (tipo `button` por omissão, confirmado), `lib/format.ts`, `lib/contracts.ts` (`AUDIT_STATUS`), `FormShell.tsx` (tradução de erros com `translateError`) e `TransactionsPage.tsx` (invalidação após correção) serviram só de contexto e não contam como leitura dos ficheiros do lote.

| Ficheiro | Estado |
|---|---|
| `apps/web/src/modules/finance/pages/ContractTermsFields.tsx` (130 linhas) | lido por inteiro |
| `apps/web/src/modules/finance/pages/ContractsPage-checks.test.tsx` (185) | lido por inteiro |
| `apps/web/src/modules/finance/pages/ContractsPage-edit-state.test.tsx` (249) | lido por inteiro |
| `apps/web/src/modules/finance/pages/ContractsPage-form-fields.test.tsx` (187) | lido por inteiro |
| `apps/web/src/modules/finance/pages/ContractsPage-states.test.tsx` (356) | lido por inteiro |
| `apps/web/src/modules/finance/pages/ContractsPage.test.tsx` (253) | lido por inteiro |
| `apps/web/src/modules/finance/pages/ContractsPage.tsx` (1036) | lido por inteiro |
| `apps/web/src/modules/finance/pages/CorrectExpenseForm.test.tsx` (120) | lido por inteiro |
| `apps/web/src/modules/finance/pages/CorrectExpenseForm.tsx` (129) | lido por inteiro |
| `apps/web/src/modules/finance/pages/DashboardPage.test.tsx` (244) | lido por inteiro |

Lidos por inteiro: 10/10. Não lidos: nenhum.

#### Achados do lote 06 (apps/web, módulo finance; revisão de frontend, só leitura)

Base: origin/main em `/private/tmp/claude-501/s/905094575573/scratchpad/main-ro`. Caminhos abaixo relativos a `apps/web/src/modules/finance/pages/` salvo indicação. Não se correram testes nem alterações ao repositório.

Resumo por severidade: 2 alto, 8 médio, 18 baixo (28 achados).

---

##### Achados

#### WEB-06-01 (alto, confirmado): estado «Adicionado» do IRS/IMI não depende do ano

- Ficheiro: `FiscalObligationsPanel.tsx`, L39 (`outcome` indexado só por `o.id`), L57 (`setOutcome`), L80 (`setDates({})` ao mudar o ano, mas sem limpar `outcome`), L93 e L118 (mostra o estado).
- Problema: o estado de «Adicionado ao calendário» fica associado à obrigação e não à data nem ao ano. Ao mudar o ano, as datas são repostas, mas o estado mantém-se.
- Cenário de falha: o utilizador adiciona o IMI de 2027 (linha mostra «Adicionado ao calendário») e muda o seletor para 2028. A linha do IMI continua a mostrar «Adicionado ao calendário», embora o evento de 2028 nunca tenha sido criado. O utilizador pode assumir que o lembrete fiscal existe e não o ter.
- Recomendação: indexar `outcome` por `${o.id}-${startDate}` (ou limpar `outcome` em `onChange` do ano, L78-81). Acrescentar teste de troca de ano (ver WEB-06-27).
- Teste: não coberto; o `.test.tsx` não exercita a troca de ano.

#### WEB-06-02 (alto, confirmado): aprovação de documento usa EUR fixo, mesmo com conta ou cartão noutra moeda

- Ficheiro: `DocumentInboxPage.tsx`, L97 (`useState('EUR')`), L108-112 (envia `currency` sem derivar da conta ou do cartão escolhido), L176 (campo manual).
- Problema: ao contrário de `ExpenseForm.tsx` (L37-40, «a moeda é a da conta ou do cartão escolhido»), aqui a moeda não se deriva do destino. O campo de moeda começa em EUR e é enviado tal como está.
- Cenário de falha: o utilizador escolhe uma conta em BRL, não altera o campo «Moeda» (EUR) e clica «Importar como despesa». O pedido `POST .../approve` envia `currency: 'EUR'` para uma conta em BRL. Se o servidor aceitar, a despesa fica registada na moeda errada.
- Recomendação: derivar `currency` do destino escolhido (como em `ExpenseForm`), mostrar a moeda derivada e não editável, ou validar no servidor e mostrar o erro. Teste de regressão: conta BRL → corpo do pedido com `BRL`.
- Nota: se o servidor já recusa a divergência, o efeito é só um erro mal explicado; a lógica de moeda no frontend continua errada e divergente de `ExpenseForm`.
- Testes existentes: `DocumentInboxPage.test.tsx` L108-127 e `-details.test.tsx` L55-72 só testam `EUR` por omissão e `usd`→`USD`; nenhum testa conta não-EUR.

#### WEB-06-03 (médio, confirmado no envio; desvio ao ADR-0047 plausível): formulário de despesa envia valor original

- Ficheiro: `ExpenseForm.tsx`, L31-33 (comentário «só informativa»), L58-59 (envia `originalAmount` e `originalCurrency` quando o cartão é escolhido).
- Problema: o código envia o valor original no pedido `POST /finance/transactions/expense`. Este é o ponto FIN-93 indicado pelo proprietário. A confirmação contra o ADR-0047 não foi feita neste lote (o ADR não faz parte da lista, só a sua referência em C5 das regras de frontend, que diz que o ADR de 19/12 ainda não previa estes campos no formulário). Não tomo o ponto como verdadeiro sem ler o ADR.
- Cenário de falha: o utilizador preenche «Valor original» numa compra de cartão em moeda estrangeira. O valor é enviado ao servidor; se o contrato do ADR-0047 ainda não o prevê, o registo guarda um campo que o modelo ainda não deveria aceitar, ou o servidor responde com erro que a UI não explica.
- Recomendação: confirmar com ADR-0047 e contrato OpenAPI se os campos devem ser enviados. Se não devem, remover L58-59 e a secção de UI; se devem, cobrir com teste de contrato e de pedido.
- Teste: não há teste de `ExpenseForm` neste lote.

#### WEB-06-04 (médio, confirmado): filtros do painel desmontam a cada alteração

- Ficheiro: `DashboardPage.tsx`, L36-39 (`useQuery` com chave que inclui `month`, `accountId`, `categoryId`, sem `placeholderData`), L45-46 (`if (!data) return <QueryState ...>`), L65-124 (barra de filtros, renderizada depois do retorno).
- Problema: ao mudar um filtro, a chave muda, `data` fica `undefined` até chegar a resposta, e o `return` antecipado remove toda a barra de filtros, incluindo o próprio controlo que o utilizador acabou de alterar.
- Cenário de falha: um utilizador de teclado seleciona um mês no campo `type="month"`. O campo é desmontado e montado de novo a cada mudança de estado do pedido; o foco é perdido e, com leitor de ecrã, a posição na página é reposta. Ao escolher uma categoria no seletor, o seletor desaparece até chegar a resposta.
- Recomendação: usar `placeholderData: keepPreviousData` (como em `ImportPage.tsx` L134), e separar a barra de filtros do estado de carregamento de dados. Verificar em browser (não feito neste lote).

#### WEB-06-05 (médio, confirmado): regras de negócio no frontend (declarações, gating de importação, tipo de categoria pelo sinal)

- Ficheiro: `ImportPage.tsx`:
  - L453-472: calcula quais linhas exigem declaração (EXACT, reembolsos de cartão, recusas) e não deixa confirmar sem elas.
  - L833-841: o botão «Importar» fica desativado com base nessa lógica.
  - L786, L796-798: o tipo de categoria (INCOME/EXPENSE) é derivado do sinal do montante.
  - L752-753: linhas de reembolso forçam `type="INCOME"`.
- Problema: o AGENTS.md proíbe regras de negócio no frontend. Estas regras duplicam o que o servidor já decide (ele devolve `refusal`, `verdict`, `cardCredit`). Quando o servidor mudar, a UI pode bloquear importações válidas ou permitir confirmações que o servidor recusa.
- Cenário de falha: o servidor passa a aceitar uma linha EXACT sem declaração; a UI continua a exigir a declaração e bloqueia a importação. Inversamente, se o servidor exigir declaração para outro tipo de linha, a UI deixa confirmar e o servidor responde com erro.
- Recomendação: o servidor deve indicar em cada linha se precisa de declaração e de que tipo de categoria; a UI só apresenta o pedido e envia a escolha.

#### WEB-06-06 (médio, confirmado no código; impacto depende dos dados): moeda por omissão EUR em valores monetários

- Ficheiros e linhas:
  - `ImportBatchLines.tsx` L37-40 (comentário: «never converted, never assumed») contra L86 (`r.currency ?? batch.data.account?.currency ?? 'EUR'`). O comentário diz que não se assume, e o código assume EUR.
  - `ImportPage.tsx` L707 (`record.currency ?? 'EUR'`).
  - `DocumentInboxPage.tsx` L142 (`formatMoney(item.grossTotal, 'EUR', locale)`): o tipo `DocumentInboxItem` (L15-24) não tem campo de moeda.
- Problema: as regras 10 e 11 do projeto exigem que a moeda venha dos dados. Um valor sem moeda aparece como EUR, mesmo se o lote for de conta BRL.
- Cenário de falha: lote antigo sem moeda gravada numa conta BRL. A linha mostra «R$ 120,00» como «120,00 €» (ou o inverso) no histórico, com a mesma confiança com que mostra valores EUR. Na pré-visualização, uma linha de cartão em BRL sem `currency` aparece em EUR.
- Recomendação: mostrar o valor como texto com o código guardado, ou «moeda desconhecida», como faz `amountText` quando o código não tem forma válida; remover o EUR fixo. Se o inbox for sempre EUR, documentar isso no tipo do item.

#### WEB-06-07 (médio, confirmado): falha ao ler contas, cartões ou categorias não é mostrada na pilha de documentos

- Ficheiro: `DocumentInboxPage.tsx`, L39-44 (três `useQuery` sem tratamento de erro), L58-66 (uso de `accounts.data ?? []`, `cards.data ?? []`, `categories.data ?? []`).
- Problema: `ImportPage.tsx` tem `failedReads` (L214-219) para dizer ao utilizador que uma referência falhou. Aqui, a falha deixa as opções vazias sem explicação. O estado de erro das três leituras é ignorado (requisito de estados obrigatórios, regra 14).
- Cenário de falha: `GET /finance/cards` falha. O seletor «Conta ou cartão» só tem a opção «Escolher»; o botão «Importar como despesa» fica desativado e o utilizador não sabe porquê.
- Recomendação: mostrar um aviso com o nome da leitura que falhou, como em `ImportPage`, e desativar o botão com razão visível.

#### WEB-06-08 (médio, confirmado): par «valor original / moeda original» sem validação antes do envio

- Ficheiro: `ExpenseForm.tsx`, L43-45 (`originalCode`, `originalRule`), L58 (envia `originalAmount` sempre que houver texto, mesmo sem moeda), L59 (`originalCurrency` só se preenchida), L44 (comentário que admite que «o servidor recusa … um valor sem moeda (ou o contrário)»).
- Problema: a validação do par é deixada ao servidor. A UI não impede o envio de valor sem moeda, nem de moeda igual à do cartão, nem de moeda com menos de 3 letras.
- Cenário de falha: o utilizador escreve «50,00» no campo «Valor original» sem preencher a moeda. O formulário envia, o servidor responde 422, e a mensagem mostrada é genérica. Repete o processo com `EUR` num cartão em EUR: o mesmo.
- Recomendação: validar no cliente o par (moeda obrigatória se houver valor; moeda diferente da do cartão), com mensagens pelo catálogo i18n; manter o servidor como autoridade.

#### WEB-06-09 (médio, confirmado): componente gigante e lógica de detecção duplicada do servidor

- Ficheiro: `ImportPage.tsx` (870 linhas; estado em ~25 `useState`/`useRef`, três mutações, leitura de ficheiro, pré-visualização, confirmação e histórico no mesmo componente).
- Duplicação: L397-412 reimplementa a deteção do cabeçalho do extrato (`'Data lançamento'` e `'Montante'`, L400, L427-429) e do separador (L404-412), comentando «da mesma forma que o servidor». L425-434 fixa o mapeamento de um banco concreto. L438-441 repete listas de nomes de colunas.
- Problema: a deteção do formato vive em dois sítios e pode divergir. O componente é difícil de testar e de rever.
- Cenário de falha: o servidor aceita um cabeçalho novo (outra língua, outro separador); a UI mostra o mapeamento antigo e o utilizador confirma colunas erradas que só o servidor recusa.
- Recomendação: a análise do ficheiro (cabeçalho, separador, banco) deve vir do servidor no passo de «ficheiro lido»; dividir `ImportPage` por passo (upload, mapeamento, pré-visualização, confirmação) e extrair o estado de confirmação para um hook.

#### WEB-06-10 (médio, confirmado): frases montadas por concatenação de traduções

- Ficheiros e linhas:
  - `ImportPage.tsx` L477-481: `problemMessage(confirm.error) + ' ' + t('page.mayHaveRecorded')`.
  - `ImportPage.tsx` L661-665: três fragmentos traduzidos no mesmo `<div>` (`page.probable.warning`, `noSuggestion`, `leaveUnmarked`).
  - `ImportPage.tsx` L824-831: estado final da barra montado com `.join(' ')` de frases traduzidas.
  - `ExportPanel.tsx` L43-47: três fragmentos no mesmo `<p>` (`exportPanel.respectsFilters`, `exportPanel.currency`, `exportPanel.transfersSimple`/`ledgerHint`).
- Problema: a regra 9 proíbe concatenar frases; a ordem e a pontuação de cada idioma não se mantêm. Em `ExportPanel` a condição `search || kind` pode deixar o `<p>` com fragmentos sem sentido.
- Recomendação: uma chave por frase completa, com parâmetros; para `ExportPanel`, uma frase para cada combinação de filtros e formato.

#### WEB-06-11 (baixo, confirmado): descrição de obrigação fiscal persistida no servidor, concatenada e em português

- Ficheiro: `FiscalObligationsPanel.tsx`, L50 (título gravado = `texts(o).name`), L53 (`description: \`${texts(o).note} ${t('fiscal.approxNote')}\``), L54 (chave de idempotência).
- Problema: duas frases traduzidas são concatenadas e gravadas como dados do evento. O texto fica no idioma do momento da criação; se o catálogo mudar, o evento antigo não acompanha. A regra 9 proíbe a concatenação.
- Recomendação: gravar só o identificador da obrigação e ler o texto ao apresentar, ou gravar uma frase completa com origem clara.

#### WEB-06-12 (baixo, confirmado): data ISO crua e falta de estado vazio no painel fiscal

- Ficheiro: `FiscalObligationsPanel.tsx`, L105 (`t('fiscal.checkedOn', { date: o.checkedOn })` mostra `2026-12-23` sem `formatDate`, ao contrário de outras datas do módulo); L90-123 (lista sem mensagem quando `rows` está vazio, p.ex. país sem obrigações no catálogo).
- Recomendação: formatar a data com `lib/format`; acrescentar estado vazio (regra 14).

#### WEB-06-13 (baixo, plausível): cursor de paginação não codificado na URL

- Ficheiro: `DocumentInboxPage.tsx`, L36 (`?cursor=${pageParam}`).
- Problema: `ImportBatchLines.tsx` L51 e `ImportPage.tsx` L133 usam `encodeURIComponent`; este não. Se o cursor do servidor tiver `+`, `/` ou `=`, a página seguinte pode ser lida errada.
- Recomendação: usar `encodeURIComponent` como nos outros ecrãs, com teste de cursor com caracteres especiais.

#### WEB-06-14 (baixo, plausível): contador da barra lateral pode ficar desatualizado após aprovar ou rejeitar

- Ficheiro: `DocumentInboxPage.tsx`, L100-103 (`refresh` invalida só `document-inbox` e `transactions`).
- Contexto: `App.tsx` L204 usa `['inbox-counts']` para contadores. Outros ecrãs (`DiscardCharge.tsx` L18, `RecurringPage.tsx` L54) invalidam essa chave. Não confirmei se o contador inclui documentos.
- Recomendação: confirmar o que `/finance/inbox/counts` conta e, se incluir documentos, invalidar `inbox-counts` em `refresh`.

#### WEB-06-15 (baixo, confirmado): categorias mostradas pelo nome curto, não pelo caminho

- Ficheiro: `DocumentInboxPage.tsx`, L170-172 (`{c.name}`). Os outros ecrãs usam `c.path` (`ExpenseForm.tsx` L126, `DashboardPage.tsx` L98, `ImportPage.tsx` L789).
- Cenário de falha: duas subcategorias com o mesmo nome sob pais diferentes (p.ex. «Outros» em «Casa» e em «Saúde») aparecem iguais no seletor; o utilizador escolhe a errada.
- Recomendação: usar `c.path`, e atualizar o teste que procura «Saúde» (`DocumentInboxPage.test.tsx` L24, `-details.test.tsx` L24).

#### WEB-06-16 (baixo, plausível): aprovação sem chave de idempotência e rejeição sem confirmação

- Ficheiro: `DocumentInboxPage.tsx`, L105-119 (aprovação sem `idempotencyKey`; `ExpenseForm.tsx` L34 e L57 envia uma), L121-128 (rejeição imediata, sem diálogo de confirmação).
- Cenário de falha: a resposta de `approve` se perde por rede; o utilizador repete. Sem chave, o servidor só evita duplicação se o próprio documento estiver marcado como tratado (não verificado). Na rejeição, um clique involuntário retira o documento da pilha sem aviso.
- Recomendação: enviar chave de idempotência por documento, como em `ExpenseForm`; decidir com o proprietário se a rejeição precisa de confirmação.

#### WEB-06-17 (baixo, confirmado no código): exportação com termo de pesquisa na query string, caminho da API fixo e botão desativado sem explicação

- Ficheiro: `ExportPanel.tsx`, L18-20 (`search` e `kind` vão na query string do URL de exportação), L52 (`href` com `/api/v1/...` fixo, fora do cliente gerado, regra 13), L49-50 (botão desativado quando `from > to`, sem mensagem).
- Problema: um termo de pesquisa livre (pode conter nomes de comerciantes ou descrições financeiras) fica no URL, o que o projeto evita para dados pessoais. O prefixo da API está repetido aqui.
- Recomendação: aceitar o risco ou usar um pedido com corpo/cabeçalho e download via cliente; mostrar a razão do botão desativado (ex.: «A data inicial é posterior à final»).

#### WEB-06-18 (baixo, confirmado): modo «dividido» do mapeamento aceita ficheiros sem coluna de débito nem de crédito

- Ficheiro: `ImportMappingForm.tsx`, L176-201 (débito e crédito sem `required`), L228 (submit só bloqueia por `accountMissing` e `pending`).
- Cenário de falha: o utilizador escolhe o modo «separado», mapeia data e descrição e envia. O servidor recusa com erro que o formulário não antecipou.
- Recomendação: validar no cliente que existe pelo menos uma coluna de valor no modo escolhido.

#### WEB-06-19 (baixo, confirmado): aviso de moeda BRL aparece sem conta escolhida

- Ficheiro: `ImportFileSteps.tsx`, L112 (`accounts?.find(...)?.currency !== 'BRL'`). Com `accountId` vazio ou com `accounts` ainda não carregado, `undefined !== 'BRL'` é verdadeiro e o `role="alert"` aparece antes de haver conta.
- Teste: `ImportFileSteps.test.tsx` L46-51 verifica o botão desativado, mas não que o aviso esteja ausente.
- Recomendação: mostrar o aviso só com conta escolhida e lista carregada; trocar o `div` por `Alert` (já importado em L117).

#### WEB-06-20 (baixo, confirmado no padrão; impacto plausível): data civil obtida por fatia de string de instante

- Ficheiro: `ImportHistory.tsx` L45 e L60 (`batch.createdAt.slice(0, 10)`).
- Problema: a regra 12 pede datas civis no fuso do agregado. Cortar os 10 primeiros caracteres de um instante UTC pode dar outro dia (p.ex. batch criado às 23:30 em Lisboa aparece no dia seguinte, ou o inverso no Brasil). O resultado depende de como o servidor serializa `createdAt`.
- Recomendação: formatar o instante com o fuso do agregado (função de `lib/format`), como faz `todayIso`.

#### WEB-06-21 (baixo, confirmado): lista de linhas de um lote desaparece ao mudar de página

- Ficheiro: `ImportBatchLines.tsx`, L48-52 (`useQuery` com `cursor` na chave, sem `placeholderData`), L72-77 (estado de carregamento).
- Contraste: `ImportPage.tsx` L134 usa `keepPreviousData` para o histórico, com a intenção declarada de não fazer desaparecer a lista.
- Recomendação: o mesmo tratamento para as linhas.

#### WEB-06-22 (baixo, plausível): mapeamento do cabeçalho pode ficar alterado após criar categoria principal

- Ficheiro: `ImportCategoryForm.tsx`, L47-52 (`setParentId(main.id)` antes da subcategoria), L76 (`value={parentId}`), L83 (opção `NEW_MAIN`).
- Cenário de falha: a categoria principal é criada, a subcategoria falha. `parentId` fica com o id da principal, que ainda não está em `mains` (vem de `categories` após invalidação). O `<select>` mostra «Escolher», mas o estado guarda o id; o botão «Criar» continua ativo e a nova tentativa usa a principal (correto), mas o utilizador vê uma escolha vazia.
- Recomendação: incluir a principal criada na lista local até o refetch, ou mostrar o nome dela no seletor.

#### WEB-06-23 (baixo, plausível): mapeamento fixo de colunas também para OFX e PDF

- Ficheiro: `ImportPage.tsx`, L168-170 (`hintedBank` força `date: 'Data'`, `description: 'Descrição'`, `amount: 'Montante'`), L372 e L391 (`hintedBank` fica `'PDF'` ou `'OFX'`).
- Problema: o comentário diz «extratos reconhecidos: o servidor usa o mapeamento do próprio banco», mas a condição também apanha OFX e PDF, que não têm colunas CSV. Se o servidor validar o mapeamento, o pedido pode ser recusado.
- Recomendação: aplicar o mapeamento forçado só a bancos CSV reconhecidos.

#### WEB-06-24 (baixo, confirmado): «Recomeçar» descarta a pré-visualização sem confirmação

- Ficheiro: `ImportPage.tsx`, L497-501 (botão), L319-336 (`reset` limpa categorias escolhidas, declarações e escolhas de cartão), L485-489 (`UnsavedChangesGuard` só protege a saída da página, não o botão).
- Cenário de falha: o utilizador escolhe categorias em 60 linhas e carrega em «Recomeçar» por engano; tudo se perde sem aviso.
- Recomendação: confirmar quando há seleções (`selectedCount > 0`), ou pelo menos manter o estado sujo para o guarda.

#### WEB-06-25 (baixo, confirmado): tipos silenciados em seleção de importação

- Ficheiro: `ImportPage.tsx`, L54 (`type Selection = { recordId: string } & Record<string, unknown>`), L250 (`readyCardLines as Selection[]`), L238-252 (`selections()`).
- Problema: o cast esconde a forma real dos objetos de `cardSelection`. Qualquer campo mal escrito passa sem erro de compilação.
- Recomendação: tipar `Selection` como união das formas reais (linha normal, cartão, ligação bancária) e remover o cast.

#### WEB-06-26 (baixo, confirmado): chaves de consulta partilhadas ou divergentes para os mesmos dados

- Ficheiros: `DocumentInboxPage.tsx` L39 (`['accounts']`, sem `select`) e L41-44 (`['categories']`); `ImportPage.tsx` L117-121 (`['accounts']` com `select` que só deixa contas ATIVAS) e L123-126 (`['categories']`); `DashboardPage.tsx` L40-43 (`['categories', 'flat']`).
- Problema: a regra 2 pede chaves com prefixo (`['finance', ...]`) em código novo. Aqui, a mesma leitura de categorias tem duas chaves (duplica pedidos), e a chave `['accounts']` tem resultados diferentes conforme o observador (`select` filtra inativas só num dos ecrãs; a pilha de documentos mostra contas inativas).
- Recomendação: uma chave e uma função de leitura partilhadas em `lib/` para contas e categorias; filtros de conta ativa aplicados de forma explícita.

#### WEB-06-27 (baixo, confirmado): testes com duplicação, asserções fracas e lacunas de fluxo

- `DocumentInboxPage.test.tsx` e `DocumentInboxPage-details.test.tsx` testam o mesmo componente, com fixtures repetidas e casos sobrepostos (aprovar com conta, rejeitar com erro). Um dos dois devia ser removido ou fundido.
- Lacunas: nenhum teste aprova com conta não-EUR (ver WEB-06-02); nenhum teste de falha de referência (WEB-06-07); nenhum teste de troca de ano no painel fiscal (WEB-06-01).
- `FiscalObligationsPanel.test.tsx` L31: `expect(screen.queryByText('Município.')).toBeNull()` não prova nada útil sobre a obrigação IMI; a asserção é fraca.
- `FormShell.test.tsx` tem um único caso (foco no erro, UI-013). Não cobre o estado `uncertain` (botão desativado) nem `focusOnMount`.
- Não há teste de `ExpenseForm` neste lote (ver WEB-06-03 e WEB-06-08).
- Recomendação: fundir os dois ficheiros de teste de `DocumentInboxPage` e acrescentar os casos acima antes de mudar o código.

#### WEB-06-28 (baixo, confirmado): comentários de código em português

- Ficheiros: quase todos do lote. Exemplos: `DashboardPage.tsx` L18-21, L25, L28, L135; `ImportPage.tsx` L34-42, L56, L73, L82-83, L155-159; `DocumentInboxPage.tsx` L9-13; `FiscalObligationsPanel.tsx` L8-11.
- O AGENTS.md diz que comentários de código estão em inglês; a regra de identificadores e comentários do projeto não é cumprida neste lote.
- Recomendação: decidir com o proprietário se o padrão se aplica também aos comentários existentes; em código novo, escrever em inglês. Não é uma correção urgente.

---

##### Pontos da lista de dias anteriores (verificação neste lote)

- FIN-29 (coluna «Realizado» no calendário): fora deste lote; não verificado.
- FIN-93 (valor original enviado): confirmado no código (WEB-06-03); desvio ao ADR-0047 plausível, ADR não lido neste lote.
- IMP-R01 (pré-visualização relida com erros falsos): o ecrã mostra `preview.warnings` e `record.errors` tal como chegam do servidor (ImportPage L17-23, L700-704). Não é possível dizer se o erro é falso sem o servidor. Não confirmado.
- IMP-R04 (linhas prováveis marcadas): a pré-seleção só marca linhas `NEW` sem erros (ImportPage L182-190), por isso PROBABLE não entra selecionado automaticamente. Não confirmado como defeito.
- Pilha QR (aprovação/rejeição): WEB-06-02, WEB-06-07, WEB-06-16 e WEB-06-14.

---

##### Cobertura

Todos os 19 ficheiros da lista foram lidos por inteiro com a ferramenta Read (ficheiros longos lidos sem corte; `ImportPage.tsx` tem 870 linhas e foi lido por inteiro numa só chamada). Testes e componentes lidos integralmente.

Verificações fora da lista (grep/sed, só contexto, não contam como leitura dos ficheiros): `apps/web/src/lib/format.ts` L150-158 (`todayIso` usa o fuso do agregado, por isso a hipótese de fuso em `ExportPanel` e `FiscalObligationsPanel` foi descartada); `apps/web/src/App.tsx` L200-210 (chave `inbox-counts`); chaves `inbox`/`inbox-counts` em `InboxPage.tsx`, `BillSettlement.tsx`, `ContractsPage.tsx`, `RecurringPage.tsx` (confirmam que o `DiscardCharge` invalida chaves existentes).

Não lidos por não estarem no lote (usados pelos ficheiros, mas não revistos): `lib/format.ts`, `lib/amount`, `lib/api`, `lib/idempotency`, `lib/use-cursor-paging`, `lib/focus-error`, `lib/problem-text`, `lib/permissions`, `lib/refunds`, `ui/` (QueryState, FormShell dependencies, UnsavedChangesGuard, ConfirmDialog, SelectField, TextField), `import-detection`, `import-outcome`, `import-confirmation`, `separate-movement`, `CardLineChoice`, `LinkedMovementChoice`, `decode-statement`, `BalanceTrendChart`, `MonthlyTrendChart`. Achados que dependem deles estão marcados como plausíveis.

Lista (19/19 lidos por inteiro):
- DashboardPage.tsx: lido por inteiro
- DiscardCharge.tsx: lido por inteiro
- DocumentInboxPage-details.test.tsx: lido por inteiro
- DocumentInboxPage.test.tsx: lido por inteiro
- DocumentInboxPage.tsx: lido por inteiro
- ExpenseForm.tsx: lido por inteiro
- ExportPanel.tsx: lido por inteiro
- FiscalObligationsPanel.test.tsx: lido por inteiro
- FiscalObligationsPanel.tsx: lido por inteiro
- FormShell.test.tsx: lido por inteiro
- FormShell.tsx: lido por inteiro
- ImportBatchLines.tsx: lido por inteiro
- ImportCategoryForm.tsx: lido por inteiro
- ImportFileSteps.test.tsx: lido por inteiro
- ImportFileSteps.tsx: lido por inteiro
- ImportHistory.tsx: lido por inteiro
- ImportMappingForm.tsx: lido por inteiro
- ImportPage.tsx: lido por inteiro
- ImportPreviewSummary.tsx: lido por inteiro

Não lidos: nenhum.

#### Achados do lote 07: frontend web (finanças, páginas e testes)

Revisão só de leitura sobre origin/main (raiz `scratchpad/main-ro`). Nada alterado, nenhum teste executado.
Caminhos relativos a `apps/web/src/` salvo indicação. Severidade: crítico, alto, médio, baixo.
Marca: «confirmado» = prova vista no código do lote (ou em ficheiro de contexto lido); «plausível» = depende de comportamento não verificado.

Nota sobre ADR-0036: `regras-frontend.md` (P2) indica que o ADR-0036 está proposto, com aceitação pendente. As regras 7 e 8 aplicam-se mesmo assim, porque são o padrão de trabalho do projeto; a severidade reflete esse estado.

---

##### Achados

#### WEB-07-01 (alto, confirmado): falhas de rede ao gravar são engolidas

- `modules/finance/pages/RatesPage.tsx` L75: `const error = create.error instanceof ApiError ? create.error.problem : null;`. Um `NetworkError` não tem mensagem.
- `modules/finance/pages/RecurringPage.tsx` L62: `toggleError` só trata `ApiError`. L360: `const error = save.error instanceof ApiError ? ... : null;`.
- `modules/finance/pages/InvestmentsPage.tsx` L54: `problemOf` devolve `null` para qualquer erro que não seja `ApiError`. Usado em L192, L252, L451, L528.

`NetworkError` e `ApiError` são classes distintas (`lib/api.ts` L29 e L39, ambas a estender `Error`). `IncomeForm.tsx` L71-72 trata o `NetworkError` à parte, o que mostra que o padrão existe, mas estes ecrãs não o usam.

Cenário: o utilizador, sem rede, clica «Guardar» numa taxa de câmbio, numa recorrência ou num ativo. O botão volta ao estado normal, não aparece nenhuma mensagem e o registo não foi gravado. O utilizador pode supor que ficou guardado.

Recomendação: tratar `NetworkError` no mesmo ramo de erro (mensagem de rede pelo catálogo) em todos estes ecrãs. Escrever primeiro o teste de regressão (rede falha → aparece aviso e o formulário mantém os valores).

#### WEB-07-02 (médio, confirmado): ações da caixa de entrada sem erro visível

- `modules/finance/pages/InboxPage.tsx` L175-178 (`runChecks`), L180-183 (`resolve`), L185-190 (`snooze`): nenhum tem `onError` nem apresenta `error`. Nenhum dos três aparece em L57 ou noutro sítio do ficheiro.

Cenário: o utilizador carrega em «Resolvido», «Adiar» ou «Ignorar» e o servidor responde com erro. O cartão continua lá, sem explicação. O utilizador repete ou desiste sem saber porquê.

Recomendação: mostrar `ErrorAlert` (ou equivalente) por cartão e no botão «Verificar». Teste de regressão antes da correção.

#### WEB-07-03 (médio, confirmado): mensagens do servidor mostradas como texto

- `InboxPage.tsx` L57: `save.error.message` (que é `problem.detail ?? problem.title`, ver `lib/api.ts` L36-38).
- `RatesPage.tsx` L84: `error.detail ?? error.title`.
- `RecurringPage.tsx` L89 e L376: `detail ?? title`.
- `InvestmentsPage.tsx` L211, L271, L473, L547: `problem.detail ?? problem.title`.

Isto mostra ao utilizador frases do servidor, e não o código estável pelo catálogo (ADR-0036 §3; regra 7). Os testes consagram o padrão: `InvestmentsPage.test.tsx` L230-245, `RecurringPage-actions.test.tsx` L109-124, `RefundPanel.test.tsx` L82-96, `InboxPage.test.tsx` L108-122 verificam o texto `detail` em bruto. Se o servidor mudar a frase, os testes mudam também.

Recomendação: mapear o código do problema para uma chave de i18n; usar `detail` só como último recurso quando o código for desconhecido, e nunca como texto de utilizador por omissão. Ajustar os testes para a chave.

#### WEB-07-04 (médio, confirmado): alterações descartadas sem aviso ao trocar de registo

- `RecurringPage.tsx` L79 (botão «Nova regra») e L192 (`setEditing(r)` em «Editar»): mudar de registo troca `key` (L93) e o formulário anterior é desmontado sem confirmação.
- `InvestmentsPage.tsx` L85-88 e L335-338 (novo), L151 e L200-202 (editar carteira), L408 (editar ativo). Mesmo padrão com `key={editing.id}` (L108, L355).

`UnsavedChangesGuard`/`useBlocker` só protege a navegação entre rotas (regra 4). Trocar de registo dentro da página, ou cancelar, perde o texto escrito sem aviso.

Cenário: o utilizador preenche metade de uma regra de recorrência, clica «Editar» noutra regra e perde o que tinha escrito.

Recomendação: confirmar antes de trocar quando `dirty` for verdadeiro (ou usar o mesmo diálogo do guarda). Teste: formulário sujo + clicar noutro «Editar» → não perde os valores sem confirmação.

#### WEB-07-05 (médio, confirmado): `useIsDirty` não renova a linha de base após gravar (RatesPage)

- `RatesPage.tsx` L77: `useIsDirty([fromCurrency, toCurrency, rate, referenceDate, source])`.
- L68-74 (`onSuccess`): repõe só `rate` e `source`. `fromCurrency`, `toCurrency` e `referenceDate` continuam com o valor escrito.
- `ui/patterns/UnsavedChangesGuard.tsx` L53-56: `useIsDirty` guarda a linha de base numa `useRef` no primeiro render e não a atualiza.

Cenário: o utilizador altera a data para outro dia, grava a taxa e tenta sair da página. O formulário limpa a taxa e a fonte, mas a data continua diferente da linha de base, e o guarda pede «alterações não guardadas» depois de tudo estar gravado.

Este é o ponto P4 de `regras-frontend.md`, confirmado no código. Recomendação: renovar a linha de base após sucesso (por exemplo, repor também os restantes campos ou reiniciar o estado sujo). Teste de regressão antes da correção.

#### WEB-07-06 (médio, confirmado): «Carregar mais» que falha esconde as taxas já carregadas

- `RatesPage.tsx` L130-137: a ordem dos ramos é `isLoading` → `ratesQuery.isError` (mostra só o cartão de erro) → tabela. Se `fetchNextPage` falhar, `isError` fica verdadeiro com os dados da página anterior ainda em memória, e a tabela inteira é substituída pelo erro.

Cenário: a primeira página mostra 50 taxas; o utilizador carrega a segunda, a rede falha, e a lista desaparece, ficando só a mensagem de erro.

Recomendação: mostrar o erro acima ou abaixo da tabela quando já há dados, sem a substituir. (Ver também o padrão correto em `InvestmentsPage.tsx` L131: `StaleDataAlert` com dados em cache.) Teste de regressão.

#### WEB-07-07 (médio, confirmado): regras de elegibilidade decididas no frontend

- `RefundCell.tsx` L12: `if (t.kind !== 'INCOME' && !(t.kind === 'EXPENSE' && !t.reversalOfId && seen)) return null;`. Decide quem pode ter reembolso (tipo de transação e estorno), o que é regra de negócio.
- `RecurringPage.tsx` L96-97: `accounts.filter(a => a.kind === 'ASSET')` e `categories.filter(c => c.type === 'EXPENSE')`. Decide quais contas e categorias são válidas para uma regra.
- `RecurringPage.tsx` L455: contratos filtrados por moeda e `isActive` na escolha.

Regra do projeto: nenhuma regra de negócio no frontend (AGENTS.md, «Nunca»). Esconder é conveniência; a decisão é do servidor. O ideal é a API devolver a lista já elegível (ou um `eligible`/`canRefund`), e o cliente só mostrar.

Recomendação: pedir ao servidor a elegibilidade (campo calculado) e remover a decisão do cliente. Se não for possível agora, documentar como dívida explícita.

#### WEB-07-08 (médio, confirmado): texto fixo fora do catálogo em RefundCell

- `RefundCell.tsx` L15: `'Ver reembolsos'` e `'Reembolso…'`.
- L20: `'Identificado: '` e `'Reembolsado: '`.
- L29: `aria-label` construído com `label.replace('…', '')` e concatenado com `t.description`.

Viola a regra 9 (textos visíveis via i18next, sem concatenar frases). O `replace('…','')` para obter o nome acessível é frágil. Recomendação: chaves `refund.cell.*` com interpolação (`refund.cell.ariaLabel` com `{{description}}`), e um teste que confirme o nome acessível.

#### WEB-07-09 (médio, confirmado): fluxos críticos sem teste

- `InboxPage.test.tsx`: não cobre «Resolvido», «Adiar», «Ignorar», «Verificar», nem o «Carregar mais». Só cobre resposta, evidência e prazos.
- `RecurringPage-actions.test.tsx`: não cobre criar regra (POST), nem a sequência de fim de regra com `endDate`/`billingTiming`, nem falhas de rede (ver WEB-07-01).
- `InvestmentsPage.test.tsx`: não cobre erro ao arquivar (`toggle.error`, L192 e L451), nem a perda de alterações ao trocar de registo (WEB-07-04), nem o erro de `institutions` (L95).
- `RatesPage`: não há teste na lista do lote. Os fluxos de gravação e de paginação (WEB-07-05, WEB-07-06) ficam sem cobertura.
- `RefundCell.tsx`: não tem teste direto. As regras de visibilidade (L12-14) não são exercidas pelos testes do lote; `RefundPanel.test.tsx` cobre só o painel.
- `RefundPanel.test.tsx` L42: o cenário `truncated: true` (ver `RefundPanel.tsx` L325) não é testado.

Recomendação: começar pelos fluxos de gravação e de erro (WEB-07-01 a 06), com testes de regressão antes das correções.

#### WEB-07-10 (baixo, confirmado): IncomeForm envia o pedido sem conta e o teste consagra isso

- `IncomeForm.tsx` L63-66: `onSubmit` não valida `accountId` nem `categoryId`; confia só no `required` nativo (L88, L99).
- `IncomeForm.test.tsx` L51-58: «uses the default currency while no account is chosen» submete com `fireEvent.submit` (que não passa pela validação nativa) e verifica um POST com `accountId` vazio e `currency: 'EUR'`.

O risco real depende de `FormShell` não ter `noValidate` (não verificado neste lote). Mesmo assim, o teste apresenta como comportamento esperado o envio de uma receita sem conta, o que é o contrário da intenção. Recomendação: validação explícita antes de enviar, e teste que espera a não-submissão.

#### WEB-07-11 (baixo, plausível): listas de seleção sem estado de carregamento

- `InvestmentsPage.tsx` L97-104 e L106-111: `institutions ?? []` é passado ao formulário; se a lista ainda não chegou (ou falhou, mostrando só o `ErrorAlert` de L95), o formulário mostra só «sem instituição» e pode gravar a carteira sem instituição.
- `RecurringPage.tsx` L96-98 (`accounts ?? []`, `categories ?? []`) e L454 (`contracts.data ?? []`): sem indicador de carregamento; a escolha ausente é silenciosa.

Recomendação: desativar a gravação ou mostrar «a carregar» enquanto as opções não chegam. Plausível porque depende do tempo de resposta real.

#### WEB-07-12 (baixo, confirmado): «Carregar mais» sem erro, cursor sem codificação, número mágico (InboxPage)

- `InboxPage.tsx` L361: `onClick={() => void inbox.fetchNextPage()}` e nenhuma apresentação de `inbox.error` quando já há itens (L193 só trata o caso sem dados). Falha de paginação é silenciosa.
- L166: `?cursor=${pageParam}` sem `encodeURIComponent`. `RecurringPage.tsx` L222 usa `URLSearchParams` (correto), por isso a inconsistência é clara. O cursor é opaco, o risco é baixo.
- L187: `addIsoDays(todayIso(), 7)` com o número 7 escrito no código (regra de números mágicos).

Recomendação: mostrar o erro de paginação, usar `URLSearchParams`, e pôr a janela de adiamento numa constante com nome.

#### WEB-07-13 (baixo, confirmado): `useEffect` para estado derivado (RecurringPage)

- `RecurringPage.tsx` L281 e L309-311: `estimate` é copiado do `computedEstimate` do servidor por `useEffect` enquanto `estimateEdited` for falso. É estado derivado guardado em estado e sincronizado com efeito, com um render extra e risco de desalinhamento.

Recomendação: calcular o valor mostrado (`estimateEdited ? estimate : computedText`) em vez de copiar por efeito.

#### WEB-07-14 (baixo, confirmado): frases montadas por concatenação e separadores fixos no gráfico

- `MonthlyTrendChart.tsx` L105 e L115: `` `${label} · ${t('trend.income')}: ${...}` `` e a versão de despesa. O separador `·`, os dois pontos e a ordem das partes estão no código, não no catálogo (regra 9).

Recomendação: uma chave `trend.tooltip` com interpolação (`{{month}}`, `{{kind}}`, `{{amount}}`).

Nota: o uso de `Number` nas alturas das barras (L27-30) está documentado como posição relativa e não é achado.

#### WEB-07-15 (baixo, confirmado): estado vazio enganoso nas listas de investimentos

- `InvestmentsPage.tsx` L134-138: `visible.length === 0` mostra «Ainda não há carteiras.» também quando todas estão arquivadas (e a caixa «Mostrar arquivadas» aparece na mesma).
- L390-394: o mesmo com «Ainda não há ativos.» quando o filtro de classe (L366) ou as arquivadas escondem tudo.

Recomendação: mensagem própria para «há registos, mas estão filtrados ou arquivados».

#### WEB-07-16 (baixo, plausível): pré-visualização de prestação calculada no cliente

- `InstallmentForm.tsx` L48: `installmentPreview(totalAmount, installmentCount, ...)`. `lib/amount.ts` L158-167 divide o total em BigInt com arredondamento ao meio por prestação, sem mostrar o resto (a última prestação pode ser diferente).

A aritmética é decimal (não há `number`), por isso está conforme a regra 10. O risco é de divergência com a divisão feita pelo servidor, que não foi verificada neste lote. Recomendação: confirmar a regra de arredondamento no servidor, ou obter a pré-visualização da API.

#### WEB-07-17 (baixo, confirmado como ausência; esperado pelo ADR): InstallmentForm sem campos de valor original

- `InstallmentForm.tsx` L34-44: a compra parcelada envia só `currency` da conta do cartão e não tem campos de moeda original.
- `docs/decisions/ADR-0047-compra-cartao-moeda-estrangeira.md` (Consequências): «o formulário de compra ainda não envia os campos novos». É pendência documentada. Contradiz a nota de C5 em `regras-frontend.md`, que refere «Valor original» no formulário, o que não se confirma neste ficheiro.

Não é defeito novo. Fica registado para o dia em que o formulário passar a enviar `originalAmount`/`originalCurrency`.

#### WEB-07-18 (baixo, confirmado): controlos nativos e código duplicado em vez dos componentes de `ui/`

- `IncomeForm.tsx` L77-111 e `InstallmentForm.tsx` L66-131: `<div className="field"><label>` com `<input>`/`<select>` nativos, em vez de `TextField`/`SelectField` usados noutros ecrãs.
- `InstallmentForm.tsx` L62-64: `<div className="alert alert--error" role="alert">` em vez do `Alert` de `ui/`.
- `InvestmentsPage.tsx` L120-127 e L375-384: `<input type="checkbox">` com estilos inline. `RecurringPage.tsx` L430-432: o mesmo com `<label className="small row">`. `RefundCell.tsx` L24-32: `<button className="secondary small">` em vez de `Button`.
- `InvestmentsPage.tsx`: `PortfolioRow` (L161-219) e `AssetRow` (L418-482) são quase iguais (mesmo `toggle`, `ConfirmDialog`, `problem`). `PortfolioForm` (L221-306) e `AssetForm` (L484-607) repetem o mesmo esqueleto de formulário. O ficheiro tem 608 linhas.
- `RecurringPage.tsx` L138: `canWrite(me)` repetido, quando já existe `writable` (L31). `RefundCell.tsx` L9: a prop `t` é uma transação, o que confunde com a função `t` de i18n.

Recomendação: usar os componentes de `ui/` nos formulários tocados; extrair o esqueleto partilhado de Portfolio/Asset; reduzir a dimensão de `InvestmentsPage.tsx`. Não bloqueia nada, mas aumenta o custo de manutenção.

#### WEB-07-19 (baixo, confirmado): asserções fracas e nomes de teste inconsistentes

- `RecurringPage-actions.test.tsx` L122-123: `expect(within(alert.closest('form')!).getByLabelText('Nome')).toBeTruthy()`. Verifica só que o campo existe. Não verifica que os valores escritos se mantêm após a recusa, que era a intenção do teste (ver WEB-07-04/03).
- `IncomeForm.test.tsx` L98: `findByText(/Erro:/)` aceita qualquer texto com «Erro:».
- Títulos em inglês em testes que são do resto em português: `InboxPage.test.tsx` L126 («shows overdue and due-soon money...»), `IncomeForm.test.tsx` L50, L78 e `RefundPanel.test.tsx` L48, L99.

#### WEB-07-20 (baixo, confirmado): falta a nota «Lido como …» na taxa de câmbio

- `RatesPage.tsx` L58-64 e L102-107: `readRate` aceita «1.234,5» (grouping) e «1.165» (decimal sem vírgula). A regra 10 pede «Lido como …» quando há separadores lidos. O campo é `TextField`, não `DecimalInput`, e não mostra a leitura.

Cenário: o utilizador escreve «1.165» e o sistema guarda 1,165 sem o mostrar. É o comportamento escolhido (comentário L15-18), mas não é visível.

#### WEB-07-21 (baixo, plausível): títulos e descrições do servidor mostrados como texto

- `InboxPage.tsx` L233 (`item.title`), L234 (`item.description`) e L251 (`item.evidence.explanation`) são mostrados tal como vêm da API. Se o servidor gera estas frases em português fixo, contornam o catálogo (regra 9). Não verificado neste lote (o contrato de `InboxItem` está fora do lote).

#### WEB-07-22 (baixo, conhecido): chaves de consulta sem prefixo de aplicação

- `InboxPage.tsx` L125, L163, L172 (`['calendar-alerts']`, `['inbox']`, `['inbox-counts']`); `RecurringPage.tsx` L38, L42, L47, L53 (`['recurring']`, `['accounts']`, `['categories-flat']`); `RatesPage.tsx` L41 (`['exchange-rates']`).

Pendência P5 de `regras-frontend.md` (ADR-0054 §2, migração de cerca de 41 ficheiros). Não é achado novo; fica como lembrete na lista de migração.

---

##### Coberto sem achados relevantes

- `LinkedMovementChoice.tsx`: componente pequeno, texto por `t()`, sem regra de negócio. Não tem teste no lote; o uso deve ser coberto pelo ecrã de importação.
- `InvestmentsPage.test.tsx`: os testes de rótulo com género, filtros, e o teste de `StaleDataAlert` (#135) são asserções úteis.
- `RefundPanel.test.tsx`: o teste de envio (L64-80) compara o corpo exato com valores em texto, e o teste de foco (UI-013) é bom.

##### Contexto lido fora do lote (não conta como cobertura)

- `lib/api.ts` L25-50 (`ApiError`, `NetworkError`).
- `ui/patterns/UnsavedChangesGuard.tsx` L53-56 (`useIsDirty`).
- `lib/format.ts` L152-157 (`todayIso`, usa o fuso do agregado; o receio de fuso em `todayIso` não se confirma).
- `lib/amount.ts` L158-167 (`installmentPreview`).
- `docs/decisions/ADR-0047-compra-cartao-moeda-estrangeira.md` L28-46 e L74-80.
- `modules/finance/pages/TransactionsPage.tsx` e `RefundPanel.tsx`: só grep (uso de `RefundCell` e `truncated`).

---

##### Cobertura

Todos os ficheiros do lote foram lidos por inteiro com Read, sem truncagem.

| Ficheiro | Estado |
|---|---|
| `apps/web/src/modules/finance/pages/InboxPage.test.tsx` | lido por inteiro |
| `apps/web/src/modules/finance/pages/InboxPage.tsx` | lido por inteiro |
| `apps/web/src/modules/finance/pages/IncomeForm.test.tsx` | lido por inteiro |
| `apps/web/src/modules/finance/pages/IncomeForm.tsx` | lido por inteiro |
| `apps/web/src/modules/finance/pages/InstallmentForm.tsx` | lido por inteiro |
| `apps/web/src/modules/finance/pages/InvestmentsPage.test.tsx` | lido por inteiro |
| `apps/web/src/modules/finance/pages/InvestmentsPage.tsx` | lido por inteiro |
| `apps/web/src/modules/finance/pages/LinkedMovementChoice.tsx` | lido por inteiro |
| `apps/web/src/modules/finance/pages/MonthlyTrendChart.tsx` | lido por inteiro |
| `apps/web/src/modules/finance/pages/RatesPage.tsx` | lido por inteiro |
| `apps/web/src/modules/finance/pages/RecurringPage-actions.test.tsx` | lido por inteiro |
| `apps/web/src/modules/finance/pages/RecurringPage.tsx` | lido por inteiro |
| `apps/web/src/modules/finance/pages/RefundCell.tsx` | lido por inteiro |
| `apps/web/src/modules/finance/pages/RefundPanel.test.tsx` | lido por inteiro |

Lidos por inteiro: 14/14. Não lidos: nenhum.

Ficheiros do lote com ponto de dias anteriores: `InstallmentForm.tsx` (WEB-07-17, ADR-0047). Não apareceram no lote: FIN-29 (calendário «Realizado»), FIN-93 (formulário de despesa), IMP-R01 e IMP-R04 (importação), aprovação/rejeição QR. Não foram verificados.

Contagem: alto 1; médio 8; baixo 13; total 22.

#### Achados do lote 08 (apps/web, módulo finance/pages)

Revisão só de leitura sobre origin/main (raiz `main-ro`). Nada foi alterado, nenhum teste foi corrido.
Caminhos abaixo relativos a `apps/web/src/modules/finance/pages/` salvo indicação.
Marcas: «confirmado» = prova vista no código lido; «plausível» = depende de comportamento não verificado neste lote.

Contagem: alto 1, médio 6, baixo 17.

---

##### Achados

#### WEB-08-01 (alto, confirmado) Falha ao criar regra é silenciosa

- Ficheiro: `TransactionsPage.tsx`, linhas 107-114 (mutação `createRule`) e 277 (único uso: `createRule.isPending`).
- Problema: `createRule` não tem `onError` e `createRule.error` nunca é lido. O painel de proposta de regra fica aberto sem qualquer mensagem.
- Cenário: o utilizador corrige uma categoria, aceita «Criar regra», o servidor recusa (por exemplo, regra duplicada, 422) ou a ligação falha → nada aparece; o utilizador não sabe se a regra foi criada.
- Recomendação: tratar o erro com `ErrorAlert` (ou `problemMessage`) junto ao painel, e manter o painel aberto quando falha.

#### WEB-08-02 (médio, confirmado) Falha do GET da proposta é apresentada como falha da recategorização

- Ficheiro: `TransactionsPage.tsx`, linhas 91-105. O `mutationFn` faz `PATCH .../category` e depois `GET .../rule-proposal`; `onError` (linha 104) mostra `t('errors.categoryChange')` e não invalida nada.
- Problema: se o PATCH já foi gravado e só o GET falha, a UI diz que a alteração falhou e a lista fica desatualizada (não há invalidação em erro).
- Cenário: o utilizador muda a categoria, a ligação cai entre os dois pedidos → vê «não foi possível alterar a categoria», a linha mostra a categoria antiga, e pode repetir a ação sobre um movimento já alterado.
- Recomendação: separar os dois passos (PATCH com o seu erro; GET da proposta com falha tolerada e sem mensagem de erro da categoria), e invalidar `transactions` após o PATCH bem-sucedido em qualquer caso.

#### WEB-08-03 (médio, confirmado) Falhas de rede em regras são descartadas

- Ficheiro: `RulesPage.tsx`, linhas 68-79: `failure = [...].find((e): e is ApiError => e instanceof ApiError)`.
- Problema: erros que não são `ApiError` (rede, TypeError) não são mostrados. `ui/feedback/messages.tsx` (`problemMessage`) já trata isto com `noConnection`; este ecrã reimplementa a lógica e perde o caso.
- Cenário: sem ligação, o utilizador clica «Desativar» ou «Criar regra» → nada acontece no ecrã e não há indicação de erro.
- Recomendação: usar `ErrorAlert`/`problemMessage` para cada mutação, em vez do filtro por `ApiError`.

#### WEB-08-04 (médio, confirmado) Mensagens de erro mostram `detail` do servidor e contornam o catálogo

- Ficheiros e linhas: `RulesPage.tsx` 79 (`failure.problem.detail ?? failure.problem.title`); `TransactionsPage.tsx` 104 (`e.problem.detail ?? e.problem.title`) e 259 (`categoryError` mostrado tal qual); `TransferPairingPage.tsx` 64 (mesmo padrão) e 90; `TransferForm.tsx` 98-104 passa `detail`/`title` a `FormShell`, que os envia para `translateError` (`FormShell.tsx` 40 e 59; a definição de `translateError` não está neste lote e não foi verificada).
- Problema: estes ecrãs ignoram `messageCode`/`messageParams` e mostram texto livre do servidor, contra ADR-0036 §3 e a regra 7 (traduzir pelo catálogo, não interpretar frases). `problemMessage` (`ui/feedback/messages.tsx`) tenta primeiro `catalogText(messageCode, ...)`; estes ecrãs não passam por aí.
- Os testes fixam o comportamento: `RulesPage-actions.test.tsx` 55-64 e 106; `TransferPairingPage-details.test.tsx` 71-84 e 86-98.
- Cenário: o servidor envia código estável com texto traduzido e um `detail` em português diferente; o ecrã mostra o `detail` em vez da tradução do código.
- Recomendação: um único caminho (`problemMessage`/`ErrorAlert`) em todos estes ecrãs; ajustar os testes para afirmar o código/catálogo, não o `detail`.

#### WEB-08-05 (médio, plausível) Saldos do relatório ignoram os filtros de conta, categoria e moeda

- Ficheiro: `ReportPage.tsx`, linhas 40-43 (`report-balances` só usa `month` e `person`) contra 34-37 (`report-monthly` usa conta, categoria e moeda).
- Problema: a secção «Saldos por moeda» aparece na mesma página filtrada e não reflete o filtro escolhido.
- Cenário: o utilizador escolhe uma conta, vê os totais dessa conta e, por baixo, os saldos de todas as contas do agregado, sem indicação do âmbito.
- Recomendação: decidir o âmbito e refleti-lo (filtrar no servidor ou rotular a secção como «todas as contas»). Plausível porque pode ser intenção; confirmar com o proprietário do produto.

#### WEB-08-06 (médio, confirmado) Taxa implícita formatada à mão e com erro em números inteiros

- Ficheiro: `TransferPairingPage.tsx`, linha 116: `c.impliedRate?.replace(/0+$/, '')`.
- Problema: (a) reimplementa `formatRate` de `lib/format.ts` (114-121), que usa vírgula decimal e não corta o ponto; (b) a versão local deixa ponto decimal em pt-PT (o teste `TransferPairingPage-details.test.tsx` 53 fixa «0.17»; `ReportPage` mostra «0,165»); (c) para taxas inteiras perde dígitos: `'10.000'` vira `'10.'` e `'100'` vira `'1'`.
- Cenário: uma transferência entre moedas com taxa inteira mostra «taxa efetiva 1» para 100.
- Recomendação: usar `formatRate`; corrigir o teste para afirmar vírgula e taxa inteira.

#### WEB-08-07 (médio, confirmado) Eliminação de regra sem teste

- Ficheiro: `RulesPage.tsx` 61-64 (`remove`) e 167-181 (`ConfirmDialog`). `RulesPage-actions.test.tsx` (122 linhas, lidas por inteiro) cobre criar, ativar/desativar e erro de leitura, mas nenhum teste de «Eliminar» nem de confirmação/cancelamento.
- Também não há teste de que utilizadores só de leitura não veem os botões de ação (`writable`).
- Recomendação: teste de fluxo de eliminação (confirmar envia `DELETE`; cancelar não envia) e teste de ausência de ações em modo de leitura.

#### WEB-08-08 (baixo, confirmado na lógica; efeito plausível) Destino da transferência fica com valor antigo

- Ficheiro: `TransferForm.tsx`, linhas 110 (`setFrom` não altera `toAccountId`), 121-124 (opções de destino filtram `fromAccountId`) e 35 (`targetCard` deriva de `toAccountId`).
- Problema: se o utilizador escolhe como origem a conta que já é destino, o `<select>` de destino deixa de a listar, mas `toAccountId` continua com esse valor.
- Cenário: De=A, Para=B; depois De=B → o select de destino mostra «Escolher» enquanto o estado guarda B. No browser o `required` costuma bloquear o envio; em teste (que usa `fireEvent.submit`) o envio passaria com origem = destino.
- Recomendação: limpar `toAccountId` quando deixa de ser válido (ou quando coincide com a origem).

#### WEB-08-09 (baixo, confirmado) Alterações «sujas» após gravar em Regras

- Ficheiro: `RulesPage.tsx`, linhas 52-55 (após criar, só `pattern` é limpo), 71 (`useIsDirty([pattern, matchType, categoryId])`).
- Problema: `ui/patterns/UnsavedChangesGuard.tsx` (53-58) indica que um formulário reposto após gravar deve desmontar-se ou manter a própria linha de base. Aqui `categoryId` fica preenchido, logo `dirty` continua verdadeiro.
- Cenário: criar uma regra com sucesso e sair da página → aviso de «alterações não guardadas» sem alterações por guardar. Mesmo padrão que P4 (`RatesPage.tsx`), não revisto neste lote.
- Recomendação: repor também `categoryId` (e `matchType`) após sucesso, ou renovar a linha de base.

#### WEB-08-10 (baixo, confirmado) Data não conta como alteração no formulário de transferência

- Ficheiro: `TransferForm.tsx`, linhas 85-86: `dirty` não inclui `date`; o campo de data está na linha 161.
- Cenário: o utilizador altera só a data e sai do ecrã → nenhum aviso e a data perde-se.
- Além disso, `dirty` é um booleano manual em vez de `useIsDirty` (regra 4).
- Recomendação: incluir `date` e usar `useIsDirty`.

#### WEB-08-11 (baixo, plausível) Mesma chave de idempotência após falha que não é 409

- Ficheiro: `TransferForm.tsx`, linhas 31 (`idempotencyKey` gerada uma vez por montagem) e 53.
- Problema: após um 422, o utilizador corrige o valor e reenvia com a mesma chave e outro corpo. Se o servidor guarda a chave com o primeiro corpo, pode devolver erro ou resultado errado.
- Recomendação: confirmar o contrato com a API; se a chave só deve identificar o mesmo pedido, gerar nova chave quando o conteúdo muda após um erro definitivo.

#### WEB-08-12 (baixo, confirmado) Falhas das listas de contas e categorias do relatório não são mostradas

- Ficheiro: `ReportPage.tsx`, linhas 25-27 (só `.data` é usado; sem `isError`/`error`). Os dropdowns de conta (74-81) e categoria (82-89) ficam vazios sem explicação. A falha de pessoas (72) é a única mostrada.
- Recomendação: mostrar `ErrorAlert` para `accounts.error` e `categories.error`.

#### WEB-08-13 (baixo, confirmado) Código repetido e lógica partilhada reimplementada

- `TransactionsPage.tsx` 59-67: `useQuery(['cards'])` duplicado com `select` diferente; bastava derivar `cards` de `allCards`.
- `TransactionsPage.tsx` 119-125 e 197-208 e `TransferPairingPage.tsx` 49-62: a lista de chaves a invalidar está repetida (quase idêntica) em três sítios; falta uma constante ou helper.
- `TransactionsPage.tsx` 84-85 e `RulesPage.tsx` 69: filtro por `parentId` para escolher categorias folha repetido.
- `TransferPairingPage.tsx` 113 reconstrói a chave que já existe em `pairKey` (168).
- Recomendação: consolidar em helpers do módulo.

#### WEB-08-14 (baixo, plausível) Regras de negócio no frontend (apenas como condição de UI)

- `TransactionsPage.tsx` 329: decide quais movimentos têm categoria editável (`kind` e `reversalOfId`).
- `TransferPairingPage.tsx` 235: decide quando se pode confirmar sem fatura em dívida (`owes ? !selected : !allowExcess`).
- `RulesPage.tsx` 69: só categorias folha são oferecidas.
- Regra 5 do `AGENTS.md`/regras do frontend (autorização e regras nunca no frontend): é conveniência de UI, mas as mesmas condições têm de ser impostas no servidor. Não verificado neste lote.
- Recomendação: confirmar que a API recusa os casos; se sim, manter como UI, com comentário a dizê-lo.

#### WEB-08-15 (baixo, confirmado) Textos montados por concatenação e avisos fora do componente `Alert`

- `TransferPairingPage.tsx` 95-96: três frases do catálogo unidas com `{' '}`; a regra 9 pede uma chave por mensagem (com `Trans` se houver formatação).
- `ReportPage.tsx` 72: `${t('peopleError')} ${problemMessage(...)}` concatena frase do catálogo com mensagem.
- `ReportPage.tsx` 207 e `TransferPairingPage.tsx` 93: `<div className="alert alert--warning" role="alert">` em vez do componente `Alert` da `ui`.
- `TransferForm.tsx` 143: rótulo de montante com `(${moeda})` concatenado ao texto traduzido.

#### WEB-08-16 (baixo, confirmado) Códigos crus visíveis ao utilizador

- `StatementList.tsx` 80: `STATEMENT_STATUS_LABELS[s.status] ?? s.status` mostra o código do estado se faltar a tradução.
- `UtilitiesPage-forms.test.tsx` 110 fixa que um tipo de serviço desconhecido aparece cru («solar») na lista de fornecedores. O comportamento é do `UtilitiesPage` (fora deste lote), mas o teste consagra-o.
- Recomendação: mostrar um rótulo genérico traduzido (por exemplo, «Outro») e não o código.

#### WEB-08-17 (baixo, confirmado) Testes com asserções fracas ou nome que não corresponde ao que verificam

- `TransferForm.test.tsx` 53-63: o teste «sends the amount received…» verifica só que a propriedade `receivedAmount` existe (linha 62); não verifica o valor 140 nem o formato enviado.
- `UtilitiesPage-forms.test.tsx` 113-120: o nome diz «shows the chosen supplier»; a asserção só verifica o pedido à API (`bills/list/p3`), não o valor do select.
- `UtilitiesPage-forms.test.tsx` 182-198: o teste preenche só o total e submete; o `fireEvent.submit` salta a validação nativa, por isso o teste passa com datas vazias e depende do servidor para recusar. Falta cobrir a validação do cliente.
- `ReportPage.test.tsx` 81-91: o nome diz «nunca se somam euros e reais»; o teste só confirma que existem as secções de cada moeda.

#### WEB-08-18 (baixo, confirmado) Pesquisa de movimentos sem atraso (debounce)

- `TransactionsPage.tsx` 230-237 e 76: cada tecla altera `search`, que faz parte da chave da consulta e do pedido `GET /finance/transactions?limit=100`.
- Cenário: escrever uma palavra de dez letras faz dez pedidos de lista de até 100 movimentos.
- Recomendação: atrasar o valor em ~300 ms ou aplicar a pesquisa ao Enter.

#### WEB-08-19 (baixo, plausível) Moeda por omissão e prefixo de cartão em `TransferForm`

- `TransferForm.tsx` 46-47 e 49: `amountRule(fromAccount?.currency ?? 'EUR')` e `currency: fromAccount?.currency ?? 'EUR'` usam `EUR` como fallback se a conta de origem faltar.
- Linha 35: o destino cartão é codificado como prefixo de string `card:${id}` dentro do mesmo `toAccountId`.
- Recomendação: tratar a ausência de conta como erro de validação; representar o destino com tipo discriminado.

#### WEB-08-20 (baixo, confirmado) Confirmação pendente não se limpa após emparelhar

- `TransferPairingPage.tsx` 33 e 146-149: `confirming` guarda a chave do par. `onSuccess` (46-63) não o repõe a `null`.
- Efeito: se a mesma chave voltar à lista, o aviso reabre sozinho. Baixo risco, mas estado residual.

#### WEB-08-21 (baixo, confirmado) Comentários desatualizados e números mágicos

- `TransactionsPage.tsx` 28-31: o bloco «Divulgação progressiva» (sobre a página) fica acima de `accountsByFlow` (32-35); o comentário está no sítio errado.
- `TransactionsPage.tsx` 325: referência de processo («QA 1.2, D3») no código.
- `TransactionsPage.tsx` 73: `limit=100` sem constante.
- `ReportPage.tsx` 29 e 42: dia `-15` repetido como número mágico; a URL de saldos (42) é montada por concatenação, ao contrário de `views` (29-33) que usa `URLSearchParams`.

#### WEB-08-22 (baixo, confirmado) Casts `!` que silenciam o compilador

- `RefundPanel.tsx` 240: `chosen[expenseTransactionId]!` (seguro hoje porque `setAmount` atualiza os dois estados juntos, mas não é verificado pelo tipo).
- `ReportPage.tsx` 168-172: `balances.data!.benefits!` depois de já ter sido testado com `?.`.
- `RefundPanel.tsx` 226: `creditId` entra na URL sem `encodeURIComponent` (UUID, risco baixo).

#### WEB-08-23 (baixo, confirmado) Controlos nativos em vez dos componentes da `ui`

- `TransferForm.tsx` 109-117 e 120-139 usam `<select>` nativo, e 161 `<input type="date">`, em vez de `SelectField`/`DateField` da `ui` (DS 07 D-M2 já assinala que `DateField` existe). Inconsistência visual e de acessibilidade a validar.

#### WEB-08-24 (baixo, confirmado) Lacunas de teste de fluxos críticos

- `TransferPairingPage-details.test.tsx`: não há teste de sucesso do emparelhamento normal (sem cartão): corpo enviado sem `statementId`, invalidação e foco no título. Só existe sucesso no caminho do cartão (128-139).
- `ReportPage.test.tsx`: não há teste de erro (`t('loadError')`, linha 102) nem de carregamento.
- `TransactionsPage`: não há teste neste lote para recategorização, cancelamento nem para a proposta de regra (ver WEB-08-01 e WEB-08-02). Ficheiros de teste de `TransactionsPage` não estão no lote; não verificado se existem noutro sítio.

---

##### Pontos verificados sem achado

- `RefundPanel.tsx` (340 linhas): o fluxo de distribuição usa `toApiDecimal` com `amountRule`, separa linhas escolhidas de pesquisa, protege o duplo envio com `link.isPending`, e a focagem é restaurada. Sem achado relevante além de WEB-08-22.
- Os valores monetários no lote são strings (`signOf` e `formatMoney`, sem `Number`). Sem `number` em cálculo monetário.
- Os pontos de dias anteriores (FIN-29, FIN-93, IMP-R01, IMP-R04, documentos QR) não aparecem neste lote e não foram verificados.

---

##### Cobertura

Lidos por inteiro com Read (sem offset, até ao fim de cada ficheiro):

- RefundPanel.tsx: lido por inteiro (340 linhas)
- ReportPage.tsx: lido por inteiro (305 linhas)
- ReportPage.test.tsx: lido por inteiro (207 linhas)
- RulesPage-actions.test.tsx: lido por inteiro (122 linhas)
- RulesPage.tsx: lido por inteiro (184 linhas)
- StatementList.tsx: lido por inteiro (98 linhas)
- TransactionsPage.tsx: lido por inteiro (423 linhas)
- TransferForm.test.tsx: lido por inteiro (99 linhas)
- TransferForm.tsx: lido por inteiro (170 linhas)
- TransferPairingPage-details.test.tsx: lido por inteiro (178 linhas)
- TransferPairingPage.tsx: lido por inteiro (247 linhas)
- UtilitiesPage-forms.test.tsx: lido por inteiro (199 linhas)

Total: 12 de 12 lidos por inteiro.

Contexto consultado só por grep (não contado como lido): `lib/format.ts` (`formatRate`, `signOf`, `todayIso`, `KIND_LABELS` via catálogo), `ui/patterns/UnsavedChangesGuard.tsx` (`useIsDirty`), `ui/feedback/messages.tsx` (`problemMessage`, `ErrorAlert`), `modules/finance/pages/FormShell.tsx` (linhas 30-70). Ficheiros fora do lote como `UtilitiesPage.tsx`, `TransactionsPage` tests, `translateError` e `RatesPage.tsx` não foram lidos e não sustentam nenhum achado acima.

Não lidos: nenhum.

#### Achados do lote 09 (apps/web, finanças: utilidades, benefícios, faturas, cartões, orçamento)

Fonte: origin/main em `/private/tmp/claude-501/s/905094575573/scratchpad/main-ro`, só leitura. Caminhos abaixo são relativos à raiz do repositório (`apps/web/src/modules/finance/pages/...`).

Não foram corridos testes nem a suite. Os achados vêm da leitura integral dos 22 ficheiros e das regras de `regras-frontend.md`. Os ficheiros de componentes que os testes importam (`BenefitImport.tsx`, `BenefitCardsPage.tsx`, `BudgetPage.tsx`, `CardsPage.tsx`, `ContractsPage.tsx`, `BillSettlement.tsx`, `lib/format.ts`, `lib/amount.ts`, `test-utils`) estão fora do lote e não foram lidos. Quando um achado depende deles, marca-se como «plausível».

Pontos de dias anteriores (FIN-29, FIN-93, IMP-R01, IMP-R04, QR) não aparecem neste lote como código lido. Não são tratados aqui como confirmados. IMP-R04 é apenas referido como risco de caracterização nos testes (WEB-09-16).

---

##### Achados

#### Médio

**WEB-09-01. Formulário de fatura perde linhas e leituras sem aviso (confirmado)**
- Ficheiro: `apps/web/src/modules/finance/pages/UtilitiesPage.tsx`, linhas 551-564 (lista `useIsDirty`) face ao estado nas linhas 524 (`readingKind`) e 526 (`lineAmounts`).
- Descrição: a lista de dependências de `useIsDirty` do `BillForm` inclui `periodStart`, `totalAmount`, `consumption`, `previousReading` etc., mas não inclui `readingKind` nem `lineAmounts`. O `UnsavedChangesGuard` não reage quando só se preenchem as linhas de valor (ENERGY/TAX/FIXED_FEE/OTHER) ou o tipo de leitura. Os `ProviderForm` e os outros formulários da mesma página incluem todos os seus campos.
- Cenário: o utilizador preenche só os valores por tipo de linha (quatro campos) e clica noutra secção do menu. Não aparece o aviso de alterações por guardar e os valores perdem-se. Regra 4 (`useIsDirty` deve cobrir o estado sujo).
- Recomendação: incluir `readingKind` e `lineAmounts` na lista (ou passar o objeto de estado) e acrescentar um teste de regressão que escreve só numa linha de valor e verifica que o guard fica sujo.

**WEB-09-02. Mensagens cruas da API mostradas ao utilizador (confirmado)**
- Ficheiros e linhas: `UtilitiesPage.tsx` 159 (`ProviderForm`), 582 (`BillForm`), 404-405 (`VarianceView`/comparação).
- Descrição: os três pontos mostram `error.detail ?? error.title` diretamente, sem passar pelo catálogo por código. A regra 7 proíbe interpretar frases da API e a regra 8 proíbe mostrar mensagens por omissão do class-validator ou detalhes internos.
- Cenário: quando a API devolve uma mensagem de validação em inglês ou um detalhe técnico, o utilizador vê esse texto no ecrã, misturado com a interface em pt-PT. Com `detail` ausente cai para `title`, que também não é traduzido.
- Recomendação: usar o caminho de tradução por código de erro (o mesmo que `ErrorAlert` ou o catálogo de `lib/problem-text`), e mostrar um texto genérico do catálogo quando não houver código conhecido.

**WEB-09-03. Falhas que não são `ApiError` são engolidas nos formulários de criação (confirmado)**
- Ficheiros e linhas: `UtilitiesPage.tsx` 141 (`ProviderForm`) e 549 (`BillForm`): `const error = create.error instanceof ApiError ? ... : null`.
- Descrição: se a mutação falhar por outra causa (rede em baixo, `TypeError` do fetch, ou uma exceção lançada dentro de `mutationFn` como `toApiDecimal` na linha 538), `create.error` não é `ApiError` e nenhum erro é mostrado. A comparação das linhas 403-405 trata este caso com `t('compare.genericError')`, o que mostra que o padrão existe mas não foi aplicado aqui.
- Cenário: o utilizador, sem ligação, clica em «Registar fatura». O botão volta ao estado normal e não aparece nada, por isso não sabe se a fatura foi gravada.
- Recomendação: mostrar sempre um erro genérico do catálogo quando `create.isError` e o erro não for `ApiError`, com o mesmo padrão de `VarianceView`.

**WEB-09-04. Comparação de faturas pode ficar com «para comparar com» igual à fatura escolhida (confirmado)**
- Ficheiros e linhas: `UtilitiesPage.tsx` 378 (`setCompareId` sem reset de `againstId`), 389-397 (opções de `cmp-b` filtradas por `compareId`), 218 (query com `compareId` e `againstId`).
- Descrição: `againstId` só é repomado quando o utilizador o altera. Se escolher como «comparar» a fatura que já está em `againstId`, essa opção desaparece do segundo `select`, que passa a mostrar o placeholder. Mas o estado mantém o id e a query continua a enviar `previousBillId` igual ao `compareId`.
- Cenário: escolher fatura B como «comparar com»; depois escolher B como fatura a comparar. O `select` mostra «fatura anterior» mas a `VarianceView` mostra B contra B, com variação zero e uma leitura errada.
- Recomendação: quando `compareId` coincide com `againstId`, limpar `againstId` (ou derivar o valor efetivo e não o estado). Acrescentar teste com esta sequência.

**WEB-09-05. Leitura do cabeçalho CSV confunde delimitadores quando os nomes entre aspas contêm vírgulas (plausível na prática; confirmado na lógica)**
- Ficheiro e linhas: `apps/web/src/modules/finance/pages/benefit-import-model.ts`, 31-39 (`headerColumns`) e a escolha de delimitador na linha 34.
- Descrição: o delimitador escolhe-se pelo número de ocorrências. Com um ficheiro `;` cujo cabeçalho tem nomes entre aspas com mais vírgulas do que pontos e vírgulas, a vírgula é escolhida. Exemplo: `"Data";"Valor, bruto, IVA";"Obs, a, b"` tem 2 `;` e 4 `,`, e o resultado é `['Data";"Valor', 'bruto', 'IVA";"Obs', 'a', 'b"']`. Os aspas só são retirados nas extremidades de cada coluna, por isso os nomes ficam mal formados.
- Cenário: o utilizador carrega um extrato cujas colunas têm vírgulas no nome. Os seletores de coluna mostram nomes partidos, e ou não se consegue mapear o valor ou mapeia-se a coluna errada.
- Recomendação: analisar a linha com respeito por aspas (ou pelo menos ignorar delimitadores dentro de aspas) e acrescentar um teste com nomes entre aspas que contenham o delimitador. Os testes atuais de `benefit-import-model.test.ts` só cobrem BOM e aspas simples nas extremidades.

**WEB-09-06. Fluxos críticos da página de utilidades sem teste no lote (confirmado)**
- Ficheiros: `UtilitiesPage.tsx` (linhas 146-186, 250-258, 261-271, 346-359, 373-409, 416-506) face aos testes do lote.
- Descrição: nos testes do lote, só `amounts.test.tsx` renderiza `UtilitiesPage`, e só para o `BillForm` com `toApiDecimal`. Não há teste para: a comparação de faturas (`VarianceView`, `compare.*`), o erro ao carregar a lista paginada (`bills.loadError`) e ao pedir mais (`bills.moreError`), o erro de criação do fornecedor (WEB-09-03), o guard de alterações do `BillForm` (WEB-09-01) nem a regressão de WEB-09-04.
- Cenário: qualquer alteração à comparação ou à paginação pode quebrar sem falhar um teste.
- Recomendação: acrescentar testes de comportamento para estes estados, incluindo o caso de `againstId` igual a `compareId` e o guard com linhas preenchidas.

#### Baixo

**WEB-09-07. Fornecedor selecionado fica obsoleto e o painel fica em branco (confirmado na estrutura; plausível no disparo)**
- Ficheiro e linhas: `UtilitiesPage.tsx` 67-69 (`useEffect` que define `providerId` a partir de `providers`), 73 (`current`), 118 (render condicional).
- Descrição: a seleção por omissão é feita num `useEffect` com estado (estado derivado) e só corre quando `providerId` está vazio. Se o `providerId` apontar para um fornecedor que deixou de estar na lista (após `invalidateQueries`), `current` fica `null` e o painel não renderiza, sem fallback para o primeiro fornecedor.
- Recomendação: derivar o fornecedor efetivo com `providerId` se existir na lista, senão o primeiro; deixar de usar `useEffect` para isso.

**WEB-09-08. A comparação de faturas não mostra estado de carregamento (confirmado)**
- Ficheiro e linhas: `UtilitiesPage.tsx` 216-220 (query `variance`) e 401-408 (só `variance.isError` e `variance.data` são tratados).
- Descrição: enquanto `variance` carrega, a área não mostra nada. A regra 14 exige estados de carregamento.
- Recomendação: mostrar um `role="status"` com texto do catálogo enquanto `variance.isFetching` e `compareId` estiver definido.

**WEB-09-09. Cursor da lista de faturas não é codificado no URL (plausível)**
- Ficheiro e linha: `UtilitiesPage.tsx` 210 (`&cursor=${pageParam}`).
- Descrição: o cursor é concatenado sem `encodeURIComponent`. Os cursores opacos podem conter caracteres reservados (`+`, `=`, `/`), que o servidor leria mal. O `previousBillId` na linha 218 tem o mesmo problema, embora os ids sejam UUID (ADR-0012), por isso é menos provável.
- Recomendação: usar `URLSearchParams` ou `encodeURIComponent` nos dois sítios, com um teste que passe um cursor com caracteres reservados.

**WEB-09-10. Narrativa e limitações da API mostradas como texto livre (plausível)**
- Ficheiro e linhas: `UtilitiesPage.tsx` 429 (`v.narrative`) e 497-503 (`v.limitations`, com `key={l}` na linha 500).
- Descrição: o texto explicativo e as limitações vêm da API como frases. A regra 9 e a regra 7 exigem textos de interface pelo catálogo. Se `limitations` tiver duas frases iguais, a chave da lista colide.
- Nota: não se consegue confirmar sem o contrato de `BillVariance` em `lib/api`, que está fora do lote. Se a API devolver códigos, isto não é um problema.
- Recomendação: confirmar o contrato. Se forem frases, passar a códigos com parâmetros. Usar o índice ou um código como chave.

**WEB-09-11. Montantes da comparação mostrados com «EUR» por omissão (plausível)**
- Ficheiro e linhas: `UtilitiesPage.tsx` 418 (`const cur = v.current?.currency ?? 'EUR'`), usado em 454-457 e 490.
- Descrição: se `v.current` faltar mas as linhas de decomposição existirem, os montantes são formatados como EUR sem a moeda vir da API. A regra 11 exige que a moeda venha do dado.
- Recomendação: não usar fallback de moeda; mostrar o montante sem moeda ou não mostrar a decomposição quando faltar `current`.

**WEB-09-12. `Number()` sobre montantes na escala das barras (confirmado; desvio controlado da regra 10)**
- Ficheiro e linhas: `UtilitiesPage.tsx` 227 (`maxTotal`) e 333 (largura da barra), ambos com `eslint-disable no-restricted-syntax`.
- Descrição: a justificação no código é válida para a escala visual, mas a regra 10 diz para nunca usar `number` em montantes. A conversão está espalhada em duas linhas e pode ser copiada para cálculos reais.
- Recomendação: mover o cálculo da percentagem para um helper de `lib/amount` que devolva a proporção, para que a exceção fique num único sítio com teste.

**WEB-09-13. Duas fontes de dados para as mesmas faturas e chaves de consulta sem prefixo (confirmado)**
- Ficheiro e linhas: `UtilitiesPage.tsx` 199-203 (`['bill-history', provider.id]`) e 207-214 (`['bill-list', provider.id]`); 216-218 (`['bill-variance', ...]`); 61-64 (`['providers']`).
- Descrição: a mesma página carrega as faturas duas vezes (histórico e lista paginada). O histórico alimenta a contagem, o `newestFirst` e os seletores de comparação, e a lista alimenta a tabela. As chaves novas não têm prefixo de aplicação (regra 2; P5 de `ADR-0054` está por fazer). Isto é estado duplicado do servidor com duas origens.
- Recomendação: usar uma única consulta para os seletores ou documentar porque são precisas duas. Usar prefixo `['finance', ...]` nas chaves novas.

**WEB-09-14. Validação de datas em falta no formulário de fatura (confirmado)**
- Ficheiro e linhas: `UtilitiesPage.tsx` 586-598 (campos de data com `required` e sem relação entre eles), 538-543 (envio).
- Descrição: nada impede `periodEnd` anterior a `periodStart`, nem `dueDate` anterior a `issueDate`. O erro só vem do servidor, e cai no caminho de WEB-09-02.
- Recomendação: validação simples no cliente com mensagem do catálogo, sem substituir a validação do servidor.

**WEB-09-15. Código morto e non-null assertions na vista de variação (confirmado)**
- Ficheiro e linhas: `UtilitiesPage.tsx` 421-426 (tuplo com terceiro elemento sempre `true`, nunca lido) e 486-490 (`val!` dentro de `filter` e `map`).
- Recomendação: remover o terceiro elemento e tipar a linha com um tipo próprio, sem `!`.

**WEB-09-16. Testes de caracterização fixam a classificação de possível duplicado (plausível)**
- Ficheiro e linhas: `benefit-import-characterization.test.tsx` 102-115 (`PROBABLE` mostrado como «Parecida com outra» e não pré-selecionado) e 174-176 (texto «possível duplicado»).
- Descrição: os testes dizem que estão a fixar o comportamento atual. Se o defeito IMP-R04 (linhas marcadas como prováveis duplicadas) for confirmado no componente `BenefitImport.tsx`, que não foi lido, estes testes passam a proteger o defeito.
- Recomendação: antes de refatorar com base neles, confirmar IMP-R04 e marcar estas asserções como a rever.

**WEB-09-17. Mês do mock em UTC e não no mês local (plausível)**
- Ficheiros e linhas: `benefit-cards-focus.test.tsx` 47 e `benefit-cards-read-only.test.tsx` 46 (`new Date().toISOString().slice(0, 7)`), face a `budget-focus.test.tsx` 16 e `budget-read-only.test.tsx` 15 (`currentMonth()`).
- Descrição: nos dois primeiros, o mês da URL vem de UTC. Em Portugal, nas primeiras horas do mês (horário de verão, UTC+1), UTC ainda está no mês anterior. Nesse intervalo o mock não corresponde ao mês que o componente pede, e o teste falha de forma intermitente. Não se confirma sem ver como `BenefitCardsPage` calcula o mês, que está fora do lote.
- Recomendação: usar `currentMonth()` de `lib/format`, como os testes de orçamento.

**WEB-09-18. Duplicação de helpers e de um teste nos testes (confirmado)**
- Ficheiros e linhas: `benefit-import-model.test.ts` 5-6 e 30-32 (o teste «sem colunas num ficheiro vazio» aparece duas vezes); `READER` e `open` repetidos em `accounts-read-only.test.tsx` 12, `benefit-cards-read-only.test.tsx` 14, `budget-read-only.test.tsx` 14 e `cards-read-only.test.tsx` 13; `preview`, `bodies` e `send` repetidos em `benefit-import-characterization.test.tsx` 62-75 e `benefit-redeclare.test.tsx` 54-65.
- Recomendação: mover os helpers para `test-utils` ou para um ficheiro comum de testes, e remover o teste duplicado.

**WEB-09-19. Asserções fracas e seletores frágeis (confirmado)**
- Ficheiros e linhas: `amounts.test.tsx` 83 (o valor esperado é `formatMoney`, a própria função em teste, em vez de um texto fixo); `benefit-purchase-guards.test.tsx` 59-62 (encontra o formulário por `form.card h2` e `textContent`) e 64-65 (seletores `#pu-amount`, `#pu-desc`, `#pu-cat` em vez de rótulos acessíveis).
- Recomendação: esperar um texto fixo para o valor formatado, e localizar campos pelo nome acessível, como o resto da suite.

**WEB-09-20. Casts que silenciam o compilador em dados de teste e no tipo de seleção (confirmado)**
- Ficheiros e linhas: `benefit-import-model.ts` 17 (`Selection = { recordId: string } & Record<string, unknown>`, sem forma real); `benefit-import-characterization.test.tsx` 17-18 (`as unknown as`); `benefit-movements-paging.test.tsx` 44-58; `card-line-stale.test.tsx` 29 e 36; `card-stale-data.test.tsx` 33-41; `budget-focus.test.tsx` 49.
- Recomendação: tipar as fixtures com objetos completos ou `Partial` com tipo explícito, e apertar `Selection` com o tipo real das seleções.

**WEB-09-21. Datas e unidades por omissão fora do fuso e dependentes de regra (plausível)**
- Ficheiro e linhas: `UtilitiesPage.tsx` 512-513 (`issueDate` e `dueDate` com `todayIso()`), 521 (unidade `m³`/`kWh` por tipo de serviço).
- Descrição: a regra 12 exige «hoje» no fuso do agregado. `todayIso()` vem de `lib/format`, que não foi lido, por isso não se confirma o fuso. A unidade por omissão repete a regra de tipo de serviço, que também está em `SERVICE_TYPE_KEYS`.
- Recomendação: confirmar em `lib/format` que `todayIso` usa o fuso do agregado. Centralizar a unidade por tipo de serviço.

---

##### Cobertura

Cada ficheiro da lista foi lido por inteiro com a ferramenta Read (sem truncagem; os de teste foram lidos do início ao fim).

- apps/web/src/modules/finance/pages/UtilitiesPage.tsx: lido por inteiro (686 linhas)
- apps/web/src/modules/finance/pages/accounts-read-only.test.tsx: lido por inteiro
- apps/web/src/modules/finance/pages/amounts.test.tsx: lido por inteiro
- apps/web/src/modules/finance/pages/api-error-states.test.tsx: lido por inteiro
- apps/web/src/modules/finance/pages/benefit-cards-focus.test.tsx: lido por inteiro
- apps/web/src/modules/finance/pages/benefit-cards-read-only.test.tsx: lido por inteiro
- apps/web/src/modules/finance/pages/benefit-import-characterization.test.tsx: lido por inteiro
- apps/web/src/modules/finance/pages/benefit-import-focus.test.tsx: lido por inteiro
- apps/web/src/modules/finance/pages/benefit-import-model.test.ts: lido por inteiro
- apps/web/src/modules/finance/pages/benefit-import-model.ts: lido por inteiro
- apps/web/src/modules/finance/pages/benefit-import-stale.test.tsx: lido por inteiro
- apps/web/src/modules/finance/pages/benefit-movements-paging.test.tsx: lido por inteiro
- apps/web/src/modules/finance/pages/benefit-purchase-guards.test.tsx: lido por inteiro
- apps/web/src/modules/finance/pages/benefit-redeclare.test.tsx: lido por inteiro
- apps/web/src/modules/finance/pages/bill-payments-read-only.test.tsx: lido por inteiro
- apps/web/src/modules/finance/pages/bill-settlement.test.tsx: lido por inteiro
- apps/web/src/modules/finance/pages/budget-focus.test.tsx: lido por inteiro
- apps/web/src/modules/finance/pages/budget-read-only.test.tsx: lido por inteiro
- apps/web/src/modules/finance/pages/card-inline-focus.test.tsx: lido por inteiro
- apps/web/src/modules/finance/pages/card-line-stale.test.tsx: lido por inteiro
- apps/web/src/modules/finance/pages/card-stale-data.test.tsx: lido por inteiro
- apps/web/src/modules/finance/pages/cards-read-only.test.tsx: lido por inteiro

Total: 22 de 22 lidos por inteiro. Não lidos: nenhum.

Fora do lote, não lidos e referidos apenas como dependência: `BenefitImport.tsx`, `BenefitCardsPage.tsx`, `BudgetPage.tsx`, `CardsPage.tsx`, `ContractsPage.tsx`, `BillSettlement.tsx`, `CardLineChoice.tsx`, `lib/format.ts`, `lib/amount.ts`, `lib/api.ts`, `test-utils`. Os achados que dependem deles estão marcados como plausíveis.

#### Achados do lote 10 (apps/web, finance/pages: importação, cartões, contratos, consumos)

Revisão só de leitura sobre origin/main (raiz `main-ro`). Nenhum ficheiro alterado, nenhum teste corrido.
Os 26 ficheiros do lote são quase todos testes e pequenos módulos auxiliares. Os componentes que estes testes exercitam (ImportPage.tsx, CardTools, CardPaymentForm, ImportFileSteps.tsx, BenefitImport.tsx, ContractsPage.tsx, UtilitiesPage.tsx) estão fora do lote. Quando um achado depende do comportamento desses componentes, usei apenas o que os testes pinam, marquei-o como «plausível» e indiquei a fonte. Uso de grep só para contexto (ImportPage.tsx linhas 260, 380, 386; ImportFileSteps.tsx linhas 30, 105; BenefitImport.tsx linha 79).

Contagem: alto 1, médio 8, baixo 8.

##### Achados

#### WEB-10-01 (alto, confirmado no código; impacto plausível): erro num pedido de estado é lançado cru e a importação pode ser repetida

- Ficheiro: `apps/web/src/modules/finance/pages/import-confirmation.ts`, linhas 33-37.
- Problema: o comentário das linhas 18-22 diz que uma falha de confirmação em segundo plano é mostrada como timeout 504 «de propósito», porque algumas linhas podem já estar gravadas e a pessoa deve verificar antes de repetir. Mas o `await fetchStatus(...)` da linha 36 não tem try/catch. Um erro de rede ou um 5xx num pedido de estado a meio da confirmação propaga-se tal como veio, sem o código `IMPORT_CONFIRMATION_INTERRUPTED` nem o 504.
- Cenário de falha: a pessoa confirma um lote grande; a meio, a ligação cai no pedido de `/finance/imports/{id}/confirmation`. O ecrã mostra um erro genérico ou cru, não o aviso «verifique antes de repetir». A pessoa carrega de novo em «Importar» e pode gravar as linhas já registadas (a deteção de duplicados só cobre parte dos casos, ver os testes de declaração em `import-declaration.test.tsx`).
- Cobertura: `import-confirmation.test.ts` não tem nenhum caso em que `fetchStatus` rejeite. O comportamento de falha só é testado para o estado `FAILED` e para `DONE` sem resultado.
- Recomendação: envolver o pedido de estado num try/catch que converta qualquer erro de rede ou 5xx no mesmo `ApiError` 504 com `IMPORT_CONFIRMATION_INTERRUPTED`. Acrescentar teste de regressão com `fetchStatus` a rejeitar na segunda chamada, antes de alterar o código.

#### WEB-10-02 (médio, confirmado no código): polling sem limite nem cancelamento

- Ficheiro: `apps/web/src/modules/finance/pages/import-confirmation.ts`, linhas 31-37 (`while (status.state === 'RUNNING')`, `sleep` com intervalo de 1,5 s).
- Problema: o ciclo não tem número máximo de tentativas, prazo nem `AbortSignal`. Se a API devolver `RUNNING` de forma persistente (um job preso), o ecrã fica a girar indefinidamente e o polling continua mesmo depois de a pessoa sair da página, porque não há forma de o parar. Não há teste para RUNNING persistente nem para cancelamento.
- Cenário de falha: confirmação presa em `RUNNING`; a pessoa muda de ecrã e o cliente continua a pedir o estado a cada 1,5 s, indefinidamente.
- Recomendação: um prazo máximo (por exemplo, número de tentativas ou tempo total) que termine com o erro 504 já previsto, e um `AbortSignal` ligado ao desmontar do componente. Acrescentar teste com `fetchStatus` a devolver sempre `RUNNING`.

#### WEB-10-03 (médio, confirmado: divergência de contrato nos fixtures): `duplicateReason` com formato diferente entre ficheiros de teste

- Ficheiro: `apps/web/src/modules/finance/pages/import-declaration.test.tsx`, linha 23 (`duplicateReason: verdict === 'NEW' ? null : 'Parece repetida.'`).
- Comparação: `import-characterization.test.tsx`, linha 29, usa `{ code: 'IMPORT_REASON_SAME_AMOUNT_NEARBY' }`. Os outros testes do lote também usam a forma de código. O campo é tratado como objeto com `code` em toda a parte, e este fixture usa uma string livre que a API não envia.
- Problema: os testes de declaração passam com um formato que o servidor não devolve. Se o componente renderizar `duplicateReason.code` ou o texto, este caso não o apanha. É o mesmo tipo de desvio que alimenta falsos positivos na pré-visualização relida (IMP-R04).
- Recomendação: usar `{ code, params }` no fixture e, se preciso, acrescentar um teste que cubra o texto traduzido pelo catálogo.

#### WEB-10-04 (médio, confirmado): o teste «nenhum ecrã abre diálogo nativo» só verifica o módulo finance

- Ficheiro: `apps/web/src/modules/finance/pages/confirmations.test.tsx`, linha 13 (`import.meta.glob(['../**/*.{ts,tsx}', ...])`) e linha 35 (`it('no screen opens a native browser dialog')`).
- Problema: o glob é relativo a `pages/`, por isso `../**` cobre só `modules/finance/**`. O nome do teste diz «nenhum ecrã», mas platform e os restantes módulos ficam por verificar. Há assim uma garantia parcial apresentada como total.
- Cenário de falha: um `confirm(...)` novo num ecrã de `platform/` passa no teste, porque não é lido.
- Recomendação: alargar o glob à raiz de `src` (por exemplo `../../../**`) e ajustar o nome do teste ou a expectativa de ficheiros (`toBeGreaterThan(20)` deixa de ser adequado).

#### WEB-10-05 (médio, plausível): as expectativas de «hoje» usam o mesmo helper que o componente, sem relógio controlado

- Ficheiros: `apps/web/src/modules/finance/pages/cards.test.tsx`, linhas 155, 216 e 352 (`todayIso()` a construir os URLs esperados), e comentário da linha 351 («a data do reembolso é hoje por omissão»).
- Problema: os testes calculam o «hoje» com `todayIso()` de `lib/format` e não usam `vi.setSystemTime`. Assim, qualquer erro de fuso no cálculo de «hoje» (regra 12 do lote: datas civis no fuso do agregado; ADR-0054 §4 como dívida conhecida) fica igual nos dois lados e os testes passam.
- Recomendação: fixar o relógio com `vi.useFakeTimers` ou `vi.setSystemTime` numa data conhecida e escrever o URL esperado à mão, com um caso perto da meia-noite.

#### WEB-10-06 (médio, plausível): moeda fixa nos rótulos, sem teste com cartão que não seja EUR

- Ficheiros: `apps/web/src/modules/finance/pages/cards.test.tsx`, linhas 160 (`'Valor devolvido (EUR)'`), 187, 191, 226, 243 (`'Valor (EUR)'`) e 173 (conta `EUR`). O cartão de referência, linha 20, também é EUR.
- Problema: os rótulos do formulário de pagamento e de devolução incluem «(EUR)». Se o componente tiver a moeda fixa no texto, um cartão em BRL mostra «EUR» e o valor é lido como se fosse euros. Os testes só usam EUR e não conseguem distinguir.
- Cenário de falha: um cartão em BRL; a pessoa vê «Valor (EUR)» e escreve um valor em reais achando que é euros.
- Recomendação: acrescentar um caso com cartão em BRL e verificar que o rótulo e a mensagem «já existe uma despesa de …» usam a moeda do cartão. Confirmar a fonte do rótulo em `CardPaymentForm` e `CardTools`, que estão fora do lote.

#### WEB-10-07 (médio, plausível): regra de negócio no frontend sobre que contas recebem extratos

- Ficheiro: `apps/web/src/modules/finance/pages/import-detection.ts`, linha 4 (`isImportTarget`). Usado em `ImportFileSteps.tsx`, linhas 30 e 105 (grep).
- Problema: a função decide quais contas são alvos de importação (exclui `MEAL_BENEFIT` e passivos que não sejam cartões). As regras do lote dizem que não há regras de negócio no frontend. O teste `import-detection.test.ts` pina esta regra como regra de negócio («quais contas recebem extratos»). Se o servidor aceitar importações noutras contas, a lista do ecrã fica dessincronizada.
- Recomendação: o servidor devolver um indicador (por exemplo `canReceiveStatements`) e o frontend só filtrar por esse valor. Se a lista ficar como está, documentar que é só apresentação e que o servidor é quem valida.

#### WEB-10-08 (médio, plausível): mapeamento fixo por banco com coluna que não existe no fixture

- Ficheiro: `apps/web/src/modules/finance/pages/import-characterization.test.tsx`, linha 18 (cabeçalho `BRADESCO`: `Data;Histórico;Docto.;Crédito (R$);Débito (R$);Saldo (R$)`) e linha 157 (`mapping: { date: 'Data', description: 'Descrição', ... }`).
- Problema: o cabeçalho do fixture não tem coluna «Descrição», tem «Histórico». O teste espera que o mapeamento envie `description: 'Descrição'`. Ou o mapeamento fixo do Bradesco está errado para ficheiros reais, ou o fixture não é representativo. Em ambos os casos o teste passa sem detetar nenhum dos dois problemas. Além disso, o `hintBrazilBank` (`import-detection.ts`, linhas 10-20) decide o mapeamento enviado ao servidor, o que põe conhecimento de layouts bancários no frontend; o comentário diz que é só «pista de apresentação», mas o valor segue para o pedido.
- Recomendação: confirmar com um ficheiro Bradesco real sintético (sem dados pessoais) qual é o nome da coluna; alinhar o fixture e o mapeamento; deixar o servidor ser a fonte do mapeamento, como indica o comentário de `import-detection.ts` linha 8.

#### WEB-10-09 (médio, plausível): um 409 sem código mostra o `detail` do servidor como texto ao utilizador

- Ficheiro: `apps/web/src/modules/finance/pages/cards.test.tsx`, linhas 283 e 290-292. O teste pina que `detail: 'O cartão foi alterado entretanto.'` aparece como texto do alerta, sem `code`.
- Problema: ADR-0036 §3 e a regra 7 do lote dizem que o frontend traduz pelo catálogo por código e não mostra texto livre da API. Este teste confirma o contrário para respostas sem código. O risco é a frase do servidor sair sem tradução (regra 9, pt-PT via catálogo).
- Recomendação: para respostas sem `code`, mostrar a mensagem genérica do catálogo e registar o `detail` só no ambiente de desenvolvimento, ou exigir `code` nesta rota no servidor. Rever o teste em conjunto com a decisão.

#### WEB-10-10 (baixo, confirmado): mensagem de ficheiro ilegível traduzida uma vez, no carregamento do módulo

- Ficheiro: `apps/web/src/modules/finance/pages/decode-statement.ts`, linha 4 (`export const UNREADABLE_STATEMENT = i18next.t('unreadableStatement', { ns: 'imports' })`). Consumidores: `ImportPage.tsx` linha 380 e `BenefitImport.tsx` linha 79 (grep).
- Problema: a tradução é feita uma vez, quando o módulo é carregado. Se a língua mudar (ou o i18n ainda não estiver inicializado nesse momento), a constante fica com o texto do arranque. Com a instalação numa só língua (ADR-0048), o impacto é baixo.
- Recomendação: exportar uma função `unreadableStatementMessage()` que chame `i18next.t` no momento do uso, ou usar a chave diretamente nos consumidores.

#### WEB-10-11 (baixo, plausível): estado IDLE tratado como falha de confirmação

- Ficheiro: `apps/web/src/modules/finance/pages/import-confirmation.ts`, linhas 38-44. Se `status.state` for `IDLE` (por exemplo, a API ainda não registou o arranque), o ciclo não entra, o `if` não se cumpre e o código lança `IMPORT_CONFIRMATION_FAILED` com 504, com o aviso de «verifique antes de repetir».
- Problema: uma confirmação que nem chegou a começar é apresentada como falha possivelmente parcial. Não há teste para `IDLE`.
- Recomendação: tratar `IDLE` como «ainda não arrancou» (nova tentativa limitada) ou como erro próprio, e acrescentar o teste correspondente.

#### WEB-10-12 (baixo, confirmado): asserções frouxas e formatos de dinheiro inconsistentes nos fixtures

- Ficheiro: `apps/web/src/modules/finance/pages/consumption-panel.test.tsx`.
  - Linha 132: `/\+55(,0)? % por dia/` aceita «55» ou «55,0», mas não fixa a formatação. Uma mudança para «55,00» não é detetada.
  - Linhas 15-27 e 111: o helper `bill()` usa `'80.00'` e `'96.00'` (duas casas), enquanto a série das linhas 39-86 usa `'80.000000'` (formato do contrato, seis casas).
  - Linha 155: a linha de imposto é enviada com `amount: '12'`, enquanto `contract-form-characterization.test.tsx` linha 97 pina `'12.50'` para o mesmo tipo de campo.
- Problema: os fixtures não seguem o formato único de montantes que o lote exige (strings com seis casas no contrato, formatação em `lib/amount`). Os testes podem passar com formatos que a API não usa.
- Recomendação: usar um helper de fixtures no formato do contrato e fixar a formatação exata (`+55,00 % por dia` ou o que o `lib/amount` produzir).

#### WEB-10-13 (baixo, confirmado): fixtures e helpers duplicados entre ficheiros de teste

- Ficheiros: os `import-*.test.tsx` do lote repetem `ACCOUNT`, `record(n, …)`, `PREVIEW` e `openPreview` (por exemplo `import-category-focus`, `import-category-kept`, `import-declaration`, `import-characterization`, `import-card-inline-category`, `import-file-steps`, `import-focus`). Os `contracts-*.test.tsx` e `contract-form-characterization.test.tsx` repetem o `provider` e o `contract` (linhas 13-46 nos três).
- Problema: alterações de contrato têm de ser feitas em vários sítios, e é assim que os fixtures divergem (ver WEB-10-03 e WEB-10-12).
- Recomendação: um módulo `fixtures` partilhado (sintético, sem dados reais) com construtores de linha de pré-visualização e de conta. Não é preciso mais que isso.

#### WEB-10-14 (baixo, confirmado): teste sem asserção do que o nome promete

- Ficheiro: `apps/web/src/modules/finance/pages/contract-form-characterization.test.tsx`, linhas 183-190 («keeps the history of the contract under the form, with the change of price on the way»).
- Problema: o teste só verifica que o botão «Cancelar» existe e que o campo «Novo preço válido a partir de» não está visível. Não verifica que o histórico ou o registo de alterações aparece. Um ecrã sem histórico passaria.
- Recomendação: mockar um item em `GET /finance/contracts/c1/history` e verificar o seu texto, ou renomear o teste para o que realmente verifica.

#### WEB-10-15 (baixo, confirmado): comentário desatualizado no teste do FormShell

- Ficheiro: `apps/web/src/modules/finance/pages/formshell-focus.test.tsx`, linha 26 (`// UI-013: FormShell has no test for the return of the focus when it closes (the opening was tested).`).
- Problema: o próprio ficheiro tem agora o teste de regresso do foco (linhas 27-40). O comentário diz o contrário.
- Recomendação: remover o comentário ou atualizá-lo.

#### WEB-10-16 (baixo, confirmado): teste de desconto/cobrança sem caminho de erro e nome de ficheiro enganador

- Ficheiro: `apps/web/src/modules/finance/pages/decisions.test.tsx`, todo o ficheiro (25 linhas). O nome sugere decisões, mas o conteúdo é o `DiscardCharge` («discarding a charge (D17)»). Há um único caso (sucesso); não há teste para o caso em que o descarte falha (o diálogo deve manter-se aberto e mostrar o erro).
- Recomendação: renomear para `discard-charge.test.tsx` e acrescentar um caso de erro com `status: 409` ou `500`, a verificar que o diálogo continua aberto e que `onDone` não é chamado.

##### Cobertura

Todos os 26 ficheiros do lote foram lidos por inteiro com Read.

- main-ro/apps/web/src/modules/finance/pages/cards.test.tsx: lido por inteiro
- main-ro/apps/web/src/modules/finance/pages/confirmations.test.tsx: lido por inteiro
- main-ro/apps/web/src/modules/finance/pages/consumption-panel.test.tsx: lido por inteiro
- main-ro/apps/web/src/modules/finance/pages/contract-draft.ts: lido por inteiro
- main-ro/apps/web/src/modules/finance/pages/contract-form-characterization.test.tsx: lido por inteiro
- main-ro/apps/web/src/modules/finance/pages/contracts-focus.test.tsx: lido por inteiro
- main-ro/apps/web/src/modules/finance/pages/contracts-read-only.test.tsx: lido por inteiro
- main-ro/apps/web/src/modules/finance/pages/decisions.test.tsx: lido por inteiro
- main-ro/apps/web/src/modules/finance/pages/decode-statement.test.ts: lido por inteiro
- main-ro/apps/web/src/modules/finance/pages/decode-statement.ts: lido por inteiro
- main-ro/apps/web/src/modules/finance/pages/discard-read-only.test.tsx: lido por inteiro
- main-ro/apps/web/src/modules/finance/pages/formshell-focus.test.tsx: lido por inteiro
- main-ro/apps/web/src/modules/finance/pages/import-account-required.test.tsx: lido por inteiro
- main-ro/apps/web/src/modules/finance/pages/import-batch-lines-focus.test.tsx: lido por inteiro
- main-ro/apps/web/src/modules/finance/pages/import-card-inline-category.test.tsx: lido por inteiro
- main-ro/apps/web/src/modules/finance/pages/import-category-focus.test.tsx: lido por inteiro
- main-ro/apps/web/src/modules/finance/pages/import-category-kept.test.tsx: lido por inteiro
- main-ro/apps/web/src/modules/finance/pages/import-characterization.test.tsx: lido por inteiro
- main-ro/apps/web/src/modules/finance/pages/import-confirmation.test.ts: lido por inteiro
- main-ro/apps/web/src/modules/finance/pages/import-confirmation.ts: lido por inteiro
- main-ro/apps/web/src/modules/finance/pages/import-declaration.test.tsx: lido por inteiro
- main-ro/apps/web/src/modules/finance/pages/import-detection.test.ts: lido por inteiro
- main-ro/apps/web/src/modules/finance/pages/import-detection.ts: lido por inteiro
- main-ro/apps/web/src/modules/finance/pages/import-encoding.test.tsx: lido por inteiro
- main-ro/apps/web/src/modules/finance/pages/import-file-steps.test.tsx: lido por inteiro
- main-ro/apps/web/src/modules/finance/pages/import-focus.test.tsx: lido por inteiro

Não lidos: nenhum. Os componentes referidos nos achados (ImportPage.tsx, CardTools, CardPaymentForm, ImportFileSteps.tsx, BenefitImport.tsx, ContractsPage.tsx, UtilitiesPage.tsx, lib/format, lib/amount) estão fora do lote e não foram revistos; os achados que deles dependem estão marcados como «plausível».

#### Achados do lote 11: importação de extratos e testes de páginas financeiras (apps/web)

Revisão só de leitura sobre origin/main (raiz: `/private/tmp/claude-501/s/905094575573/scratchpad/main-ro`). Nenhum ficheiro do repositório foi alterado, nenhum teste foi corrido.

Base de caminhos: `/private/tmp/claude-501/s/905094575573/scratchpad/main-ro/apps/web/src/modules/finance/pages/` (abreviado como `pages/` na tabela). Os ficheiros de código (`ImportBatchLines.tsx`, `ui/fields/DecimalInput.tsx`, `ImportPage.tsx`) são citados a partir de `main-ro/apps/web/src/`.

Contagem: 0 críticos, 0 altos, 4 médios, 6 baixos. Confirmados: 8. Plausíveis: 2.

---

##### Achados

#### WEB-11-01 (médio, confirmado): linhas recusadas mostram a mensagem do servidor em vez do código de motivo

- Ficheiro: `pages/import-outcome.tsx`, linha 64.
- Código: `(result.errors ?? []).map((e) => [e.recordId, i18next.t('outcome.refused', { ns: 'imports', message: e.message })])`.
- Porquê é problema: o texto da recusa vem do servidor e é injetado no catálogo. A mesma função trata as linhas `skippedLines` pelo código (`reasonText(e.reason)`, linha 66), e o tipo `ConfirmResponse` (linha 26) já traz `reason: Reason`. O ADR-0036 §3 (regra 7 do lote) diz que o frontend traduz pelo código e não interpreta frases.
- Cenário: o servidor devolve `{ message: "Recusada pelo servidor.", reason: { code: "IMPORT_REFUSAL_UNKNOWN" } }`. O ecrã mostra a frase do servidor, sem tradução, e ignora o código, ao contrário das outras linhas da mesma lista.
- Testes que o fixam: `pages/import-outcomes.test.tsx` linhas 57 e 107; `pages/import-redeclare.test.tsx` linha 108 (mensagem de servidor em `errors`).
- Recomendação: traduzir `e.reason` com `reasonText`, como em `skippedLines`, e deixar de usar `e.message` na chave `outcome.refused`. Atualizar os testes para afirmar o texto do código.

#### WEB-11-02 (médio, plausível): linha enviada sem resposta desaparece da lista de não importadas

- Ficheiro: `pages/import-outcome.tsx`, linhas 67-70 (`notImportedLines`).
- Código: `const reason = sentIds.has(line.id) ? (refused.get(line.id) ?? already.get(line.id)) : leftOut(line);` seguido de `return reason === undefined ? [] : ...`.
- Porquê é problema: o comentário da função diz «Every record that was not booked» e o cabeçalho do módulo diz «no line disappears silently». Uma linha enviada que não aparece nem em `errors` nem em `skippedLines` é omitida sem motivo.
- Cenário: o utilizador envia 3 linhas; a resposta de confirmação traz `imported: 2`, `errors: []`, `skippedLines: []`. A terceira linha não aparece em «Linhas não importadas» e não há motivo visível, o que contradiz o contrato do próprio módulo. Não confirmei se o contador de «Não importadas» é derivado desta lista (o componente que o renderiza não está no lote).
- Testes: não há teste para este caso em `import-outcomes.test.tsx` nem em `import-network-errors.test.tsx`.
- Recomendação: para linha enviada sem resposta, usar um motivo explícito (por exemplo «sem resposta do servidor»), ou contar as linhas enviadas sem motivo e mostrá-las; acrescentar teste.

#### WEB-11-03 (médio, confirmado): o botão de importar continua ativo depois de um resultado incerto, e o teste que o cobre não verifica o que diz

- Ficheiro: `pages/import-network-errors.test.tsx`, linhas 109-122 («when the server recorded the import and the answer was lost, repeating does not import again»).
- Porquê é problema: depois de uma ligação cortada (`cutConnection('/confirm', true)`), o teste clica de novo em «Importar» e o segundo `POST .../confirm` é enviado (linha 119). A proteção contra importação dupla fica só no servidor. Além disso, a linha 117 remove o stub e a linha 118 substitui as rotas por um mock que responde 400; o teste não verifica que o segundo pedido foi bloqueado pelo servidor real. O que verifica é que o ecrã mostra a mensagem do mock.
- Cenário: a ligação cai depois de o servidor gravar. O utilizador vê «pode já ter sido gravada» e, sem verificar, volta a clicar em «Importar». O segundo envio sai do cliente; se o servidor não for idempotente nesse caso, o resultado é dupla gravação.
- Recomendação: bloquear o reenvio enquanto o estado do lote for incerto (ou obrigar a recarregar o estado do lote antes de voltar a importar); renomear o teste para o que verifica; acrescentar teste de que o botão fica desativado após resultado incerto.

#### WEB-11-04 (médio, plausível): testes fixam a apresentação de textos vindos do servidor (title, detail, message)

- Ficheiros e linhas:
  - `pages/misleading-states.test.tsx` 63-66: alerta com o `title` do servidor («Erro fictício») é o critério de sucesso.
  - `pages/load-errors.test.tsx` 25 e 30-39: um 500 com `detail: 'Falha fictícia do servidor.'` tem de aparecer no alerta.
  - `pages/import-restart.test.tsx` 28 e 88: «Ficheiro recusado.» vem de `detail`.
  - `pages/import-network-errors.test.tsx` 118-120: «Esta importação já foi confirmada.» vem de `detail`.
  - `pages/import-inline-category.test.tsx` 47 e 142: «Nome inválido.» vem de `title`.
- Porquê é problema: o ADR-0036 §3 (regra 8 do lote) proíbe mostrar mensagens por omissão e detalhes internos; um `detail` de 500 pode conter detalhe interno. Os testes tornam esse comportamento um requisito, por isso uma correção do ecrã partiria testes.
- Limitação: o componente que mostra o alerta não está no lote; não verifiquei o código de renderização, só o que os testes exigem. Por isso o achado é plausível.
- Recomendação: o ecrã mostra só texto do catálogo por código de erro; `detail` e `title` só como parâmetros de catálogo, nunca como texto livre em erros 5xx. Os testes devem afirmar o código e não o texto do servidor.

#### WEB-11-05 (baixo, confirmado): asserção morta em `load-errors.test.tsx`

- Ficheiro: `pages/load-errors.test.tsx`, linha 283.
- Código: `if (route.endsWith('/finance/bills')) expect(...)`.
- Porquê é problema: o `route` testado é `'GET /finance/contracts/c1/bills'`, que não termina em `/finance/bills`. A condição nunca é verdadeira, e a asserção «Sem faturas neste contrato» nunca corre. O teste só confirma o alerta de erro.
- Recomendação: remover a condição morta ou corrigi-la para o caminho real; se a intenção era garantir que a opção vazia não aparece após erro, escrever a asserção sem `if`.

#### WEB-11-06 (baixo, confirmado): `cutConnection` isola pedidos só pelo sufixo do caminho

- Ficheiro: `pages/import-network-errors.test.tsx`, linhas 38-45 e 69-73.
- Porquê é problema: `cutConnection('/finance/imports')` faz falhar qualquer pedido cujo URL termine em `/finance/imports`, incluindo o `GET` da lista de histórico que o ecrã faz ao montar (a mesma rota que o `POST` de análise, e sem verificação de método). O teste «a failed analysis shows the communication error» não consegue distinguir qual dos pedidos falhou, e `findByRole('alert')` pode apanhar o alerta do histórico.
- Recomendação: comparar também o método HTTP (`init?.method === 'POST'`), como o helper `holdAnalysis` de `pages/import-restart.test.tsx` já faz.

#### WEB-11-07 (baixo, confirmado no código; a parte de idioma é plausível): textos de catálogo fora de React e concatenados

- Ficheiro: `pages/import-outcome.tsx`.
- Linhas 48-49: `return \`${t('exact')}${why}\`` e `\`${t('probable')}${why}\`` concatenam uma frase do catálogo com outra frase (`why` é `reasonText(...)` com espaço inicial). O ADR-0036 §1 (regra 9) proíbe concatenar frases.
- Linha 53: `export const NO_SUGGESTION = i18next.t(...)` é calculada ao carregar o módulo, fora de React. Se o idioma mudar ou o i18n não estiver inicializado nessa altura, o texto fica fixo. Não verifiquei a ordem de inicialização (plausível).
- Recomendação: passar a chave única com parâmetros (por exemplo `outcome.withReason` com `{ state, reason }`), ou usar `useTranslation` no componente; calcular `NO_SUGGESTION` no momento de uso.

#### WEB-11-08 (baixo, confirmado): montante com fallback cru de 6 casas decimais, fora da formatação do resto do módulo

- Ficheiros: `main-ro/apps/web/src/modules/finance/pages/ImportBatchLines.tsx`, linhas 41-42 (`amountText`): se a moeda não for um código de 3 letras, mostra `${amount} ${currency}`, ou seja, a string de armazenamento. O teste `pages/import-history.test.tsx` linhas 76-92 fixa `'-11.000000 €'`.
- Comparação: o mesmo módulo usa `formatMoney` para moedas válidas, e `pages/ImportPage.tsx` linha 707 usa `formatMoney`; `pages/import-link-manual.test.tsx` linha 79 espera «700,00».
- Porquê é problema: a regra de formatação de dinheiro (lote, regra 10 e STD §3.2) pede consistência; no mesmo ecrã coexistem «700,00» e «-11.000000 €».
- Cenário: um lote antigo com célula de moeda «€» mostra o valor com seis casas decimais, sem nenhuma indicação de que é um valor bruto.
- Recomendação: formatar o número (com `lib/amount`) mesmo quando a moeda não for reconhecida, mantendo o símbolo cru, e atualizar o teste.

#### WEB-11-09 (baixo, confirmado): asserções fracas em `import-ofx-pdf.test.tsx`

- Ficheiro: `pages/import-ofx-pdf.test.tsx`, linhas 51 e 62.
- Código: `expect(await screen.findByText(/OFX/))` e `expect(await screen.findByText(/PDF/))`.
- Porquê é problema: a expressão encontra qualquer texto que contenha «OFX» ou «PDF» (por exemplo a legenda do campo ou a lista de formatos aceites), por isso não prova que o ficheiro foi reconhecido. A asserção útil já existe na ausência de alerta (linhas 52 e 63), mas o reconhecimento não é verificado.
- Recomendação: afirmar o texto exato de reconhecimento do formato, ou o elemento de estado que o ecrã mostra depois de aceitar o ficheiro.

#### WEB-11-10 (baixo, confirmado): código de teste duplicado

- `pages/import-redeclare.test.tsx`: a função `chooseRefund` aparece duas vezes, nas linhas 82-86 (dentro de `describe`) e 164-168 (dentro de um `it`), com o mesmo corpo.
- `ACCOUNT` (conta sintética com os mesmos campos) está definido em pelo menos oito ficheiros de `pages/` (por exemplo `import-history`, `import-inline-category`, `import-link-manual`, `import-mapping`, `import-network-errors`, `import-ofx-pdf`, `import-outcomes`, `import-restart`), e `CATEGORY`/`record` são repetidos em vários.
- Recomendação: mover `ACCOUNT`, `CATEGORY`, o construtor de `record` e `chooseRefund` para um módulo de fixtures da pasta de testes, sem alterar comportamento.

---

##### Verificado e não achado (para não repetir na revisão)

- `pages/import-outcome.tsx` não envia nem guarda dados pessoais; o `text` das linhas não é registado.
- Os testes de isolamento entre households não se aplicam diretamente a este lote (são ecrãs que recebem dados já filtrados pelo servidor); não encontrei pedido com `household_id` no frontend.
- Não encontrei `localStorage`, `sessionStorage` nem `console.log` nos ficheiros lidos.
- Não encontrei `number` ou `float` para montantes nos ficheiros lidos; os montantes são strings.
- Os testes de páginas em `pages/` (`pagination-*`, `paging-contracts-invites`, `preferred-currency`, `inbox-read-only`, `investments-*`, `import-read-only`, `import-pairing-limit`, `rates-entry`) cobrem fluxos reais e têm asserções específicas; não os marquei como fracos.
- Pontos de dias anteriores: a coluna «Realizado» (FIN-29), o valor original (FIN-93), a pré-visualização relida (IMP-R01), as prováveis duplicadas (IMP-R04) e a pilha QR não estão nos ficheiros deste lote; não os dou como verdadeiros nem como falsos.

---

##### Cobertura

Todos os 22 ficheiros foram lidos com a ferramenta Read sem offset/limit, da primeira à última linha.

| Ficheiro (pages/ salvo indicação) | Estado |
|---|---|
| `import-history.test.tsx` | lido por inteiro |
| `import-inline-category.test.tsx` | lido por inteiro |
| `import-link-manual.test.tsx` | lido por inteiro |
| `import-mapping.test.tsx` | lido por inteiro |
| `import-network-errors.test.tsx` | lido por inteiro |
| `import-ofx-pdf.test.tsx` | lido por inteiro |
| `import-outcome.tsx` | lido por inteiro |
| `import-outcomes.test.tsx` | lido por inteiro |
| `import-pairing-limit.test.tsx` | lido por inteiro |
| `import-read-only.test.tsx` | lido por inteiro |
| `import-redeclare.test.tsx` | lido por inteiro |
| `import-restart.test.tsx` | lido por inteiro |
| `inbox-read-only.test.tsx` | lido por inteiro |
| `investments-focus.test.tsx` | lido por inteiro |
| `investments-read-only.test.tsx` | lido por inteiro |
| `load-errors.test.tsx` | lido por inteiro |
| `misleading-states.test.tsx` | lido por inteiro |
| `pagination-charges-inbox.test.tsx` | lido por inteiro |
| `pagination-regression.test.tsx` | lido por inteiro |
| `paging-contracts-invites.test.tsx` | lido por inteiro |
| `preferred-currency.test.tsx` | lido por inteiro |
| `rates-entry.test.tsx` | lido por inteiro |

Leituras complementares por grep (não contam como lidas): `ImportPage.tsx` (linhas 272, 706-707), `ImportBatchLines.tsx` (linhas 6, 38-42, 86), `ui/fields/DecimalInput.tsx` (linhas 1-40).

Não lidos: nenhum entre os 22 ficheiros do lote. Não li os componentes `ImportPage.tsx`, `BenefitImport.tsx`, `ImportHistory.tsx`, `TransactionsPage.tsx`, `CardPaymentForm.tsx` e similares, porque não estão no lote; os achados que dependem deles estão marcados como plausíveis.

#### Achados do lote 12 (apps/web e packages/i18n), revisão só de leitura

Base: origin/main em `/private/tmp/claude-501/s/905094575573/scratchpad/main-ro`. Nenhum teste foi corrido, nada foi alterado. As verificações foram leituras, `grep`, `ls` e a leitura das chaves dos ficheiros JSON de `packages/i18n/locales/pt-PT`.

Contagem: 0 críticos, 0 altos, 2 médios, 15 baixos. Nenhum achado foi confirmado por execução; «confirmado» significa que a prova está no código lido.

Notas sobre pontos de dias anteriores (não são achados deste lote):
- FIN-93 (envio do valor original): não confirmado neste lote. `transactions-forms.test.tsx:149-171` fixa o envio de `originalAmount` e `originalCurrency`. ADR-0047 §2 (linhas 34-35) descreve esses campos como opcionais e informativos, pelo que a objeção depende do estado de C5 e não foi demonstrada aqui.
- FIN-29 («Realizado» no calendário), IMP-R01, IMP-R04 e a pilha QR: não aparecem nos ficheiros do lote.
- As chaves de catálogo usadas em `AccessSection.tsx`, `AvatarSection.tsx`, `separate-movement.tsx` e `navigation.ts` existem em `family.json`, `profile.json`, `imports.json` e `shell.json`. Não há chave em falta.

##### Achados

#### WEB-12-01 — médio — confirmado
**Ficheiro:** `apps/web/src/modules/finance/pages/separate-movement.tsx`, linhas 57-65 (`aria-label` na linha 61).
**Descrição:** a caixa de verificação tem `aria-label` «Linha N: <etiqueta curta>», que substitui o texto visível. O texto visível (`imports.json`, `separate.imported.text`) é «Declaro que esta linha repete uma já importada e é outro movimento.». O nome acessível («Linha N: declaro que repete uma linha já importada e é outro movimento») não contém esse texto. Isto viola WCAG 2.5.3 (Label in Name), exigido por ADR-0043. O componente não tem teste neste lote.
**Cenário:** um utilizador de controlo por voz diz o texto que vê no ecrã e o controlo não é encontrado.
**Recomendação:** fazer o nome acessível conter o texto visível (por exemplo, `aria-labelledby` apontando para o texto visível, com o número da linha à frente) e acrescentar um teste ao nome acessível.

#### WEB-12-02 — médio — plausível
**Ficheiro:** `apps/web/src/platform/pages/AvatarSection.tsx`, linhas 82-96; `apps/web/src/styles.css`, linhas 677-684 (`.visually-hidden`).
**Descrição:** o controlo de escolha de ficheiro é um `<input type="file" className="visually-hidden">` (1 px, `clip-path`). O que o utilizador vê é um `<label className="btn">`, que não recebe foco. Ao navegar com o teclado, o foco vai para um elemento invisível. Não há regra de foco para o `label`. Não verifiquei se a regra global `:focus-visible` (`styles.css:447`) chega a este caso. Confirmação em browser não feita.
**Cenário:** um utilizador de teclado chega a «Escolher imagem» e nada visível tem foco.
**Recomendação:** dar foco ao botão visível, que dispara `input.click()`, ou ter um estado de foco visível no `label` (por exemplo `:focus-within`). Verificar em browser (P8).

#### WEB-12-03 — baixo — confirmado
**Ficheiro:** `apps/web/src/modules/finance/pages/separate-movement.tsx`, linha 65.
**Descrição:** `{t(`separate.${kind}.text`)} {t('separate.recordedNote')}` concatena duas frases do catálogo com um espaço. A regra 9 proíbe concatenar frases. A chave é dinâmica (`separate.${kind}`), sem verificação de tipo.
**Recomendação:** uma chave só, com a frase completa no catálogo (por exemplo `separate.<kind>.textWithNote`).

#### WEB-12-04 — baixo — plausível
**Ficheiro:** `apps/web/src/platform/pages/AccessSection.tsx`, linhas 58-64.
**Descrição:** a hora de expiração do convite é formatada com `toLocaleTimeString('pt-PT', …)`. O locale é fixo e o fuso é o do navegador, e não o do agregado (regra 12). O componente não usa `lib/format`.
**Cenário:** um utilizador num fuso diferente do servidor lê uma hora de expiração que não coincide com a do servidor.
**Recomendação:** usar um helper de `lib/format` com o locale e o fuso do agregado.

#### WEB-12-05 — baixo — confirmado
**Ficheiro:** `apps/web/src/platform/pages/AccessSection.tsx`, linhas 7-15 e 27, 36, 45; `apps/web/src/lib/api.ts`, linha 662.
**Descrição:** `Member` está exportado duas vezes com o mesmo nome. `AccessSection` define o seu próprio contrato à mão e tipa `api.get<Member[]>` sem cliente gerado (ADR-0008; P1 reconhece o cliente provisório). Não comparei as formas dos dois tipos.
**Cenário:** o servidor muda `readOnly` ou `revokedAt` e o componente continua a compilar com o tipo antigo.
**Recomendação:** importar um único tipo, e derivá-lo do OpenAPI quando o cliente gerado existir.

#### WEB-12-06 — baixo — plausível
**Ficheiro:** `apps/web/src/platform/pages/AvatarSection.tsx`, linhas 98-100 e 103-107.
**Descrição:** o erro e o botão são feitos com classes cruas (`alert alert--error`, `btn btn--secondary`) em vez dos componentes de `ui` (`Alert`, `ErrorAlert`, `Button`), que `AccessSection.tsx:5` usa. O erro é anunciado com `role="status"` (anúncio em cortesia), e não com `role="alert"`. A regra 18 manda anunciar através dos componentes. Os testes fixam o `role="status"` (`AvatarSection.test.tsx:37` e `:45`). O papel dos componentes de `ui` não foi verificado.
**Cenário:** um leitor de ecrã não interrompe o utilizador quando o envio falha.
**Recomendação:** usar os componentes de `ui` e rever o papel do erro. Atualizar os dois testes.

#### WEB-12-07 — baixo — plausível
**Ficheiro:** `apps/web/src/platform/pages/AvatarSection.tsx`, linhas 39 e 49.
**Descrição:** `onError` descarta o erro da API. Recusas do servidor (tamanho, tipo), falhas de rede e erros 500 mostram a mesma mensagem genérica. A regra 7 manda traduzir o código estável da API. Não confirmei quais os códigos que o servidor devolve.
**Cenário:** o servidor recusa o ficheiro por um limite que o cliente não conhece, e o utilizador lê apenas «erro ao enviar».
**Recomendação:** mapear o código do problema quando existir, mantendo a mensagem genérica como alternativa.

#### WEB-12-08 — baixo — plausível
**Ficheiro:** `apps/web/src/platform/pages/AvatarSection.tsx`, linhas 66, 91-92 e 98.
**Descrição:** durante o envio só se desativam o `input` e o botão. Não há texto de estado ocupado nem anúncio (regra 14).
**Cenário:** o envio de uma imagem de 256 KB demora numa rede fraca, e o utilizador não percebe se algo está a acontecer.
**Recomendação:** mostrar um estado de ocupado pelo componente de estado comum.

#### WEB-12-09 — baixo — confirmado
**Ficheiro:** `apps/web/src/platform/pages/AvatarSection.tsx`, linha 76 (e `AvatarSection.test.tsx:30`).
**Descrição:** `src={`/api/v1${AVATAR_PATH}?r=${revision}`}` repete à mão o prefixo da API, apesar do comentário da linha 9 («Relative to the API base»). Se a base do cliente mudar, a imagem deixa de carregar sem erro de compilação.
**Recomendação:** usar a base partilhada do cliente de API.

#### WEB-12-10 — baixo — plausível
**Ficheiro:** `apps/web/src/platform/modules/navigation.ts`, linhas 15 e 59-65.
**Descrição:** as regras de visibilidade (`access: 'write'`, `instanceAdminOnly`) são uma cópia manual de `startPagesFor` no servidor (comentário da linha 15). Não há teste que relacione as duas. Esconder é conveniência (regra 5), mas o menu pode mostrar ou esconder um módulo diferente do que o servidor permite.
**Recomendação:** derivar a lista do contrato da API, ou pelo menos ter um teste de paridade com um fixture partilhado.

#### WEB-12-11 — baixo — plausível
**Ficheiro:** `apps/web/src/platform/modules/navigation.ts`, linhas 7-8 e 21-51; `apps/web/src/platform/modules/nav-groups.test.ts`, linha 4.
**Descrição:** `labelKey` é `string`, por isso as chaves de catálogo não são verificadas em tempo de compilação. `nav-groups.test.ts` substitui `t` por `[key]`, pelo que nenhum teste confirma que as chaves existem. Por leitura, confirmei que as chaves `nav.groups.*` e `nav.links.*` usadas existem em `shell.json`. Essa verificação não está automatizada.
**Cenário:** uma chave mal escrita num módulo novo mostra «nav.links.xxx» no menu.
**Recomendação:** tipar `labelKey` contra as chaves do catálogo, ou ter um teste que percorra `MODULES`.

#### WEB-12-12 — baixo — confirmado
**Ficheiro:** `apps/web/src/platform/modules/navigation.test.ts`, linhas 17-20 e 42-46.
**Descrição:** o teste «keeps the navigation order: each group in the order its modules were registered» compara `NAV_GROUP_ORDER` filtrado com uma lista escrita à mão (linhas 18-19). Não testa a ordem de `MODULES`. O teste «never grants a module…» (42-46) verifica que um subconjunto de `MODULES` está em `MODULES`, o que é verdade por construção. Nenhum dos dois protege contra regressões.
**Recomendação:** remover o teste 17-20 (ou testá-lo contra `MODULES`) e substituir 42-46 por um teste de visibilidade com casos concretos.

#### WEB-12-13 — baixo — confirmado
**Ficheiro:** `apps/web/src/modules/finance/pages/reportDates.test.tsx`, linha 45.
**Descrição:** `getByText(/05\/03\/2026|5 de mar|05 de mar/i)` aceita três formatos. Não prova o formato pt-PT pedido, ao contrário da asserção `1 BRL = 0,165 EUR` da linha 42.
**Recomendação:** fixar um formato (`05/03/2026`).

#### WEB-12-14 — baixo — confirmado
**Ficheiro:** `apps/web/src/modules/finance/pages/remaining-error-states.test.tsx`, linhas 108-116.
**Descrição:** o teste «the calendar itself still says when its month fails» faz falhar todos os pedidos e espera apenas que algum alerta contenha «Falha fictícia do servidor.». Passa com um alerta de qualquer parte da página, não do mês.
**Recomendação:** identificar a região do mês e afirmar que é essa região que mostra o erro.

#### WEB-12-15 — baixo — plausível
**Ficheiro:** `apps/web/src/modules/finance/pages/transactions-forms.test.tsx`, linha 293.
**Descrição:** `'2.000'` é lido como 2000 e o teste não verifica qualquer indicação de leitura. A regra 10 pede «Lido como …» quando os separadores são lidos. A verificação do componente de formulário fica fora deste lote.
**Recomendação:** confirmar no componente se existe o aviso «Lido como» e, se existir, asserir o aviso neste teste.

#### WEB-12-16 — baixo — confirmado
**Ficheiros:** `apps/web/src/modules/game-deals/README.md`, `mail/README.md`, `price-tracking/README.md` e `video-downloads/README.md`, linha 5.
**Descrição:** os quatro READMEs dão como existentes `apps/web/src/shell/registry.ts` (registo da aplicação) e `apps/web/e2e/<chave>/` (testes E2E). Nenhum existe: `apps/web/src/shell` não existe, e `apps/web/e2e` tem só `coverage-report.mjs`, `playwright.config.ts`, `screens` e `tsconfig.json`. Cada pasta de módulo tem apenas o README. O AGENTS.md pede que a documentação descreva o que é verdade.
**Recomendação:** corrigir o texto para o estado real, ou marcá-lo como planeado.

#### WEB-12-17 — baixo — plausível
**Ficheiro:** `apps/web/src/platform/pages/AccessSection.tsx`, linhas 161-165.
**Descrição:** a confirmação de revogação fecha o diálogo (`setRevoking(null)`) antes de o pedido sair. Se o servidor recusar, o motivo escrito desaparece e o erro aparece no topo da secção (linha 56), longe do diálogo.
**Cenário:** o utilizador escreve um motivo longo, o pedido falha, e tem de o escrever outra vez.
**Recomendação:** fechar o diálogo só em `onSuccess`, ou manter o diálogo aberto com o erro.

##### Cobertura

Todos os 38 ficheiros foram lidos por inteiro com a ferramenta Read (ficheiros curtos, sem paginação).

- `apps/web/src/modules/finance/pages/rates-paging.test.tsx`: lido por inteiro
- `apps/web/src/modules/finance/pages/rates-read-only.test.tsx`: lido por inteiro
- `apps/web/src/modules/finance/pages/recurring-end-date.test.tsx`: lido por inteiro
- `apps/web/src/modules/finance/pages/recurring-focus.test.tsx`: lido por inteiro
- `apps/web/src/modules/finance/pages/recurring-read-only.test.tsx`: lido por inteiro
- `apps/web/src/modules/finance/pages/remaining-error-states.test.tsx`: lido por inteiro
- `apps/web/src/modules/finance/pages/reportDates.test.tsx`: lido por inteiro
- `apps/web/src/modules/finance/pages/rules-read-only.test.tsx`: lido por inteiro
- `apps/web/src/modules/finance/pages/separate-movement.tsx`: lido por inteiro
- `apps/web/src/modules/finance/pages/transactions-budget-invalidation.test.tsx`: lido por inteiro
- `apps/web/src/modules/finance/pages/transactions-cancel.test.tsx`: lido por inteiro
- `apps/web/src/modules/finance/pages/transactions-correct.test.tsx`: lido por inteiro
- `apps/web/src/modules/finance/pages/transactions-direction.test.tsx`: lido por inteiro
- `apps/web/src/modules/finance/pages/transactions-forms.test.tsx`: lido por inteiro
- `apps/web/src/modules/finance/pages/transactions-installment-label.test.tsx`: lido por inteiro
- `apps/web/src/modules/finance/pages/transactions-list.test.tsx`: lido por inteiro
- `apps/web/src/modules/finance/pages/transactions-narrow.test.tsx`: lido por inteiro
- `apps/web/src/modules/finance/pages/transactions-read-only.test.tsx`: lido por inteiro
- `apps/web/src/modules/finance/pages/transfer-pairing-confirmation.test.tsx`: lido por inteiro
- `apps/web/src/modules/finance/pages/transfer-pairing-focus.test.tsx`: lido por inteiro
- `apps/web/src/modules/finance/pages/transfer-read-only.test.tsx`: lido por inteiro
- `apps/web/src/modules/finance/pages/utilities-average-price-label.test.tsx`: lido por inteiro
- `apps/web/src/modules/finance/pages/utilities-bill-payments.test.tsx`: lido por inteiro
- `apps/web/src/modules/finance/pages/utilities-focus.test.tsx`: lido por inteiro
- `apps/web/src/modules/finance/pages/utilities-history-paging.test.tsx`: lido por inteiro
- `apps/web/src/modules/finance/pages/utilities-read-only.test.tsx`: lido por inteiro
- `apps/web/src/modules/finance/pages/utilities-variance.test.tsx`: lido por inteiro
- `apps/web/src/modules/game-deals/README.md`: lido por inteiro
- `apps/web/src/modules/mail/README.md`: lido por inteiro
- `apps/web/src/modules/price-tracking/README.md`: lido por inteiro
- `apps/web/src/modules/video-downloads/README.md`: lido por inteiro
- `apps/web/src/platform/modules/nav-groups.test.ts`: lido por inteiro
- `apps/web/src/platform/modules/nav-groups.ts`: lido por inteiro
- `apps/web/src/platform/modules/navigation.test.ts`: lido por inteiro
- `apps/web/src/platform/modules/navigation.ts`: lido por inteiro
- `apps/web/src/platform/pages/AccessSection.tsx`: lido por inteiro
- `apps/web/src/platform/pages/AvatarSection.test.tsx`: lido por inteiro
- `apps/web/src/platform/pages/AvatarSection.tsx`: lido por inteiro

Não lidos: nenhum (38/38).

Fora do lote, usado só como contexto por `grep`, `ls` ou leitura de chaves: `packages/i18n/locales/pt-PT/{family,profile,imports,shell}.json`, `apps/web/src/lib/api.ts` (linha 662), `apps/web/src/styles.css` (linhas 447, 677-684), `docs/decisions/ADR-0047-compra-cartao-moeda-estrangeira.md` (linhas 34-35), `apps/web/src/modules/finance/pages/CardLineChoice.tsx` e `BenefitImport.tsx` (usos de `separate-movement`).

#### Achados do lote 13 (apps/web, páginas de plataforma: backup, família, login, perfil, consentimento OAuth, recuperação de palavra-passe)

Leitura só de origin/main (raiz `main-ro`). Nada foi alterado, nenhum teste foi corrido. Todos os achados têm ficheiro e linha da raiz `main-ro`. Os caminhos abreviam `apps/web/src/platform/pages/`, salvo indicação.

Contagem: alto 1, médio 8, baixo 9 (18 no total). Confirmados 13, plausíveis 5.

##### Achados

#### WEB-13-01 — alto — confirmado
**Ficheiro:** `LoginPage.tsx` linhas 91 e 99 (também a linha 67 que fixa `error`).
**Descrição:** o erro de autenticação e o erro de pré-visualização do convite mostram `problem.detail ?? problem.title` diretamente do servidor. Ignoram o `messageCode` do catálogo, que a API já envia (`lib/api.ts`, linha 21), e o helper partilhado `problemMessage` de `ui/feedback/messages.tsx`.
**Problema:** viola ADR-0036 §3 e as regras 7 e 8 do projeto: o frontend deve traduzir pelo catálogo e nunca mostrar mensagens por omissão do servidor. Se o servidor responder com uma frase em inglês ou com detalhe interno, o utilizador vê esse texto.
**Cenário:** utilizador tenta entrar com uma palavra-passe errada, e o servidor devolve `detail` sem `messageCode`. A caixa de alerta mostra a frase tal como veio. Com `messageCode` presente, a tradução do catálogo é ignorada.
**Testes que fixam o comportamento:** `LoginPage.test.tsx` linha 37; `LoginPage-invite.test.tsx` linhas 68 e 189.
**Recomendação:** usar `problemMessage(mutation.error)` (ou `ErrorAlert`) e remover a leitura direta de `detail`/`title`. Ajustar os três testes para validar o código de catálogo, não a frase do servidor.

#### WEB-13-02 — médio — confirmado
**Ficheiro:** `backup-display.ts` linhas 56–57 (helper `problem`); uso em `BackupPage.tsx` linhas 178, 245, 280–281; `BackupRestoreForm.tsx` linha 132; `BackupScheduleForm.tsx` linha 122.
**Descrição:** o helper local `problem` reimplementa `problemMessage` sem `messageCode`, sem `messageParams` e sem as mensagens por campo.
**Problema:** é código duplicado que reimplementa o partilhado (critério de revisão) e repete o defeito de WEB-13-01 em todo o ecrã de backup. Os erros de restauro, agendamento e backup manual ignoram o catálogo.
**Cenário:** o administrador tenta restaurar e a API recusa com `messageCode` de catálogo; a mensagem que aparece é o `detail` em bruto.
**Recomendação:** remover `problem` e usar `problemMessage`/`ErrorAlert` em todos os pontos.

#### WEB-13-03 — médio — confirmado
**Ficheiro:** `BackupPage.tsx` linhas 194 (`dest`), 234 (`disabled={busy || !dest?.ok}`), 240–245 (ao lado) e `BackupScheduleForm.tsx` linhas 104–115.
**Descrição:** o botão «Fazer backup agora» depende de `dest`, que é calculado a partir de `destId` (estado local do formulário, ainda não guardado), e não do destino configurado (`st.config.destinationId`).
**Problema:** a ação executada no servidor usa o destino guardado. A ativação do botão usa o destino escolhido no formulário, que pode não ter sido guardado.
**Cenário:** o destino configurado está operacional. O utilizador troca o destino no `<select>` para um indisponível, sem guardar. O botão «Fazer backup agora» fica desativado, embora o backup fosse correr no destino bom. Ao contrário, um destino indisponível guardado fica ativado se o formulário mostrar outro destino operacional.
**Recomendação:** derivar a ativação do botão de `st.config.destinationId` (o guardado) e usar `destId` só para a edição.

#### WEB-13-04 — médio — confirmado
**Ficheiro:** `OAuthConsentPage.tsx` linhas 22–26 (pedido com `scope`), 50 (texto fixo `t('consent.scopeRead')`).
**Descrição:** o pedido devolve `scope`, mas o ecrã nunca o mostra. A linha «Âmbito» apresenta sempre o texto fixo de leitura.
**Problema:** o consentimento do proprietário deve descrever o que está a ser autorizado (ADR-0051). Se o servidor devolver outro âmbito, o ecrã descreve mal o que está a ser concedido.
**Cenário:** o servidor devolve um âmbito de escrita. O ecrã continua a dizer «Não cria, altera nem apaga nada», e o proprietário aprova sem saber.
**Testes:** `OAuthConsentPage.test.tsx` linha 48 tem o nome «a denial … never shows a scope it does not grant», mas o corpo não verifica nenhum âmbito. A linha 40 só confirma o texto fixo.
**Recomendação:** mapear `scope` a uma chave de catálogo (com fallback que recuse o pedido, não que mostre «leitura») e mostrar o âmbito recebido. Escrever o teste que o nome do caso promete.

#### WEB-13-05 — médio — confirmado
**Ficheiro:** `FamilyPage.tsx` linha 268 (`i.expiresAt.slice(0, 10)`). Teste que fixa o valor: `FamilyPage-people-invites.test.tsx` linha 309.
**Descrição:** a data de validade do convite é obtida fatiando a string ISO em UTC, sem fuso do agregado e sem o formatador de datas que o resto do código usa (`formatDateTime(…, locale)`).
**Problema:** regra 12 (datas civis no fuso do agregado) e formatação de data inconsistente com o resto da aplicação.
**Cenário:** agregado em America/Sao_Paulo, convite com `expiresAt` 2026-01-02T00:30:00Z. A linha mostra «2026-01-02», mas a data civil local é 1 de janeiro, às 21:30.
**Recomendação:** usar o formatador de datas partilhado com o fuso do agregado; ajustar o teste.

#### WEB-13-06 — médio — confirmado
**Ficheiro:** `BackupRestoreForm.tsx` linha 143 (`onClick={() => setRestoring(null)}`); `BackupPage.tsx` linhas 107–109, 158–159, 161–167.
**Descrição:** cancelar o formulário de restauro só fecha a caixa. `confirm` e `password` mantêm-se no estado do `BackupPage`. A repor só acontece em `toggleRestore`, não no cancelamento.
**Problema:** `restoreDirty` continua verdadeiro depois de cancelar, por isso o `UnsavedChangesGuard` pede confirmação a um formulário que já não está visível. A palavra-passe fica também em memória sem razão visível.
**Cenário:** o utilizador abre «Restaurar…», escreve a confirmação e a palavra-passe, carrega em «Cancelar» e depois navega para outro ecrã. Aparece o aviso de alterações não guardadas, sem nada a guardar.
**Recomendação:** repor `confirm`, `password` e os reconhecimentos ao cancelar (num único ponto, junto com `setRestoring(null)`), e cobrir com teste.

#### WEB-13-07 — médio — confirmado
**Ficheiro:** `BackupPage.tsx` linhas 210–211 (frase partida por `<code>` e fragmentos), 241–242 (`t('now.phase')` concatenado com texto vazio); `BackupRestoreForm.tsx` linhas 66–70 (`warningLead` + `<strong>` + `warningRest`), 81–85 (`migrationsBefore` + `<code>` + `migrationsAfter`); `LoginPage.tsx` linhas 85–86 (`' ' + t('invite.useEmail')`).
**Descrição:** frases são montadas em JSX a partir de vários fragmentos de catálogo, com elementos intercalados.
**Problema:** regra 9 e ADR-0036 §1 proíbem concatenar frases. Em inglês ou noutra língua a ordem das palavras não se mantém. Os fragmentos também dificultam a tradução.
**Cenário:** com a interface em inglês (o projeto aceita `en-GB`), o aviso de manutenção e o aviso de restauro ficam com a ordem das palavras do português.
**Recomendação:** uma chave por frase completa, com `<Trans>` e componentes para o `<code>`/`<strong>`, como já se faz em `LoginPage.tsx` linhas 80–85.

#### WEB-13-08 — médio — plausível
**Ficheiro:** `BackupRestoreForm.tsx` linha 137 (`disabled={confirm !== expected || !password || (shownAcks.unverified && !ackUnverified) || busy}`).
**Descrição:** o botão de restauro só exige o reconhecimento de versão não verificada. As caixas de «versão legada» e de «versão mais nova» são mostradas (linhas 101–112), mas não entram na condição de ativação.
**Problema:** o comentário de `acksShownFor` em `backup-display.ts` (linhas 41–42) diz que nunca se deve omitir uma confirmação que é pedida. A condição do botão fica incompleta.
**Cenário:** backup de versão mais nova; o utilizador escreve a confirmação e a palavra-passe e carrega em «Restaurar». O botão está ativo, o servidor recusa e aparece erro, sem que a caixa em falta seja assinalada no botão.
**Recomendação:** derivar a condição de `acksShownFor` (todas as confirmações mostradas). Confirmar com o servidor se as duas caixas são obrigatórias.

#### WEB-13-09 — médio — plausível
**Ficheiro:** `BackupJobsHistory.tsx` linha 56 (`{j.error}`); `BackupPage.tsx` linha 208–210 (`{needsAttention.error}`).
**Descrição:** o texto de erro de uma operação de backup é mostrado tal como vem do agente.
**Problema:** regra 8 e INV I7: não mostrar detalhes internos. O erro do agente pode conter caminhos, nomes de contentores ou saída de comandos. Não consegui confirmar o conteúdo real porque a origem do erro está fora do lote.
**Cenário:** uma falha no agente devolve um caminho de disco ou uma linha de comando; essa linha aparece no histórico para o administrador.
**Recomendação:** mostrar um código de erro do catálogo para a operação; deixar o texto bruto apenas no registo de execução, que já existe.

#### WEB-13-10 — baixo — plausível
**Ficheiro:** `BackupPage.tsx` linhas 103–104 e 198 (`busy` não inclui `verify.isPending` nem `rehearse.isPending`); `BackupSetsTable.tsx` linhas 81–91.
**Descrição:** «Verificar» e «Ensaiar» não ficam ocupados enquanto o pedido corre, nem desativam o botão.
**Problema:** duplo envio possível, sem indicação de estado por linha.
**Cenário:** duplo clique em «Verificar» envia dois pedidos.
**Recomendação:** incluir os dois `isPending` em `busy` ou usar `busy` por linha, com `busyLabel`.

#### WEB-13-11 — baixo — plausível
**Ficheiro:** `BackupScheduleForm.tsx` linhas 62–68 (`<select value={destId}>`); `BackupPage.tsx` linhas 76–84.
**Descrição:** o `<select>` controlado recebe `destId` vazio quando `config.destinationId` ainda não existe. O navegador mostra a primeira opção, mas o estado continua vazio.
**Problema:** o que está visível não é o que será guardado.
**Cenário:** agendamento ainda sem destino; o utilizador só altera a hora e guarda. Envia `destinationId: ''`, e o formulário mostra a primeira opção.
**Recomendação:** acrescentar uma opção vazia explícita ou inicializar `destId` com o primeiro destino operacional e assinalá-lo.

#### WEB-13-12 — baixo — confirmado
**Ficheiro:** `BackupSetsTable.tsx` linhas 81–98 (botões «Verificar», «Ensaiar», «Restaurar…» em cada linha, sem contexto).
**Descrição:** cada linha tem botões com o mesmo nome acessível. O `title` de «Ensaiar» (linha 88) não substitui o nome.
**Problema:** ADR-0043 e regra 15 exigem nomes acessíveis distintos. Leitor de ecrã anuncia vários botões iguais sem dizer a que cópia pertencem.
**Testes:** `BackupPage.test.tsx` e `BackupPage-states.test.tsx` só usam um conjunto, por isso não apanham o caso.
**Recomendação:** `aria-label` com o nome da cópia, por exemplo «Verificar home-erp-…».

#### WEB-13-13 — baixo — plausível
**Ficheiro:** `ProfilePage.tsx` linha 112 (`disabled={me.readOnly}` só no nome) e linhas 115–159 (idioma, país, moeda, fuso horário e página inicial sem bloqueio).
**Descrição:** um utilizador com acesso só de leitura vê os restantes campos editáveis.
**Problema:** regra 5 (conveniência de UI). Se o servidor recusar a alteração, o ecrã mostra erro depois de o utilizador preencher o formulário. Não confirmei no lote se o servidor permite preferências a leitores.
**Cenário:** leitor escolhe a moeda, carrega em «Guardar» e recebe erro de autorização.
**Recomendação:** confirmar a regra com o servidor e bloquear todos os campos ou nenhum, com a mesma explicação.

#### WEB-13-14 — baixo — confirmado
**Ficheiro:** `FamilyPage.tsx` linha 42 (`instance` sem tratamento de erro) e linha 127 (`instance.data?.isInstanceAdmin`).
**Descrição:** se `GET /instance` falhar, o ecrã não mostra nem erro nem as secções de acesso e convites.
**Problema:** regra 14 (estado de erro obrigatório). O administrador não percebe porque não vê os convites.
**Cenário:** falha de rede ao carregar `/instance`; a secção «Convites» simplesmente não aparece.
**Recomendação:** mostrar `QueryState`/`ErrorAlert` nesse ponto ou uma nota explícita.

#### WEB-13-15 — baixo — confirmado
**Ficheiro:** `ResetPasswordPage.tsx` linhas 41–42 e `ChangePassword.tsx` linhas 36–37.
**Descrição:** o aviso «As duas palavras-passe não são iguais» só é recalculado ao submeter. Depois de corrigir o campo de repetição, o aviso continua visível.
**Problema:** estado de UI que deixa de corresponder aos dados.
**Cenário:** o utilizador erra a repetição, submete, corrige a repetição e não submete; a mensagem de erro continua no ecrã.
**Recomendação:** calcular `mismatch` a partir dos valores (derivado), não guardá-lo como estado.

#### WEB-13-16 — baixo — confirmado
**Ficheiro:** `ProfilePage.tsx` linha 156 (`START_PAGE_KEYS[path] ?? 'startPage.dashboard'`).
**Descrição:** um caminho sem chave no mapa aparece rotulado como «Dashboard».
**Problema:** rótulo incorreto em silêncio, sem aviso.
**Cenário:** o servidor passa a oferecer uma página sem entrada no mapa; aparece como «Dashboard».
**Recomendação:** tratar a ausência como erro de desenvolvimento (teste que compara as chaves com as páginas do servidor) e não usar fallback silencioso.

#### WEB-13-17 — baixo — confirmado
**Ficheiros e linhas (testes):**
- `ChangePassword.test.tsx` (27 linhas): um único teste, de erro de campo. Não cobre o sucesso (linhas 73–77 do componente), o aviso de não coincidência (linha 40) nem o corpo enviado.
- `OAuthConsentPage.test.tsx` linha 48: nome que promete verificar o âmbito, sem assertion sobre âmbito (ver WEB-13-04).
- `BackupPage.test.tsx` linhas 110–116: o teste de UI-026 só verifica o texto do cabeçalho «Data», não o valor da data.
- `FamilyPage.test.tsx` linhas 22–27 repetem a asserção de leitor já coberta em `FamilyPage-people-invites.test.tsx` linhas 120–124. O ficheiro `FamilyPage.test.tsx` não acrescenta cobertura.
- `ProfilePage.test.tsx` linhas 127–135: só confirma o bloqueio do nome para leitores; nenhum outro campo (ver WEB-13-13).
**Problema:** asserções fracas e duplicação. Os fluxos críticos de restauro (cancelar, dirty) e de convite (data) não têm teste.
**Recomendação:** acrescentar os testes de WEB-13-04, 05, 06 e 15; remover a duplicação; testes negativos de cancelamento antes de corrigir WEB-13-06.

#### WEB-13-18 — baixo — plausível
**Ficheiro:** `FamilyPage.tsx` linha 189 (`/invites?cursor=${pageParam}`).
**Descrição:** o cursor é colocado na URL sem `encodeURIComponent`.
**Problema:** se o cursor do servidor tiver caracteres reservados, a paginação falha. O formato do cursor não está no lote; não confirmei.
**Recomendação:** `encodeURIComponent` ou `URLSearchParams`, em linha com a restante camada de API.

##### Cobertura

Lido por inteiro com a ferramenta Read (25/25):

- `apps/web/src/platform/pages/BackupJobsHistory.tsx`: lido por inteiro
- `apps/web/src/platform/pages/BackupPage-states.test.tsx`: lido por inteiro
- `apps/web/src/platform/pages/BackupPage.test.tsx`: lido por inteiro
- `apps/web/src/platform/pages/BackupPage.tsx`: lido por inteiro
- `apps/web/src/platform/pages/BackupRestoreForm.tsx`: lido por inteiro
- `apps/web/src/platform/pages/BackupScheduleForm.tsx`: lido por inteiro
- `apps/web/src/platform/pages/BackupSetsTable.tsx`: lido por inteiro
- `apps/web/src/platform/pages/ChangePassword.test.tsx`: lido por inteiro
- `apps/web/src/platform/pages/ChangePassword.tsx`: lido por inteiro
- `apps/web/src/platform/pages/FamilyPage-people-invites.test.tsx`: lido por inteiro
- `apps/web/src/platform/pages/FamilyPage.test.tsx`: lido por inteiro
- `apps/web/src/platform/pages/FamilyPage.tsx`: lido por inteiro
- `apps/web/src/platform/pages/LoginPage-invite.test.tsx`: lido por inteiro
- `apps/web/src/platform/pages/LoginPage-password.test.tsx`: lido por inteiro
- `apps/web/src/platform/pages/LoginPage.test.tsx`: lido por inteiro
- `apps/web/src/platform/pages/LoginPage.tsx`: lido por inteiro
- `apps/web/src/platform/pages/OAuthConsentPage.test.tsx`: lido por inteiro
- `apps/web/src/platform/pages/OAuthConsentPage.tsx`: lido por inteiro
- `apps/web/src/platform/pages/ProfilePage.test.tsx`: lido por inteiro
- `apps/web/src/platform/pages/ProfilePage.tsx`: lido por inteiro
- `apps/web/src/platform/pages/ResetPasswordPage-states.test.tsx`: lido por inteiro
- `apps/web/src/platform/pages/ResetPasswordPage.test.tsx`: lido por inteiro
- `apps/web/src/platform/pages/ResetPasswordPage.tsx`: lido por inteiro
- `apps/web/src/platform/pages/UsersSettingsPage-failures.test.tsx`: lido por inteiro (ficheiro de teste cujo componente, `UsersSettingsPage.tsx`, não está no lote; só avaliei a asserção do teste)

Contexto consultado por pesquisa, fora da contagem (não lido por inteiro): `apps/web/src/platform/pages/backup-display.ts` (linhas 40–70), `apps/web/src/ui/feedback/messages.tsx` (linhas 1–60), `apps/web/src/ui/feedback/QueryState.tsx` (linhas 1–30), `apps/web/src/lib/api.ts` (linhas 14–30). Serviram para confirmar WEB-13-01, 02 e 14 e não geraram achados próprios.

Não lidos: nenhum.

Fora do lote, não avaliados: os pontos de dias anteriores FIN-29, FIN-93, IMP-R01, IMP-R04 e a aprovação/rejeição de documentos QR não aparecem nos ficheiros deste lote.

#### Achados do lote 14: frontend web (apps/web) e testes do lote

Raiz lida: /private/tmp/claude-501/s/905094575573/scratchpad/main-ro (origin/main, só leitura).
Regras: /private/tmp/claude-501/s/905094575573/scratchpad/dia3/regras-frontend.md.
Nada foi alterado no repositório; não foram corridos testes nem a suite.

Contagem: 0 críticos, 0 altos, 4 médios, 12 baixos.

##### Achados

#### WEB-14-01 (médio, confirmado): «Voltar» continua ativo com a confirmação em curso

- Ficheiro: apps/web/src/ui/patterns/ConfirmDialog.tsx, linhas 26-27 (doc de `busy`), 56 e 82-84.
- O componente declara que, com `busy`, «Escape não cancela» a confirmação. Só o `onCancel` do `<dialog>` (Escape) tem a guarda `if (!busy)` (L56). O botão «Voltar» (L82-84) chama `onCancel` diretamente, sem `disabled={busy}`.
- Cenário de falha: o utilizador confirma «Remover» (pedido em curso, `busy` ligado) e clica «Voltar». O diálogo fecha com o pedido ainda a decorrer, sem feedback do resultado. O pai pode então tentar outra vez e o utilizador não sabe se a operação ficou feita.
- Recomendação: `disabled={busy}` no botão «Voltar» e a mesma guarda no `onCancel` do botão. Teste de regressão antes da correção: diálogo com `busy` e clique em «Voltar» não chama `onCancel`.

#### WEB-14-02 (médio, confirmado): mensagens de erro da API mostradas em bruto, fora do catálogo

- Ficheiros:
  - apps/web/src/platform/pages/backup-display.ts, linhas 52-57 (`problem`). Usado em BackupPage.tsx L178, L245, L280-281; BackupScheduleForm.tsx L122; BackupRestoreForm.tsx L132.
  - apps/web/src/platform/pages/UsersSettingsPage.tsx, linhas 29, 79 e 102 (`error.detail ?? error.title`).
  - Referência correta: apps/web/src/ui/feedback/messages.tsx, linhas 19-21 (`problemMessage`, que tenta `catalogText(messageCode)` primeiro).
- `problem()` e a página de utilizadores reimplementam `problemMessage`, mas ignoram `messageCode`, `catalogText` e a tradução por código. Mostram `detail` ou `title` tal como o servidor os envia.
- Viola as regras 7 e 8 e ADR-0036 §3 (o frontend traduz pelo código; nunca mostra mensagens por omissão do class-validator).
- Cenário de falha: a API responde a um erro de validação de backup com `detail` em inglês ou com a mensagem por omissão do class-validator. O utilizador vê esse texto no ecrã, em vez da mensagem do catálogo pt-PT.
- Recomendação: usar `problemMessage` de `ui` nestes três pontos e apagar `problem()`. Teste: erro com `messageCode` conhecido mostra o texto do catálogo; erro sem código não mostra o `detail` bruto em inglês.
- Nota: no próprio `messages.tsx` (L21) o fallback `problem.detail || problem.title` ainda mostra texto bruto quando não há `messageCode`. Ver WEB-14-15.

#### WEB-14-03 (médio, confirmado): erros que não são ApiError são engolidos na página de utilizadores

- Ficheiro: apps/web/src/platform/pages/UsersSettingsPage.tsx, linhas 29 e 40.
- `const error = toggle.error instanceof ApiError ? toggle.error.problem : null;` e o mesmo para `languageError`. Um erro de rede, de `fetch` ou de parse (que não é `ApiError`) fica com valor `null`, e nenhuma mensagem aparece.
- Cenário de falha: sem ligação, o utilizador clica «Fechar o registo». O pedido falha, o botão volta ao estado anterior e não aparece nada. Não há indicação de que a alteração não foi gravada.
- O próprio `problemMessage` (messages.tsx L24) trata este caso com «sem ligação». A página não usa esse caminho.
- O ficheiro de testes (UsersSettingsPage.test.tsx) não tem nenhum teste de falha do `PATCH`, nem de rede, nem de erro da API no idioma.
- Recomendação: usar `ErrorAlert` ou `problemMessage(toggle.error)`. Acrescentar testes: `PATCH` a responder 500 e falha de rede, ambos com mensagem visível.

#### WEB-14-04 (médio, confirmado): textos fixos e formatação manual fora do i18n

- Ficheiros e linhas:
  - apps/web/src/ui/patterns/ConfirmDialog.tsx L83: «Voltar» é texto fixo. Não existe chave em packages/i18n/locales/pt-PT/common.json (grep sem resultados), e o componente já usa `t()` para as outras strings (L75, L80).
  - apps/web/src/ui/fields/DecimalInput.tsx L26: `` `Lido como ${reading.value.replace('.', ',')}…` `` é texto fixo em português, sem chave no catálogo (grep de «Lido como» só encontra este ficheiro). A separação decimal também é escrita à mão, sem `Intl`.
  - apps/web/src/ui/fields/DecimalInput.tsx L57: `placeholder = '0,00'` fixa a convenção pt-PT.
- A instalação suporta mais idiomas (UsersSettingsPage.test.tsx L13 usa `['pt-PT', 'en']`).
- Cenário de falha: com o idioma `en`, o utilizador vê «Voltar» e «Lido como 1.234,56 EUR» em português, e o campo de montante sugere `0,00` com vírgula. Viola as regras 9 e 10.
- Recomendação: chaves `common:` para «Voltar» e para «Lido como {{value}}»; separador via `Intl.NumberFormat` do locale do agregado, usado tanto no texto lido como no placeholder. Teste: com `en`, a mensagem aparece em inglês.

#### WEB-14-05 (baixo, confirmado): formulário de idioma sem guarda de alterações, e mensagem de sucesso que fica obsoleta

- Ficheiro: apps/web/src/platform/pages/UsersSettingsPage.tsx, linhas 30-39 (`language` local), 81-107 (form) e 103 (`changeLanguage.isSuccess`).
- O formulário tem estado sujo local (`language !== null` e diferente de `data.language`), mas não usa `UnsavedChangesGuard` nem `useIsDirty` (regra 4). Sair da página perde a escolha.
- `changeLanguage.isSuccess` continua verdadeiro depois de uma nova escolha, por isso «Idioma guardado.» fica visível enquanto há uma alteração ainda não guardada.
- Recomendação: `dirty` no `FormCard` (ou `UnsavedChangesGuard`) e mostrar o estado de sucesso só enquanto `language === null`.

#### WEB-14-06 (baixo, confirmado): página de utilizadores sem QueryState

- Ficheiro: apps/web/src/platform/pages/UsersSettingsPage.tsx, linhas 49-52. O erro de carregamento aparece como `EmptyState` («Não foi possível carregar as definições»). Não há `StaleDataAlert` quando a atualização falha com dados em cache.
- A regra 14 e a documentação de `ui/` apontam `QueryState` como caminho por omissão. O ecrã escreve à mão `Loading`/`EmptyState`.
- Recomendação: envolver a secção em `QueryState`. Teste: erro com dados em cache mostra o aviso de dados desatualizados.

#### WEB-14-07 (baixo, confirmado): tokens com fallback e um token inexistente em styles.css

- apps/web/src/styles.css, linha 489: `padding-right: var(--space-6, 2rem);`. A regra 16 proíbe `var(--x, valor)`. `--space-6` está definido em :root (L75), por isso o fallback não tem efeito.
- apps/web/src/styles.css, linha 1303: `.avatar-section .avatar-none { color: var(--muted, inherit); }`. `--muted` não está definido em nenhum sítio da folha (o :root, L13-101, não o tem). A cor pretendida (texto atenuado) nunca se aplica; o texto herda a cor normal.
- Recomendação: usar `var(--color-text-muted)` em L1303 e remover o fallback em L489. Verificação simples: uma regra de teste em contrast.test.ts que proíba `var(--` com vírgula, à semelhança da que já existe para `prefers-color-scheme`.

#### WEB-14-08 (baixo, confirmado): código morto

- apps/web/src/styles.css, linhas 509-512: `.field__error` não tem nenhum uso em apps/web/src, apps/web/e2e nem apps/web/.storybook (grep). A classe usada é `.field-error` (L532).
- apps/web/src/theme/themeContract.ts, linha 17: `primitivesRequired` é exportada e não tem nenhum consumidor; é usada só na sua definição.
- Recomendação: apagar ambas.

#### WEB-14-09 (baixo, confirmado): contrato dos temas diz uma coisa e o teste faz outra

- apps/web/src/theme/themeContract.ts, linhas 5-9, documenta que um tema tem de definir «todos os primitivos que a camada semântica usa».
- apps/web/src/theme/installed-themes.test.ts, linhas 10-11, usa `const required = new Set<string>();` e comenta «um tema pode ser parcial». Com `required` vazio, a verificação de completude (`faltam primitivos`) nunca corre, e o teste de tema parcial (L41-43) confirma essa escolha.
- A documentação do contrato está desatualizada, ou a verificação devia correr. Não consegui confirmar qual das duas é a decisão em vigor sem ler ADR-0042 fora deste lote.
- Recomendação: alinhar o cabeçalho de themeContract.ts com a política real (parcial, com aviso em runtime no seletor) e remover o parâmetro morto, ou reativar a verificação e ajustar o teste.

#### WEB-14-10 (baixo, confirmado): ui/README.md desatualizado face ao barril

- apps/web/src/ui/README.md, tabela (L12-27), não lista `Badge`, `Checkbox`, `DateField`, `UnsavedChangesGuard`, `useIsDirty` nem `useFocusOnOpen`. Todos estão exportados em apps/web/src/ui/index.tsx (L8-29).
- O cabeçalho de index.tsx (L3) remete para o README como lista do que é público.
- Recomendação: atualizar a tabela. Sem impacto funcional.

#### WEB-14-11 (baixo, confirmado): Escape não fecha o menu aberto por clique

- Ficheiro: apps/web/src/ui/NavMenu.tsx, linhas 20-29 (botão) e 34-40 (`onKeyDown` no `<nav>`).
- O `onKeyDown` está no `<nav>`. Ao abrir o menu com o botão (fora do `<nav>`), o foco fica no botão, e o Escape não chega ao handler.
- Cenário de falha: num telemóvel, o utilizador abre o menu com o teclado ou com um leitor de ecrã, prime Escape e o menu continua aberto. Só fecha com um novo clique no botão.
- Recomendação: tratar o Escape também no botão (ou no `document` enquanto `open`). Teste: abrir pelo botão, premir Escape, verificar `aria-expanded="false"` e o foco no botão.

#### WEB-14-12 (baixo, plausível): datas de backup no fuso do browser e não no do agregado

- Ficheiro: apps/web/src/platform/pages/backup-display.ts, linhas 29-32. `formatDateTime` usa `Intl.DateTimeFormat(locale, …)` sem `timeZone`, por isso mostra as datas no fuso do browser.
- O estado do backup traz `timezone: 'Europe/Lisbon'` (fixtures em backup-characterization.test.tsx L24 e backup-read-only.test.tsx L41). Os usos em BackupPage.tsx L221, BackupScheduleForm.tsx L119 (`nextRun`), BackupJobsHistory.tsx L45 e BackupSetsTable.tsx L45 não passam esse fuso.
- Cenário: o horário automático de 03:00 (Lisboa) aparece como 23:00 se o browser estiver noutro fuso. A instante está certo, mas a regra 12 pede datas no fuso do agregado. Não foi verificado se o horário da agenda é lido noutro sítio.
- Recomendação: passar `timeZone` vindo de `status.timezone`. Teste com um fuso diferente do do sistema do teste.

#### WEB-14-13 (baixo, plausível): seletor de tema com o nome acessível e os rótulos mal construídos

- Ficheiro: apps/web/src/theme/ThemeSelect.tsx, linhas 22-44.
- O `<select>` está dentro de `<label>`, que também contém o `<small role="status">` do aviso de temas incompletos (L39-43). O nome acessível do combobox inclui esse aviso («Tema faltam 2 primitivos (--brand-ice, …)»). O utilizador ouve nomes de variáveis CSS como parte do rótulo.
- Linha 35: um tema da instalação aparece com o seu identificador bruto (`alto`). O teste (ThemeSelect.test.tsx L36) fixa esse comportamento.
- Recomendação: pôr o aviso fora do `<label>`, ligado com `aria-describedby`. Decidir se o rótulo do tema é o nome do ficheiro ou um nome do catálogo.

#### WEB-14-14 (baixo, plausível): região de anúncio criada junto com o conteúdo

- Ficheiro: apps/web/src/ui/fields/DecimalInput.tsx, linhas 42-46. O `<span aria-live="polite">` só existe quando há `note`. Muitos leitores de ecrã não anunciam uma região que nasce já com o texto.
- ADR-0043 §4 pede que os anúncios passem por componentes. Não consegui verificar o comportamento num leitor de ecrã (sem browser nesta sessão).
- Recomendação: manter a região sempre no DOM e mudar só o texto. Não declarar conformidade WCAG por isto (regra 19).

#### WEB-14-15 (baixo, plausível): mensagens de erro compostas por concatenação e erro genérico de rede

- Ficheiro: apps/web/src/ui/feedback/messages.tsx.
  - L22: `` `${detail} ${fields.join(' · ')}` `` junta duas frases (regra 9: sem concatenar frases).
  - L24: qualquer erro que não seja `ApiError` (incluindo `SyntaxError` de uma resposta mal formada, ou um `TypeError` de programação) aparece como «sem ligação». Um bug de código ou uma resposta inválida é apresentado como falha de rede.
- Não consegui confirmar, neste lote, que o cliente da API lança exceções não-ApiError para respostas inválidas (ver apps/web/src/lib/api.ts, fora do lote).
- Recomendação: distinguir falha de rede (`TypeError` do `fetch`) de outros erros, e fazer a composição das mensagens com uma chave do catálogo que receba os parâmetros.

#### WEB-14-16 (baixo, confirmado): testes com asserções fracas ou com limpeza frágil

- apps/web/src/platform/pages/access-read-only.test.tsx, linhas 22-30: o nome do teste promete que «shows the permission as text», mas o teste só verifica a ausência de três botões. Não asserta o texto da permissão.
- apps/web/src/ui/checkbox-date-badge.test.tsx, linhas 25-32: `DateField` só é testado no render (tipo e valor). Não há teste de alteração do valor nem de `onChange`, ao contrário do `Checkbox` no mesmo ficheiro.
- apps/web/src/ui/field-error.test.tsx, linhas 17 e 29: `cleanup()` no fim de cada teste em vez de `afterEach`. Se uma asserção falhar, o DOM fica montado para o teste seguinte. Além disso, `split(' ').at(-1)` depende da ordem dos ids do `aria-describedby`.
- Recomendação: asserir o texto da permissão no primeiro; acrescentar teste de `onChange` no segundo; mover o `cleanup` para `afterEach` no terceiro.

##### Cobertura

Lido por inteiro (42/42, a lista do lote tem 42 ficheiros; styles.css lido em duas partes, 1-660 e 661-1310, até ao fim):

- apps/web/src/platform/pages/UsersSettingsPage.test.tsx: lido por inteiro
- apps/web/src/platform/pages/UsersSettingsPage.tsx: lido por inteiro
- apps/web/src/platform/pages/access-read-only.test.tsx: lido por inteiro
- apps/web/src/platform/pages/access.test.tsx: lido por inteiro
- apps/web/src/platform/pages/backup-characterization.test.tsx: lido por inteiro
- apps/web/src/platform/pages/backup-display.test.ts: lido por inteiro
- apps/web/src/platform/pages/backup-display.ts: lido por inteiro
- apps/web/src/platform/pages/backup-read-only.test.tsx: lido por inteiro
- apps/web/src/styles.css: lido por inteiro (1-660 e 661-1310)
- apps/web/src/test-setup.ts: lido por inteiro
- apps/web/src/test-utils.tsx: lido por inteiro
- apps/web/src/theme/ThemeSelect.test.tsx: lido por inteiro
- apps/web/src/theme/ThemeSelect.tsx: lido por inteiro
- apps/web/src/theme/installed-themes.test.ts: lido por inteiro
- apps/web/src/theme/theme.test.ts: lido por inteiro
- apps/web/src/theme/theme.ts: lido por inteiro
- apps/web/src/theme/themeContract.ts: lido por inteiro
- apps/web/src/ui/BrandLogo.tsx: lido por inteiro
- apps/web/src/ui/DataTable.tsx: lido por inteiro
- apps/web/src/ui/NavMenu.tsx: lido por inteiro
- apps/web/src/ui/README.md: lido por inteiro
- apps/web/src/ui/brand-logo.test.tsx: lido por inteiro
- apps/web/src/ui/brand-palette.test.ts: lido por inteiro
- apps/web/src/ui/checkbox-date-badge.test.tsx: lido por inteiro
- apps/web/src/ui/completude.test.ts: lido por inteiro
- apps/web/src/ui/confirm-dialog-focus.test.tsx: lido por inteiro
- apps/web/src/ui/confirm-dialog-reason.test.tsx: lido por inteiro
- apps/web/src/ui/contrast.test.ts: lido por inteiro
- apps/web/src/ui/feedback/EmptyState.tsx: lido por inteiro
- apps/web/src/ui/feedback/Loading.tsx: lido por inteiro
- apps/web/src/ui/feedback/QueryState.tsx: lido por inteiro
- apps/web/src/ui/feedback/messages.tsx: lido por inteiro
- apps/web/src/ui/field-error.test.tsx: lido por inteiro
- apps/web/src/ui/fields/Checkbox.tsx: lido por inteiro
- apps/web/src/ui/fields/DateField.tsx: lido por inteiro
- apps/web/src/ui/fields/DecimalInput.tsx: lido por inteiro
- apps/web/src/ui/fields/SelectField.tsx: lido por inteiro
- apps/web/src/ui/fields/TextField.tsx: lido por inteiro
- apps/web/src/ui/index.tsx: lido por inteiro
- apps/web/src/ui/patterns/ConfirmDialog.tsx: lido por inteiro
- apps/web/src/ui/patterns/FormCard.tsx: lido por inteiro
- apps/web/src/ui/patterns/StatCard.tsx: lido por inteiro

Não lidos: nenhum.

Notas sobre o lote:
- Os pontos de dias anteriores (FIN-29, FIN-93, IMP-R01, IMP-R04, aprovação/rejeição QR) não aparecem em comportamento nestes ficheiros. Só há classes CSS `inbox-*` (styles.css L574-606), sem lógica. Não foram verificados neste lote.
- Verificações por grep (contexto, não contam como leitura): uso de classes CSS, `primitivesRequired`, `field__error`, textos «Voltar» e «Lido como» no catálogo, usos de `formatDateTime` e `problem()`, existência de `ui.test.tsx` e de `deploy/themes` (vazio; só `themes-examples/alto-contraste.css` existe).
- Achados plausíveis (WEB-14-12 a 15) dependem de código fora do lote (api.ts, lib/amount, ADR-0042/0043) ou de uma verificação em browser, que não foi feita.
- Sem dados pessoais nem sensíveis neste relatório.

#### Achados do lote 15 (apps/web e packages/i18n)

Revisão só de leitura sobre a raiz origin/main (`/private/tmp/claude-501/s/905094575573/scratchpad/main-ro`). Nada foi alterado, nenhum teste foi executado. Os ficheiros de consumo do catálogo e os componentes fora do lote não foram lidos; onde um achado depende deles, está marcado como «plausível».

Contagem: médio 5, baixo 8, total 13.

##### Achados

#### WEB-15-01 (médio, confirmado no catálogo): frases partidas em fragmentos concatenados

- Regra violada: regra 9 de `regras-frontend.md` (ADR-0036 §1, «sem concatenar frases»).
- Problema: vários textos ao utilizador são uma frase dividida em chaves separadas, muitas vezes com espaços à frente ou à volta para serem colados por código. Uma tradução (ADR-0048 prevê idioma da instalação) não consegue reordenar as partes, e o texto fica acoplado à ordem do português.
- Exemplos (ficheiro:linha):
  - `packages/i18n/locales/pt-PT/backup.json` L13-14 (`recoveryEnd`, `inProgress`), L19 (`lastGood`), L27 (`now.phase`), L55 (`destinationUnavailable`), L65 (`schedule.free`), L89 (`sets.damagedSuffix`), L101-103 (`restore.warningLead` + `warningStrong` + `warningRest`, uma só frase), L108-109 (`accessLabel` + `accessBody`), L110-112 (`migrationsBefore` + `migrationsCommand` + `migrationsAfter`), L132 (`jobs.scheduled`).
  - `packages/i18n/locales/pt-PT/cards.json` L69-70 (`bankCandidatesHint`, `bankNoCandidatesHint`), L85-87 (`refund.done` + `linked` + `unidentified`), L102-103 (`unassigned.confirmOne` e `received`), L108 (`willCreate`), L142 (`lineChoice.ambiguous`).
  - `packages/i18n/locales/pt-PT/benefits.json` L24 (`expectedDay`), L120-123 (`spendingPowerNote`, `notNetWorth`, `spendingPowerNoteEnd`, `personFilterNote`, uma frase em quatro chaves).
  - `packages/i18n/locales/pt-PT/contracts.json` L27-28 (`row.discount` + `discountUntil`), L72-74 (`priceHistory.discount`, `discountUntil`, `tolerance`), L108 (`audit.debitOf`), L141 (`priceChange.lastPrice`).
  - `packages/i18n/locales/pt-PT/dashboard.json` L5, L9, L10, L13 (`{{suffix}}` no fim de `balanceTotal`, `incomeMonth`, `expenseMonth`, `resultMonth`).
  - `packages/i18n/locales/pt-PT/calendar.json` L41 (`event.outstanding`, começa por espaço).
- Cenário: ao acrescentar um idioma, a frase «Isto substitui a base de dados…» (`backup.json` L101-103) sai com a ordem errada ou o negrito no meio de uma palavra. Neste momento só existe pt-PT, por isso o impacto visível é futuro.
- Recomendação: uma chave por frase completa, com interpolação (`{{...}}`) para os valores e, quando há formatação, `<Trans>` com a chave completa. Os sufixos com espaço inicial deixam de ser necessários.
- Confirmação: confirmado no catálogo (as chaves e os espaços à frente são prova direta). A concatenação em TSX não foi lida (fora do lote).

#### WEB-15-02 (médio, confirmado no catálogo): detalhes internos no texto ao utilizador

- Regra violada: regra 8 de `regras-frontend.md` (ADR-0036 §3; INV I7): «nunca mostrar detalhes internos».
- Problema: os textos mostrados a quem administra a instância expõem nomes de contentores, scripts e caminhos de documentação internos.
  - `packages/i18n/locales/pt-PT/errors-backup.json` L8: «Verifique o contentor backup-agent.» (nome interno do contentor).
  - `packages/i18n/locales/pt-PT/backup.json` L9: «Verifique se o contentor {{container}} está em execução ({{doc}}).» (nome do contentor e referência a documento).
  - `packages/i18n/locales/pt-PT/backup.json` L12: «Siga o procedimento «Recuperação sem a API» em {{doc}}».
  - `packages/i18n/locales/pt-PT/backup.json` L111: `recover.sh --allow-older-schema` (comando de shell, sem contexto de execução).
- Cenário: uma falha de ligação ao serviço de backup mostra ao administrador o nome interno do contentor. Se o texto for mostrado a um utilizador comum (por exemplo, numa página partilhada), revela a arquitetura da instalação.
- Recomendação: manter no ecrã só a ação a tomar e o estado; mover contentores, scripts e caminhos para a documentação de operações. Se o administrador precisa do nome, a API devolve-o como parâmetro de um código, e a formulação fica em texto de ajuda controlado.
- Confirmação: confirmado no catálogo. Se os textos aparecem no ecrã depende do TSX de backup, fora do lote.

#### WEB-15-03 (médio, confirmado no hook; consumidores fora do lote): `useIsDirty` nunca renova a linha de base

- Ficheiro: `apps/web/src/ui/patterns/UnsavedChangesGuard.tsx` L53-56 (`useIsDirty`); a documentação diz, em L49-51, que «a primeira renderização é a linha de base».
- Problema: `useRef(values)` guarda os valores da primeira renderização e nunca mais os atualiza. Não há forma de redefinir a base depois de gravar. A própria documentação pede que o formulário seja desmontado ou mantenha a sua base, mas o hook não oferece esse caminho.
- Cenário A (confirmado no desenho): o utilizador edita um formulário, grava com sucesso, sem desmontar o formulário, e depois clica numa ligação. O guarda mostra «Sair sem guardar?» apesar de estar tudo guardado. O caso `RatesPage.tsx` está registado como P4 em `regras-frontend.md`, mas o consumidor não foi lido.
- Cenário B (plausível): um formulário de edição monta com valores vazios e só depois recebe os dados do servidor. Como a primeira renderização já é a base, os dados carregados contam como alteração e o guarda bloqueia a navegação sem o utilizador ter escrito nada.
- Recomendação: a base deve ser um estado explícito (ou um `resetBaseline(values)` chamado após o sucesso), e a base deve ser definida quando os dados chegam. Coberto por teste de regressão antes da correção (regra 20).

#### WEB-15-04 (médio, plausível): teste de «escrita recusada por só leitura» não cobre o caminho do catálogo

- Ficheiro: `apps/web/src/ui/read-only-refusal.test.tsx` L8-9.
- Problema: o teste constrói um `ApiError` sem campo de código (`{ type, title, status, detail }`) e verifica que `problemMessage` devolve o `detail` do servidor. Esse é o caminho de texto livre do servidor, que a regra 7 proíbe (o frontend deve traduzir pelo catálogo e não interpretar frases). O catálogo já tem a chave `AUTH_ACCESS_READ_ONLY` (`packages/i18n/locales/pt-PT/errors-auth.json` L23) com o mesmo texto.
- Cenário: se a API passar a enviar o código, o frontend mostra o texto do catálogo; se a resposta não tiver código, mostra o `detail` em bruto. O teste só prova o segundo caso, e uma regressão para o primeiro passa despercebida.
- Recomendação: acrescentar um teste com o código `AUTH_ACCESS_READ_ONLY` que verifique a tradução pelo catálogo, e um teste de que o `detail` não é mostrado quando existe código. Confirmar a forma real de `ApiError` (não lida neste lote).

#### WEB-15-05 (médio, plausível): aprovação de documento sem texto de confirmação no catálogo

- Ficheiro: `packages/i18n/locales/pt-PT/documents.json` L7-18 (bloco `item`): as chaves `approve` («Importar como despesa», L15) e `reject` («Rejeitar», L16) não têm nenhum texto de confirmação, de desfazer ou de erro próprio.
- Problema: aprovar um documento recebido por QR ou por IA escreve uma despesa nas finanças. A regra 24 exige confirmação explícita para conteúdos de origem IA, e o catálogo não tem texto para essa confirmação.
- Cenário (plausível): um clique em «Importar como despesa» cria a despesa sem diálogo. Não é possível confirmar sem o TSX de `documents`, que não está no lote. Esta é a pilha QR referida nos pontos prévios; não foi possível verificar esse ponto aqui.
- Recomendação: confirmar o tipo de ação no componente (com `ConfirmDialog`) e acrescentar as chaves de confirmação e de erro ao catálogo. Verificar no código de consumo antes de classificar a gravidade.

#### WEB-15-06 (baixo, confirmado no componente): `Button` mostra «A guardar…» para qualquer ação em espera

- Ficheiro: `apps/web/src/ui/primitives/Button.tsx` L16: `busy ? (busyLabel ?? t('saving')) : children`.
- Problema: sem `busyLabel`, qualquer botão em espera mostra «A guardar…», mesmo que a ação seja «Confirmar pagamento» ou «Anular».
- Cenário: o utilizador clica em «Registar estorno», o botão passa a «A guardar…» durante o pedido. A mensagem é inexata, e um leitor de ecrã anuncia «A guardar…» para uma ação que não grava.
- Recomendação: tornar `busyLabel` obrigatório quando `busy` é usado, ou usar um texto genérico («A processar…»). Já registado como P9 (DS 02 G2), pendente de D-C1; confirmado aqui apenas no componente.

#### WEB-15-07 (baixo, plausível): `Select` não encaminha `ref`, ao contrário de `Input`

- Ficheiros: `apps/web/src/ui/primitives/Input.tsx` L13 (`forwardRef`) e L23 (`export function Select`, sem `forwardRef`).
- Problema: as duas primitivas são a base de todos os campos e têm contratos diferentes. Não é possível focar um `Select` por referência (por exemplo, no primeiro campo inválido ou com `useFocusOnOpen`).
- Cenário (plausível): ao submeter um formulário com erro no `SelectField` (tipo ou categoria), o foco não pode ir para o campo. Não confirmado no consumidor.
- Recomendação: usar `forwardRef` em `Select`, como em `Input`, e acrescentar um teste de referência.

#### WEB-15-08 (baixo, confirmado no catálogo): limiares e mínimos copiados para o texto

- Ficheiros:
  - `packages/i18n/locales/pt-PT/errors-auth.json` L2 (`AUTH_PASSWORD_TOO_SHORT_LITERAL`: «pelo menos 12 caracteres») e L25 (`AUTH_PASSWORD_TOO_SHORT`, com `{{min}}`). São duas chaves para a mesma mensagem, uma com o valor fixo.
  - `packages/i18n/locales/pt-PT/common.json` L9 («pelo menos 3 caracteres»), `packages/i18n/locales/pt-PT/calendar.json` L113 («Motivo (pelo menos 3 caracteres)»).
  - `packages/i18n/locales/pt-PT/budget.json` L11 («Perto do limite (80%)»).
- Problema: a regra (tamanho mínimo, limiar de alerta) está escrita no texto em vez de vir como parâmetro. Se a regra mudar no servidor ou em `lib/`, o texto fica falso. A chave `_LITERAL` é uma duplicação do caminho com parâmetro.
- Cenário: o mínimo de palavra-passe passa a 14 no servidor, mas `AUTH_PASSWORD_TOO_SHORT_LITERAL` continua a dizer 12 quando é essa a chave devolvida.
- Recomendação: remover a chave `_LITERAL` e passar o mínimo e o limiar como parâmetros (`{{min}}`, `{{threshold}}`), vindos da API ou de uma constante única.

#### WEB-15-09 (baixo, plausível): datas de obrigações fiscais escritas no catálogo

- Ficheiro: `packages/i18n/locales/pt-PT/calendar.json` L159 (`fiscal.obligations.br-irpf.note`): «A entrega de 2026 abriu a 23/03 e fechou a 29/05. O calendário de 2027 ainda não foi publicado».
- Problema: factos com data, que ficam desatualizados sem que nada os assinale. O texto é apresentado como verdade no catálogo, e a documentação do projeto pede que se descreva o que é verdade e se atualize quando muda.
- Cenário: em 2027, o texto continua a dizer que o calendário ainda não foi publicado.
- Recomendação: tirar as datas da nota e mover a informação de «verificado em» para os dados da obrigação (já existe `checkedOn`), com data de verificação visível.

#### WEB-15-10 (baixo, confirmado no catálogo): pluralização inconsistente

- Ficheiros:
  - `packages/i18n/locales/pt-PT/annual-report.json` L29 e L32: «movimento(s)».
  - `packages/i18n/locales/pt-PT/contracts.json` L38 («contrato(s)», «fatura(s)»), L115-116 («alerta(s)»).
  - Contraste: `packages/i18n/locales/pt-PT/dashboard.json` L45-46 usa `_one` e `_other` (a forma correta do i18next).
- Problema: a pluralização é feita com «(s)» em três ficheiros e com chaves plurais noutro. Com um só elemento, o texto «1 movimento(s)» é pouco natural, e a forma pt-PT não é respeitada.
- Recomendação: usar `_one` e `_other` em todas as chaves com `{{count}}`.

#### WEB-15-11 (baixo, confirmado): stories com texto fixo, valor em bruto e routers recriados em cada renderização

- `apps/web/src/ui/stories/padroes/composicao.stories.tsx` L47: `«${nome}», do tipo ${tipo}, com saldo inicial de ${saldo} €.` concatena frase fora do i18n e mostra o valor interno `corrente` em bruto (o rótulo do select é «Corrente»).
- `apps/web/src/ui/stories/padroes/alteracoes-nao-guardadas.stories.tsx` L27-36 e `apps/web/src/ui/stories/padroes/formulario.stories.tsx` L26: `createMemoryRouter` é chamado dentro da função `render` / `decorators`, a cada renderização. Quando o Storybook volta a renderizar (por exemplo, ao mudar um controlo), o router e o estado do formulário são recriados e o texto escrito perde-se.
- Gravidade baixa: são histórias de desenvolvimento, sem utilizador final. Recomendação: mover o `createMemoryRouter` para fora da renderização (módulo ou `useState`) e usar o catálogo ou um texto de exemplo fixo sem concatenação.

#### WEB-15-12 (baixo, confirmado): exemplo de documentação com variável não definida

- Ficheiro: `apps/web/src/ui/stories/visao-geral/como-criar-campo.mdx` L21: `aria-describedby={joinIds(rest['aria-describedby'], describedBy)}` usa `rest`, que não existe no exemplo.
- Também L39: a frase «O teste de completude falha se faltar a história com documentação» não pode ser confirmada aqui; não encontrei o teste no lote.
- Recomendação: tornar o exemplo autónomo (declarar `rest` ou usar um exemplo mínimo que compile) e confirmar o teste de completude ou retirar a frase.

#### WEB-15-13 (baixo, plausível): falta teste do mínimo de 3 caracteres no motivo de `ConfirmDialog`

- Ficheiro: `apps/web/src/ui/ui.test.tsx` L250-261: o teste de motivo só cobre o caminho feliz (`'  engano '` → `'engano'`).
- Falta: o caso de motivo com menos de 3 caracteres, que o texto da história (`confirmacao.stories.tsx` L57) e a chave `common.reasonTooShort` (L9) anunciam. Nenhum teste prova que o botão fica desativado ou que a mensagem aparece.
- Cenário (plausível): um motivo de 2 caracteres é aceite e a anulação é confirmada. O componente não foi lido, por isso não há prova da regra no código.
- Recomendação: acrescentar teste negativo com motivo curto, antes de classificar a gravidade.

##### Pontos de dias anteriores (não confirmados neste lote)

- FIN-29 («Realizado» no calendário): `packages/i18n/locales/pt-PT/calendar.json` L131 tem `projection.realized` = «Pago». A coluna de FIN-29 chama-se «Realizado», por isso não há ligação direta. O consumo está no TSX fora do lote; não foi confirmado.
- FIN-93, IMP-R01, IMP-R04 e a pilha QR: não há TSX de despesa, importação nem documentos neste lote. Só o catálogo de `cards.json` (chaves `import.*` e `lineChoice.*`, por exemplo «Possível duplicado» L128 e «Repetida» L163 de `cards.json`) foi lido; não foi possível verificar os erros falsos de IMP-R01 nem a linha marcada de IMP-R04.
- Os nomes da CLI e as categorias por omissão ficam fora do catálogo (decisão de 21/12); não foram reportados.

##### Cobertura

Todos os ficheiros da lista foram lidos por inteiro com a ferramenta Read, sem `offset` ou `limit` (nenhum ultrapassou o limite de leitura). Os 60 ficheiros estão incluídos.

#### apps/web (43 ficheiros)

- `apps/web/src/ui/patterns/UnsavedChangesGuard.test.tsx`: lido por inteiro.
- `apps/web/src/ui/patterns/UnsavedChangesGuard.tsx`: lido por inteiro.
- `apps/web/src/ui/patterns/useFocusOnOpen.ts`: lido por inteiro.
- `apps/web/src/ui/primitives/Alert.tsx`: lido por inteiro.
- `apps/web/src/ui/primitives/Badge.tsx`: lido por inteiro.
- `apps/web/src/ui/primitives/Button.tsx`: lido por inteiro.
- `apps/web/src/ui/primitives/Field.tsx`: lido por inteiro.
- `apps/web/src/ui/primitives/Input.tsx`: lido por inteiro.
- `apps/web/src/ui/read-only-refusal.test.tsx`: lido por inteiro.
- `apps/web/src/ui/stories/campos/caixa-selecao.stories.tsx`: lido por inteiro.
- `apps/web/src/ui/stories/campos/campos-data.stories.tsx`: lido por inteiro.
- `apps/web/src/ui/stories/campos/campos-montante.stories.tsx`: lido por inteiro.
- `apps/web/src/ui/stories/campos/campos-selecao.stories.tsx`: lido por inteiro.
- `apps/web/src/ui/stories/campos/campos-texto.stories.tsx`: lido por inteiro.
- `apps/web/src/ui/stories/campos/decimal.stories.tsx`: lido por inteiro.
- `apps/web/src/ui/stories/feedback/carregamento.stories.tsx`: lido por inteiro.
- `apps/web/src/ui/stories/feedback/consulta.stories.tsx`: lido por inteiro.
- `apps/web/src/ui/stories/feedback/dados-antigos.stories.tsx`: lido por inteiro.
- `apps/web/src/ui/stories/feedback/erro-api.stories.tsx`: lido por inteiro.
- `apps/web/src/ui/stories/feedback/vazio.stories.tsx`: lido por inteiro.
- `apps/web/src/ui/stories/padroes/alteracoes-nao-guardadas.stories.tsx`: lido por inteiro.
- `apps/web/src/ui/stories/padroes/cartao-valor.stories.tsx`: lido por inteiro.
- `apps/web/src/ui/stories/padroes/composicao.stories.tsx`: lido por inteiro.
- `apps/web/src/ui/stories/padroes/confirmacao.stories.tsx`: lido por inteiro.
- `apps/web/src/ui/stories/padroes/formulario.stories.tsx`: lido por inteiro.
- `apps/web/src/ui/stories/padroes/menu-navegacao.stories.tsx`: lido por inteiro.
- `apps/web/src/ui/stories/padroes/tabela-dados.stories.tsx`: lido por inteiro.
- `apps/web/src/ui/stories/primitivos/acoes.stories.tsx`: lido por inteiro.
- `apps/web/src/ui/stories/primitivos/alertas.stories.tsx`: lido por inteiro.
- `apps/web/src/ui/stories/primitivos/campos-base.stories.tsx`: lido por inteiro.
- `apps/web/src/ui/stories/primitivos/estado-etiqueta.stories.tsx`: lido por inteiro.
- `apps/web/src/ui/stories/primitivos/field.stories.tsx`: lido por inteiro.
- `apps/web/src/ui/stories/primitivos/select-base.stories.tsx`: lido por inteiro.
- `apps/web/src/ui/stories/visao-geral/campos.mdx`: lido por inteiro.
- `apps/web/src/ui/stories/visao-geral/como-criar-campo.mdx`: lido por inteiro.
- `apps/web/src/ui/stories/visao-geral/feedback.mdx`: lido por inteiro.
- `apps/web/src/ui/stories/visao-geral/padroes.mdx`: lido por inteiro.
- `apps/web/src/ui/stories/visao-geral/primitivos.mdx`: lido por inteiro.
- `apps/web/src/ui/stories/visao-geral/tokens.mdx`: lido por inteiro.
- `apps/web/src/ui/stories/visao-geral/tokens.tsx`: lido por inteiro.
- `apps/web/src/ui/ui.test.tsx`: lido por inteiro.
- `apps/web/tsconfig.json`: lido por inteiro.
- `apps/web/vite.config.ts`: lido por inteiro.

#### packages/i18n (17 ficheiros, pt-PT)

- `packages/i18n/locales/pt-PT/accounts.json`: lido por inteiro.
- `packages/i18n/locales/pt-PT/annual-report.json`: lido por inteiro.
- `packages/i18n/locales/pt-PT/backup.json`: lido por inteiro.
- `packages/i18n/locales/pt-PT/benefits.json`: lido por inteiro (conteúdo: cartões alimentação).
- `packages/i18n/locales/pt-PT/budget.json`: lido por inteiro.
- `packages/i18n/locales/pt-PT/calendar.json`: lido por inteiro.
- `packages/i18n/locales/pt-PT/cards.json`: lido por inteiro (conteúdo: cartões).
- `packages/i18n/locales/pt-PT/common.json`: lido por inteiro.
- `packages/i18n/locales/pt-PT/consumption.json`: lido por inteiro.
- `packages/i18n/locales/pt-PT/contracts-terms.json`: lido por inteiro.
- `packages/i18n/locales/pt-PT/contracts.json`: lido por inteiro.
- `packages/i18n/locales/pt-PT/dashboard.json`: lido por inteiro.
- `packages/i18n/locales/pt-PT/documents.json`: lido por inteiro.
- `packages/i18n/locales/pt-PT/errors-accounts.json`: lido por inteiro.
- `packages/i18n/locales/pt-PT/errors-attachments.json`: lido por inteiro.
- `packages/i18n/locales/pt-PT/errors-auth.json`: lido por inteiro.
- `packages/i18n/locales/pt-PT/errors-backup.json`: lido por inteiro.

Lidos por inteiro: 60 / 60. Não lidos: nenhum.

Não lidos fora do lote (necessários para confirmar achados marcados como plausíveis): consumidores de `useIsDirty` e `RatesPage.tsx`, o TSX de `documents`, `ApiError` e `problemMessage` em `ui/index.tsx`, o componente `ConfirmDialog`, os ecrãs de backup, calendário e despesas.

#### Achados do lote 16: packages/i18n (catálogo pt-PT, index, package, tsconfig) e pontos de uso em apps/web

Base: origin/main em modo só de leitura (`main-ro`). Nenhum ficheiro do repositório foi alterado, nenhum teste foi corrido.
Os caminhos de `apps/web` são citados como contexto de verificação (pesquisa por grep e leitura curta); não fazem parte do lote.
Legenda de estado: **confirmado** = vi a prova no código ou no catálogo; **plausível** = depende de código fora do lote ou de comportamento que não verifiquei.

##### Achados

#### WEB-16-01 · médio · confirmado · Frases partidas em várias chaves (ADR-0036 §1; regra 9)

Locais de código que montam uma frase com duas chamadas a `t()`:

- `apps/web/src/platform/pages/FamilyPage.tsx:249`: `<strong>{t('invites.copyNow')}</strong> {t('invites.linkNotShownAgain')}`. Chaves em `packages/i18n/locales/pt-PT/family.json:41-42` («Copie agora:» + «o link não volta a ser mostrado.»).
- `apps/web/src/platform/pages/AccessSection.tsx:60-61`: `recoveryCopyNow` (`family.json:80`) + `recoveryBody` (`family.json:81`). Esta última começa por espaço e minúscula, o que mostra que foi escrita para ser concatenada.
- `apps/web/src/modules/finance/pages/ImportPreviewSummary.tsx:13-14`: `summary.bank` (`imports.json:169`) + nome do banco + `summary.bankNote` (`imports.json:170`, começa por «. »).

Problema: a ordem das frases fica fixa no código. Com outra língua (ADR-0048 prevê mais de uma), o gramatical não se pode reordenar nem tratar como uma unidade; os tradutores recebem fragmentos sem contexto. Violação direta da regra 9 («sem concatenar frases»).

Cenário: ao acrescentar uma língua em que a ordem seja «o link ... Copie agora», o texto sai partido ou sem sentido, porque cada parte é um nó separado.

Plausível, fora do lote: `packages/i18n/locales/pt-PT/labels.json:85-90` (`amount.decimals` = `{{unit}} {{limit}}.`, com `decimalsNone`/`decimalsMax`/`thisField`) e `report.json:69-72` (`exportPanel`, fragmentos com espaço inicial). A composição exata não foi lida.

Recomendação: uma chave por frase completa, com interpolação e `<Trans>` quando há marcação. Nunca dois `t()` seguidos para a mesma frase.

#### WEB-16-02 · médio · confirmado · «household» (inglês) em textos ao utilizador, e termo inconsistente

- `packages/i18n/locales/pt-PT/oauth.json:4` (`consent.intro`): «quer aceder aos dados do seu household». É o texto do ecrã de autorização de um cliente de IA, uma decisão de acesso aos dados.
- `packages/i18n/locales/pt-PT/investments.json:43`: «Todos os membros do household veem as carteiras».
- `packages/i18n/locales/pt-PT/errors-reports.json:2` (`REPORT_PERIOD_INCOMPLETE`): «Indique from e to em conjunto.» Aqui aparecem os nomes dos parâmetros em inglês. Este ficheiro está no lote.
- `packages/i18n/locales/pt-PT/errors-ledger.json:2`: «do mesmo household».

Mesmo conceito traduzido de três formas no catálogo: «agregado» (`family.json`, `profile.json`, `shell.json`), «casa» (`login.json:17`, `shell.json:9`, fora do lote `calendar.json:121`) e «household» (acima).

Cenário: quem autoriza um cliente de IA no ecrã de consentimento lê uma palavra em inglês no meio de uma frase em português, sem saber se se refere à casa ou a outra coisa.

Recomendação: usar «agregado» em todo o catálogo e corrigir `from`/`to` nos nomes de parâmetros (`REPORT_PERIOD_INCOMPLETE` deve dizer «a data inicial e a final»).

#### WEB-16-03 · médio · plausível · Taxa de câmbio: o catálogo aceita «0.165» como exemplo, mas o montante rejeita o ponto como ambíguo

- `packages/i18n/locales/pt-PT/rates.json:16` (`reading.invalid`): «Não é possível ler esta taxa. Exemplos: 0.165 ou 0,165.»
- `packages/i18n/locales/pt-PT/labels.json:84` (`amount.ambiguous`): «“{{value}}” é ambíguo em {{unit}}: use a vírgula para as decimais, ou escreva o número sem separador de milhares.»

Em português, «0.165» pode ser lido como 165 (separador de milhares). Para os montantes, o catálogo recusa esse caso. Para as taxas, dá-o como exemplo válido. A regra 10 pede que os separadores lidos mostrem «Lido como …».

Cenário: se o analisador de taxas ler «0.165» como 165, uma taxa BRL→EUR fica 1000 vezes errada e os relatórios convertem valores com essa taxa, sem aviso. Não verifiquei o analisador (`lib/amount` em `apps/web`, fora do lote).

Recomendação: confirmar o comportamento de `lib/amount` para taxas. Se o ponto for aceite como decimal só nas taxas, o catálogo deve dizê-lo e mostrar «Lido como …»; caso contrário, rejeitar como nos montantes.

#### WEB-16-04 · baixo · confirmado · Plural ausente em textos com contagem

- `packages/i18n/locales/pt-PT/imports.json:91` (`importButton`): «Importar {{n}} lançamentos». Usado em `apps/web/src/modules/finance/pages/ImportPage.tsx:847` com `n: selectedCount`. Com uma linha selecionada sai «Importar 1 lançamentos».
- `imports.json:94` (`selected`): «{{selected}} de {{total}} linhas selecionadas.» → «1 de 1 linhas selecionadas.»
- `imports.json:148` (`detected`): «{{n}} colunas detetadas» → «1 colunas detetadas».
- `packages/i18n/locales/pt-PT/shell.json:35` (`attentionCount`): «{{total}} itens por rever», usado em `apps/web/src/App.tsx:292` (aria-label) → «1 itens por rever». Este texto é lido por leitores de ecrã.

Os textos não usam `count` nem as formas `_one`/`_other` (que o catálogo usa noutras chaves, por exemplo `inbox.json:46-50`), por isso o i18next não escolhe a forma.

Não reportado (verificado): `inbox.json:39` (`applyToGroup`, «{{count}} alertas semelhantes») só aparece com `groupSize > 1` (`InboxPage.tsx:78`), por isso não tem o problema de 1.

Recomendação: passar `count` e criar as formas `_one`/`_other`, ou reescrever sem número («N linhas» com a forma correta).

#### WEB-16-05 · baixo · confirmado no catálogo; desvio futuro plausível · Constantes de negócio escritas à mão no texto

O catálogo fixa valores que são regras do servidor, em vez de os receber como parâmetros, embora os irmãos o façam:

- `family.json:32`: «vale 7 dias» (validade do convite).
- `inbox.json:71`: «Adiar 7 dias» (duração do adiamento).
- `rates.json:3`: «Uma taxa serve movimentos até 31 dias depois da sua data.» (a política de `REPORT_CONVERSION_POLICY` usa `{{days}}`, `errors-reports.json:5`).
- `imports.json:81` e `138`: «750 KB» (limite do ficheiro); `errors-imports.json:26` (`IMPORT_FILE_TOO_MANY_ROWS`): «máximo de 5000 linhas», enquanto o irmão `IMPORT_FILE_TOO_MANY_LINES` (`:24`) usa `{{max}}`.
- `errors-people.json:11` e `profile.json:54`, `60`: «256 KB».
- `login.json:24`, `profile.json:48`, `reset-password.json:9`: «Mínimo de 12 caracteres»; `errors-validation.json:15`, `18`: «entre 12 e 200 caracteres» fixo.
- `imports.json:105` (`probable.warning`) e `errors-import-reasons.json:36`: «±3 dias»; `errors-imports.json:14`: «mais de 5 dias».

Cenário: se o servidor passar o limite de ficheiro a 1 MB ou o convite a 14 dias, o ecrã continua a dizer 750 KB ou 7 dias, e o utilizador toma decisões com um valor falso.

Recomendação: passar estes valores como parâmetros vindos do contrato (o mesmo padrão de `{{max}}`), ou apagar o número do texto.

#### WEB-16-06 · baixo · confirmado · Termos e pontuação inconsistentes no catálogo

Termos:
- Duplicado: «Talvez duplicado» (`imports.json:112`, `verdict.probable`; `:105`) contra «Possível duplicado» (`imports.json:60`, `outcome.probable`; `:177`; `errors-imports.json:20-22`). Mesmo estado, duas formulações. Relevante para IMP-R04.
- Apagar/eliminar: «Apagar» (`rules.json:29-34`; `backup.json`, `transactions.json`) contra «Eliminar» (`errors-budgets.json:5` «elimine-o»; `budget.json` fora do lote).
- Link/ligação: «novo link» (`login.json:13`) e «Link do convite» (`family.json:43`) contra «ligação de recuperação» (`family.json:82`).
- Transação/movimento para a mesma entidade: «Transação não encontrada.» (`errors-transactions.json:22`) contra «Movimento não encontrado.» (`errors-transactions.json:20`).
- Português do Brasil: «Cadastro de carteiras e ativos» (`investments.json:3`) e «Cadastre ações, FIIs, ETFs…» (`investments.json:53`). Em pt-PT é «registo»/«registe». O mesmo termo aparece em `errors-instance.json:2` (fora do lote).
- Aspas: «» em `refunds.json`, `rules.json`, `errors-refunds.json`; aspas retas em `errors-imports.json:48-49` e `errors-import-reasons.json:42-43, 47`.
- Email: «Email inválido.» (`errors.json:15`) contra «Indique um endereço de email válido.» (`errors-validation.json:14`).

Pontuação:
- Sem ponto final: `errors-validation.json:19` (`VALIDATION_CIVIL_DATE`), `:20` (`VALIDATION_CIVIL_MONTH_OR_DATE`), `:21` (`VALIDATION_CURRENCY_CODE`). As frases de erro irmãs terminam em ponto.
- `recurring.json:5`: «todos os meses, anos…» (copy quase ininteligível).

Recomendação: um glossário curto (agregado, duplicado possível, apagar, ligação, movimento) e uma passagem de revisão ao catálogo.

#### WEB-16-07 · baixo · plausível · Jargão técnico no texto mostrado ao utilizador

- `errors-validation.json:12` (`VALIDATION_IDEMPOTENCY_KEY_REQUIRED`): «Para pagar a mais é obrigatória uma chave de idempotência.»
- `labels.json:95` (`saveErrors.keyReused`): «Esta chave já foi usada com dados diferentes.»
- `shell.json:90` (`theme.incomplete`): «faltam {{total}} primitivos… Os valores em falta vêm do tema central.»
- `shell.json:69` (`maintenance.hint`): caminho de um script de operação, `deploy/scripts/recover.sh`, mostrado a todos os utilizadores durante a manutenção, além de HTML `<code>`.
- `settings.json:17` (`closedDescription`): «pela API».
- `errors-system.json:3` (`BUILD_VERSION_OUT_OF_CONTRACT`): «contrato de releases»; `errors-system.json:10-13` (`ENV_*`): mencionam `.env.example`, `SESSION_SECRET` e `SYSTEM_TOKEN_INVALID`.

Os `ENV_*` são erros de arranque; se alguma vez chegarem ao cliente, expõem a configuração interna (regra 8; INV I7). Não verifiquei se são só registados no servidor.

Recomendação: reescrever em linguagem da casa; confirmar que os códigos `ENV_*` nunca são devolvidos numa resposta HTTP.

#### WEB-16-08 · baixo · plausível · Duplicação no catálogo e chaves possivelmente mortas

- `labels.json:38-46` (`contracts.frequency`) e `recurring.json:40-48` (`frequency`) têm as mesmas sete etiquetas. Devem ser uma só chave partilhada.
- `errors-imports.json:2` (`IMPORT_LINE_CURRENCY_MISMATCH`) e `:17` (`IMPORT_CARD_LINE_CURRENCY_MISMATCH`) têm o mesmo texto. Uma pesquisa de identificadores em `apps/` e `packages/` (exceto `packages/i18n`) só encontra a segunda. A primeira aparece como candidata a código morto; não exclui construção dinâmica da chave.
- Quase iguais: `errors-import-reasons.json:28` (`IMPORT_WARNING_STATEMENT_CURRENCY`) e `errors-imports.json:28` e `:30` (`IMPORT_STATEMENT_CURRENCY_MISMATCH`, `IMPORT_STATEMENT_DECLARED_CURRENCY_MISMATCH`). Três variantes da mesma mensagem.

Recomendação: confirmar o uso de `IMPORT_LINE_CURRENCY_MISMATCH` e unificar as mensagens de moeda, para que uma correção de texto não fique em só uma delas.

#### WEB-16-09 · baixo · confirmado · Texto informativo que ficará falso quando a UI expuser o desemparelhamento

- `packages/i18n/locales/pt-PT/transfers.json:23` (`noUndo`): «Não há desemparelhamento na aplicação…». Renderizado em `apps/web/src/modules/finance/pages/TransferPairingPage.tsx:182` e fixado pelo teste E2E `apps/web/e2e/screens/conciliacao.spec.ts:92` e pelo teste de componente `TransferPairingPage` (`transfer-pairing-confirmation.test.tsx:57`).
- No mesmo lote, `errors-transfers.json:23-25` (`TRANSFER_ALREADY_UNPAIRED`, `TRANSFER_UNPAIR_NOT_SUPPORTED`, `TRANSFER_UNPAIR_STATE_UNKNOWN`) e a API têm desemparelhamento (`apps/api/test/integration/transfer-unpair.itest.ts`).

Hoje o texto é verdadeiro para a UI, porque não há botão de desemparelhar. Quando o botão existir, o texto, o teste E2E e o teste de componente vão ter de mudar em conjunto. Registo para não se esquecer.

Recomendação: ao expor o desemparelhamento na UI, rever `noUndo` e os três testes no mesmo PR.

#### WEB-16-10 · baixo · plausível · Política de conversão como erro e pontuação partida

- `packages/i18n/locales/pt-PT/errors-reports.json:5` (`REPORT_CONVERSION_POLICY`) é uma chave do espaço `errors`, mas é usada como texto descritivo. O valor termina em ponto.
- `packages/i18n/locales/pt-PT/report.json:37` (`conversionsIntro`): «Conversões com taxas manuais ({{policy}}):». Com a política inserida, sai «(… por converter.):».
- A política chega por `conversionPolicy` da API (`apps/web/src/modules/finance/pages/ReportPage.tsx:224`; `AnnualReportPage.tsx:183`). Se a API devolver texto pronto em português, isso viola a regra 7 (texto só via catálogo).

Recomendação: confirmar se `conversionPolicy` é um código traduzido no cliente ou texto do servidor. Mover a política para `report.json` e tirar o ponto final, ou deixar o parêntese fechar a frase.

#### WEB-16-11 · baixo · plausível · Rótulo «Ficheiro CSV» contra formatos aceites pela API

- `packages/i18n/locales/pt-PT/imports.json:137` (`upload.file`): «Ficheiro CSV».
- `errors-imports.json:56`: «Use CSV, OFX ou PDF com texto»; `errors-imports.json:51-53`: «Exporte o extrato em OFX ou CSV».

Se o campo de ficheiro aceitar só `.csv`, as mensagens que mandam exportar em OFX ou PDF são úteis, mas o rótulo não diz que os outros formatos existem. Se aceitar OFX e PDF, o rótulo está errado. Não verifiquei o campo em `ImportPage`.

Recomendação: alinhar o rótulo e a dica (`fileHint`) com os formatos que o campo aceita.

#### WEB-16-12 · baixo · plausível · Data de expiração do link de recuperação na hora do navegador, não na do agregado (fora do lote)

- `packages/i18n/locales/pt-PT/family.json:81`: «Serve uma vez e expira às {{time}}».
- `apps/web/src/platform/pages/AccessSection.tsx:63`: `new Date(recovery.expiresAt).toLocaleTimeString('pt-PT', …)`, sem fuso explícito.

A regra 12 pede datas civis e «hoje» no fuso do agregado. Se o navegador estiver noutro fuso, a hora mostrada não é a do agregado. Não verifiquei o fuso do agregado nem as outras formatações de data em `apps/web`.

Recomendação: formatar com o fuso do agregado (o mesmo utilitário das datas civis) e não com o fuso do navegador.

#### WEB-16-13 · baixo · plausível · Preferência de fuso horário pessoal sem efeito descrito

- `packages/i18n/locales/pt-PT/profile.json:24-27` (`timezone`): rótulo «Fuso horário», dica «O calendário usa o fuso do agregado.»
- `profile.json:5` (`form.hint`): «não alteram … o fuso do agregado».

O formulário pessoal tem um fuso que o utilizador pode escolher, mas a dica diz que o calendário usa o do agregado. Não fica claro para que serve o fuso pessoal. Se não servir para nada, é um campo sem efeito; se servir, a dica está errada. Não li o uso do campo no servidor.

Recomendação: decidir se o campo existe e escrever a dica a partir dessa decisão. Se for só informativo, dizê-lo; se não, removê-lo.

##### Verificado sem achado (para não repetir o trabalho)

- JSON válido nos 48 ficheiros de `locales/pt-PT`; sem chaves repetidas dentro de um ficheiro nem entre os `errors-*` (648 chaves, o spread de `index.ts` não tem colisões hoje).
- Todos os 65 ficheiros de `locales/pt-PT` são importados por `src/index.ts`; os ficheiros importados existem (incluindo os que estão fora do lote).
- HTML no catálogo (`<strong>`, `<code>`, `<calendar>`): usado só com `<Trans>` (`LoginPage.tsx:82`, `TransactionsPage.tsx:266`, `DashboardPage.tsx:263`). `apps/web/src/i18n.ts:12` tem `escapeValue: false`, mas sem `dangerouslySetInnerHTML` em `apps/web/src` (pesquisa por grep). Sem achado de injeção com o que foi verificado.
- Sem palavras do português do Brasil («você», «usuário», «deletar», «salvar», «tela») nos ficheiros `errors-*` lidos, `labels.json`, `shell.json`, `login.json`, `profile.json`, `rates.json`, `rules.json` e `transfers.json`. O único termo BR encontrado está em `investments.json`, tratado em WEB-16-06.
- Números de ponto flutuante e cálculo monetário: nenhum nos textos.
- Chaves de acessibilidade (`ariaLabel`, `viewLinesAria`, `ariaLine`, `ariaImportLine`) presentes e com contexto.

##### Pontos de dias anteriores (não verificáveis no lote)

- FIN-29 («Realizado»): o catálogo não tem a chave «Realizado»; `calendar.json` usa «Recebido», «Concluído» e «Pago». A coluna está em código fora do lote; não verifiquei.
- FIN-93 (valor original, ADR-0047): `forms.json:12-14` diz que o valor original é «só para informação»; isto é coerente com o ADR, mas o envio do formulário não está no lote.
- IMP-R01 (pré-visualização relida com erros falsos) e IMP-R04 (prováveis duplicados): só há texto. Os termos de duplicado estão inconsistentes (WEB-16-06); o comportamento não foi verificado.
- Aprovação/rejeição de documentos QR: sem chaves no lote além de `errors-documents.json` (QR_*); a pilha de UI não está no lote.

##### Cobertura

Lido por inteiro (51 de 51, por leitura completa de cada ficheiro com a ferramenta Read; nenhum ficheiro teve partes por ler):

- `main-ro/packages/i18n/locales/pt-PT/errors-benefit-cards.json`: lido por inteiro
- `main-ro/packages/i18n/locales/pt-PT/errors-bills.json`: lido por inteiro
- `main-ro/packages/i18n/locales/pt-PT/errors-budgets.json`: lido por inteiro
- `main-ro/packages/i18n/locales/pt-PT/errors-calendar.json`: lido por inteiro
- `main-ro/packages/i18n/locales/pt-PT/errors-cards.json`: lido por inteiro
- `main-ro/packages/i18n/locales/pt-PT/errors-categorias.json`: lido por inteiro
- `main-ro/packages/i18n/locales/pt-PT/errors-contracts.json`: lido por inteiro
- `main-ro/packages/i18n/locales/pt-PT/errors-documents.json`: lido por inteiro
- `main-ro/packages/i18n/locales/pt-PT/errors-exchange-rates.json`: lido por inteiro
- `main-ro/packages/i18n/locales/pt-PT/errors-health.json`: lido por inteiro
- `main-ro/packages/i18n/locales/pt-PT/errors-http.json`: lido por inteiro
- `main-ro/packages/i18n/locales/pt-PT/errors-import-reasons.json`: lido por inteiro
- `main-ro/packages/i18n/locales/pt-PT/errors-imports.json`: lido por inteiro
- `main-ro/packages/i18n/locales/pt-PT/errors-inbox.json`: lido por inteiro
- `main-ro/packages/i18n/locales/pt-PT/errors-instance.json`: lido por inteiro
- `main-ro/packages/i18n/locales/pt-PT/errors-investments.json`: lido por inteiro
- `main-ro/packages/i18n/locales/pt-PT/errors-ledger.json`: lido por inteiro
- `main-ro/packages/i18n/locales/pt-PT/errors-people.json`: lido por inteiro
- `main-ro/packages/i18n/locales/pt-PT/errors-providers.json`: lido por inteiro
- `main-ro/packages/i18n/locales/pt-PT/errors-recurring.json`: lido por inteiro
- `main-ro/packages/i18n/locales/pt-PT/errors-refunds.json`: lido por inteiro
- `main-ro/packages/i18n/locales/pt-PT/errors-reports.json`: lido por inteiro
- `main-ro/packages/i18n/locales/pt-PT/errors-system.json`: lido por inteiro
- `main-ro/packages/i18n/locales/pt-PT/errors-transactions.json`: lido por inteiro
- `main-ro/packages/i18n/locales/pt-PT/errors-transfers.json`: lido por inteiro
- `main-ro/packages/i18n/locales/pt-PT/errors-validation.json`: lido por inteiro
- `main-ro/packages/i18n/locales/pt-PT/errors-visibility.json`: lido por inteiro
- `main-ro/packages/i18n/locales/pt-PT/errors.json`: lido por inteiro
- `main-ro/packages/i18n/locales/pt-PT/family.json`: lido por inteiro
- `main-ro/packages/i18n/locales/pt-PT/forms.json`: lido por inteiro
- `main-ro/packages/i18n/locales/pt-PT/imports.json`: lido por inteiro
- `main-ro/packages/i18n/locales/pt-PT/inbox.json`: lido por inteiro
- `main-ro/packages/i18n/locales/pt-PT/investments.json`: lido por inteiro
- `main-ro/packages/i18n/locales/pt-PT/labels.json`: lido por inteiro
- `main-ro/packages/i18n/locales/pt-PT/login.json`: lido por inteiro
- `main-ro/packages/i18n/locales/pt-PT/oauth.json`: lido por inteiro
- `main-ro/packages/i18n/locales/pt-PT/profile.json`: lido por inteiro
- `main-ro/packages/i18n/locales/pt-PT/rates.json`: lido por inteiro
- `main-ro/packages/i18n/locales/pt-PT/recurring.json`: lido por inteiro
- `main-ro/packages/i18n/locales/pt-PT/refunds.json`: lido por inteiro
- `main-ro/packages/i18n/locales/pt-PT/report.json`: lido por inteiro
- `main-ro/packages/i18n/locales/pt-PT/reset-password.json`: lido por inteiro
- `main-ro/packages/i18n/locales/pt-PT/rules.json`: lido por inteiro
- `main-ro/packages/i18n/locales/pt-PT/settings.json`: lido por inteiro
- `main-ro/packages/i18n/locales/pt-PT/shell.json`: lido por inteiro
- `main-ro/packages/i18n/locales/pt-PT/transactions.json`: lido por inteiro
- `main-ro/packages/i18n/locales/pt-PT/transfers.json`: lido por inteiro
- `main-ro/packages/i18n/locales/pt-PT/utilities.json`: lido por inteiro
- `main-ro/packages/i18n/package.json`: lido por inteiro
- `main-ro/packages/i18n/src/index.ts`: lido por inteiro
- `main-ro/packages/i18n/tsconfig.json`: lido por inteiro

Total: 51 lidos por inteiro / 51. Não lidos: nenhum.

Ficheiros de contexto fora do lote (só para verificação, não contam como lidos): trechos de `apps/web/src/platform/pages/FamilyPage.tsx`, `AccessSection.tsx`, `modules/finance/pages/ImportPreviewSummary.tsx`, `ImportPage.tsx`, `InboxPage.tsx`, `TransferPairingPage.tsx`, `App.tsx`, `apps/web/src/i18n.ts`, e pesquisas por grep em `apps/` e `packages/`.

