# Revisão sénior do código — dezembro de 2026

Revisão completa do código do Home ERP, pedida pelo proprietário a 24/12/2026 e
dividida por quatro dias. O resultado é um relatório. **Nada é corrigido aqui:**
nenhum código, teste ou configuração foi alterado por esta revisão.

## O que já foi corrigido (25/12/2026)

Validado por leitura do código em `origin/main` = `0bdacf49`. Nenhum teste foi executado.
Inclui ainda 10 achados fechados no [#657](https://github.com/guiazca/home-erp/pull/657) e 28 no [#662](https://github.com/guiazca/home-erp/pull/662), esses com testes executados.

| Severidade     |    Total | Fechados | Parciais | Decisão: não alterar | Abertos |
| -------------- | -------: | -------: | -------: | -------------------: | ------: |
| crítico        |        1 |        1 |        0 |                    0 |       0 |
| alto           |       46 |       46 |        0 |                    0 |       0 |
| médio          |      350 |       56 |       16 |                    2 |     276 |
| baixo          |      623 |       54 |       26 |                    2 |     541 |
| sem severidade |       80 |        3 |        4 |                    0 |      73 |
| **Soma**       | **1100** |  **160** |   **46** |                **4** | **890** |

O [00-relatorio.md](00-relatorio.md) tem agora só os achados por fechar, e uma lista dos fechados com o PR de cada um.
Os ficheiros diários e os resumos abaixo ficam como foram escritos: descrevem a revisão, não o estado atual.

## Estado da revisão

| Dia        | Data                    | Área                                                                                                                                                  | Estado                       | Documento                                                                                                                                                                |
| ---------- | ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1          | 24/12/2026              | Finanças e cálculo monetário; importação                                                                                                              | **Feito**                    | [01-financas-e-importacao.md](01-financas-e-importacao.md)                                                                                                               |
| 1b         | 24/12/2026              | Finanças e importação: complemento de cobertura (investimentos, ficheiros em falta, schema e migrations, testes e ADR lidos por inteiro)              | **Feito**                    | [01b-financas-e-importacao-complemento.md](01b-financas-e-importacao-complemento.md)                                                                                     |
| 2          | 24/12/2026              | Autenticação, autorização, isolamento entre households, segredos, logs e erros, backup e restauro (inclui `apps/backup-agent`)                        | **Feito**                    | [02-autenticacao-isolamento-e-backup.md](02-autenticacao-isolamento-e-backup.md)                                                                                         |
| 3          | 24/12/2026              | `apps/web` e `packages/i18n` (sem as specs E2E, que ficam para o dia 4)                                                                               | **Feito**                    | [03-web.md](03-web.md)                                                                                                                                                   |
| 4          | 24/12/2026 (antecipado) | Qualidade transversal dos testes e E2E, infraestrutura/CI/Docker/scripts, `apps/mcp-server`, estrutura e arquitetura, consolidação                    | **Feito**                    | [04-testes-infraestrutura-e-estrutura.md](04-testes-infraestrutura-e-estrutura.md) (análise e achados dos 14 lotes); relatório final: [00-relatorio.md](00-relatorio.md) |
| Incremento | 25/12/2026              | Ficheiros de código que nenhum dia tinha nomeado (126 ficheiros: finanças e importação, `platform/`, `shared/`, `backup-agent`, testes de integração) | **Feito** (45 achados novos) | [05-incremento.md](05-incremento.md); consolidado em [00-relatorio.md](00-relatorio.md)                                                                                  |

## Commit revisto

| Dia | `origin/main`                                                                                                                                                                         |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `8c52a2562464823aa13803e32012f82124831105`                                                                                                                                            |
| 1b  | `8c52a2562464823aa13803e32012f82124831105` (o mesmo do dia 1)                                                                                                                         |
| 2   | `8c52a2562464823aa13803e32012f82124831105` (o mesmo do dia 1; `origin/main` não avançou durante a leitura)                                                                            |
| 3   | `8c52a2562464823aa13803e32012f82124831105` (o mesmo do dia 1; lido numa worktree só de leitura de `origin/main`, porque o branch de documentação está em `33697ae2`, atrás da `main`) |
| 4   | `8c52a2562464823aa13803e32012f82124831105` (o mesmo do dia 1; lido numa worktree só de leitura de `origin/main`)                                                                      |

Cada dia revê a `main` desse dia. Se a `main` avançar entre dias, os achados de dias
anteriores referem-se ao commit indicado na tabela.

## Método

- Dois subagentes por dia, em paralelo, a ler o código numa worktree própria. Recebem
  o código e as regras do projeto, não conclusões.
- A sessão principal relê no código os achados de severidade crítica e alta antes de
  os incluir, e marca cada achado como confirmado ou plausível.
- A suite de testes **não é executada**; a qualidade dos testes é avaliada por leitura.
- Regras de referência: [AGENTS.md](../../../AGENTS.md),
  [padrão de engenharia](../../engineering/01-engineering-standard.md),
  [invariantes de segurança](../../constitution/03-security-invariants.md) e os
  [ADR](../../decisions/).

## Resumo do dia 1

Nenhum achado crítico. Três achados altos:

- **FIN-01** — corrigir uma despesa desfaz em silêncio o pagamento da fatura e a
  ligação à cobrança recorrente (o guard testa uma coluna que já ninguém escreve).
- **IMP-R01** — reler a pré-visualização de um lote OFX/PDF mostra erros falsos em
  linhas válidas (confirmado por leitura, não executado; sem impacto em dinheiro).
- **IMP-R02** — um OFX com várias contas ou extratos é fundido numa só conta.

Mais 28 achados de finanças, 18 de importação e 15 sobre a qualidade dos testes, a
maioria de severidade média ou baixa.

## O que ficou por cobrir no dia 1

- **Investimentos** (`fin/investments/`) não foram lidos.
- Não lidos em finanças: `calendar/events.ts`, `occurrences.ts`, `annual-report.ts`,
  `export-csv.ts` (quase todo), `three-level-audit.ts`, `contract-terms.ts`,
  `lock-in.ts`, `consumption-series.ts`, `benefit-expiry.ts`,
  `benefit-top-up-matching.ts`, `divergence-context.ts`, `qr-fiscal.ts`, fornecedores.
- Lidos só em parte: caixa de entrada, calendário, auditoria de contratos,
  categorização, caixa de documentos.
- O esquema Prisma e as migrations foram vistos por pesquisa dirigida, não linha a linha.
- A maior parte dos testes unitários e de integração foi vista só por título ou excerto.
- Nove ADR da área não foram lidos (lista no documento do dia 1).

A lista completa do que foi lido, lido em parte, não lido e não verificado está na
secção 6 do [documento do dia 1](01-financas-e-importacao.md).

## Resumo do dia 1b

Execução extra de 24/12/2026 para fechar o que o dia 1 deixou por ler. 352 ficheiros (código,
schema, migrations, testes e ADR) em 13 lotes, cada um lido por inteiro por um subagente, no
máximo dois em paralelo. **352 de 352 lidos por inteiro.** Nada foi executado nem alterado.

Nenhum achado crítico. Dois achados altos novos, ambos relidos no código pela sessão principal:

- **FIN-29** — a projeção a doze meses do calendário nunca mostra o que foi pago (`realized`
  sempre zero) e as linhas pagas saem de `planned`, `incoming` e `outgoing`.
- **FIN-30** — aprovar um documento da pilha (QR fiscal) não é atómico: pode ficar a despesa
  lançada com o documento rejeitado.

No total, 212 achados novos: 102 de finanças (FIN-29 a FIN-130, dos quais 12 de schema e
migrations), 1 de investimentos (INV-01), 12 de importação, armazenamento e trabalhos em segundo
plano (IMP-R19 a IMP-R30) e 97 sobre testes (FIN-T08 a FIN-T85, INV-T01, IMP-T09 a IMP-T26). Entre
os médios: cancelar uma transferência emparelhada não tem volta (FIN-31), totais anuais de consumo
que somam moedas diferentes (FIN-36), validade do saldo de benefício calculada ao contrário do
ADR-0039 (FIN-40), o seed apaga todos os agregados de que a conta de demonstração é membro
(FIN-41), 28 `CHECK` que só existem em SQL (FIN-120), e vários testes de isolamento que não
conseguem falhar porque usam um id inexistente (FIN-T20, FIN-T49, FIN-T77).

O complemento corrige ou precisa o dia 1 em FIN-14, FIN-22, FIN-24, IMP-R18 e IMP-T07; nenhum
achado do dia 1 foi contradito. O texto do dia 1 não foi alterado.

## O que ainda ficou por cobrir depois do dia 1b

- Da lista de trabalho de finanças e importação, nada: todos os ficheiros foram lidos por inteiro.
- Os ficheiros que o dia 1 declarou lidos por inteiro não foram relidos de forma sistemática.
- A sessão principal só releu no código FIN-29 a FIN-32 e FIN-41; os restantes achados são
  «confirmado» ou «plausível» pelo subagente que os encontrou.
- Nada foi executado: nenhum achado foi reproduzido.
- As migrations e os testes fora de finanças (autenticação, OAuth, backup, instância, e-mail,
  `price-tracking`, `game-deals`) ficam para os dias 2 e 4; o frontend para o dia 3.

## Pontos passados para os dias seguintes

- **Dia 2:** se escritas por token de API ou MCP ficam registadas na auditoria de
  finanças como `HUMAN` (FIN-16).
- **Dia 3:** como o frontend trata os erros da pré-visualização relida (IMP-R01) e as
  linhas marcadas como prováveis duplicadas (IMP-R04).
- **Dia 4:** se o smoke de isolamento corre em CI; acesso direto de finanças a
  tabelas do núcleo (`household`, `auditEvent`); estilo de specs com mock que
  reimplementam a consulta.
- **Do dia 1b para o dia 2:** `core.audit_events` depende de um enum do esquema `finance` e
  `core.attachments` tem chaves para `finance` (FIN-119); leitura de anexos por finanças sem filtro
  de agregado próprio (FIN-48); `logFailure` regista `error.message` (FIN-46).
- **Do dia 1b para o dia 3:** o ecrã do calendário mostra a coluna «Realizado» que a API nunca
  preenche (FIN-29); o formulário de despesa já envia o valor original, ao contrário do que o
  ADR-0047 diz (FIN-93).
- **Do dia 1b para o dia 4:** `test/integration/http/app.ts` já divergiu de `main.ts` (FIN-T80); a
  guarda da base de testes é opcional por ficheiro (FIN-T82); o ADR-0011 está aceite sem código
  (IMP-R19); o `current-state` ainda diz que não há importação OFX.

## Verificação pós-1b (24/12/2026)

Verificação de leitura, sem execução de testes, contra `origin/main` em `8c52a256`
(o commit revisto indicado acima).

- **Verificado (confirmado por leitura, linhas e nomes conferidos):**
  - **FIN-01** — `transactions.service.ts:1346-1362` (`assertCorrectable`, guard de `billId` em `:1356`), comentário em `:1303-1309`, `releaseCharge` em `:1267`, `bill-settlement.ts:92-95` (`activePayments`), `contract-audit.service.ts:135-170` (`linkPayment`, só cria `billPayment`).
  - **FIN-29** — `calendar.service.ts:96-97` e `:119-127`; `events.ts:79-85`, `:201-202`, `:227-229`, `:279-280`; ADR-0033 linhas 79-80 confirmam o aviso sobre `countsInTotal`.
  - **FIN-30** — `document-inbox.service.ts:118-167` (`approve`, com `createExpense` antes do `updateMany`) e `:170-188` (`reject`, sem transação).
  - **IMP-R01** — `import-preview.ts:418-456` (`rereadErrors`) e `:323-326`; `imports.service.ts:177` (`CONVERTED_MAPPING`), `:265` (`mimeDeclared: 'text/csv'`), `:277` (`format: 'csv'`); `import-reading.ts:99-108`.
  - **IMP-R02** — `ofx-reader.ts:36`, `:74-78` (todos os `STMTTRN`, `CURDEF` e `ACCTID` lidos no ficheiro inteiro); `ACCTID` é documentado como «não comparado com nenhuma conta» (`:29`). Os fixtures OFX de integração têm um só bloco `STMTRS`.
- **Corrigido:** nada. Não encontrei erros de linhas, nomes ou afirmações nos achados verificados, pelo que nenhum texto dos relatórios foi alterado.
- **Ficou por verificar:**
  - O efeito de IMP-R01 no ecrã (`GET /finance/imports/:id/preview`) e a reação do frontend, que o relatório já marca como não visto; continua «não executado».
  - Os achados de finanças e importação que o complemento marca como «plausível», e a lista de 212 achados e as contagens do README (não recontadas).
  - O comportamento exato de `leaf` como primeiro match (não lido em execução; a leitura do regex sugere primeiro match).
  - Nenhuma suite de testes foi executada, por ordem.

## Resumo do dia 2

Autenticação, autorização, isolamento, segredos, logs e erros, backup e restauro (`apps/api/src/platform` e `apps/backup-agent`), com as ADR da área e a constituição. Leitura de 166 ficheiros de código, testes e configuração em seis lotes, cada um lido por inteiro, e 19 ficheiros de documentação (ADR, constituição, padrão de engenharia, skills de revisão e segurança, `AGENTS.md`, estado atual). **Nada foi executado nem alterado.**

Nenhum achado crítico. Quatro altos, todos verificados por leitura pela sessão principal, exceto o último (plausível):

- **L6-01** — o backup manual não passa pela guarda de manutenção que só existe para o agendado; com `--prune`, pode empurrar backups bons para fora da retenção depois de um restauro em `needs_attention`.
- **L6-02** — `maintenance()` do backup-agent trata qualquer erro de leitura como «sem manutenção» (falha aberta).
- **L6-03** — `restore-concurrency.spec.ts` tem dez testes que são `expect(true).toBe(true)` e declaram cobertura de BKP-015 e BKP-021.
- **L4-06** — a guarda da base de testes valida o `hostname` mas ignora a query string; a suíte faz `TRUNCATE` (plausível, comportamento do driver não verificado).

Médios de isolamento e autorização: L2-02 (auditoria de revogação de credencial gravada no household errado), L3-07 (restauro de acesso reativa pertenças revogadas), D-03 e D-04 (OWNER único não garantido; administrador pode assumir o OWNER), D-05 (12 rotas de leitura contra as 8 autorizadas pelo ADR-0034).

Descartado: o alto que o agente de documentação propôs (D-01, «sem `TRUST_PROXY` em produção») está errado: `deploy/compose.prod.yaml:58` define `TRUST_PROXY: loopback,uniquelocal`. Fica um resíduo baixo sobre o valor por omissão.

## O que ficou por cobrir no dia 2

- **Isolamento no resto da API**: os módulos financeiros de domínio (contratos, faturas, cartões, calendário, investimentos, categorização, benefícios, fornecedores, `price-tracking`, `game-deals`) não foram lidos neste dia. O requisito «`household_id` em todas as leituras e escritas da API» não está cumprido por leitura integral.
- **Scripts de backup e restauro** (`deploy/scripts/backup.sh`, `restore-live.sh`, `restore-isolated.sh`, `lib.sh`, `recover.sh`): só consultados por pesquisa; os achados que dependem deles estão marcados como plausíveis.
- **Migrations** de autenticação, OAuth e papéis: não lidas neste dia.
- **Ficheiros de skills referidos** (`skills/home-erp-development/references/classes/seguranca-permissoes.md`, `aprendizagem.md`) e `docs/operations/26-conectores-mcp-remotos.md`: fora da lista.
- **Frontend**: fora deste dia (dia 3).
- **Execução**: nenhuma suite executada; a qualidade dos testes foi avaliada por leitura.
- Os achados baixos L4-07 a L4-15, L5-08 a L5-17 e L6-07 a L6-09 vêm dos relatórios dos subagentes e não foram verificados linha a linha pela sessão principal.

## Verificação pós-2 (24/12/2026)

Verificação de leitura, sem execução de testes, contra `origin/main` em `8c52a256`
(o commit revisto indicado acima; `origin/main` não avançou).

- **Verificado (confirmado por leitura, linhas conferidas):**
  - **L6-01** — `apps/backup-agent/src/jobs.ts:186` (a guarda `trigger === 'schedule' && this.maintenance()` só se aplica ao agendado) e `apps/backup-agent/src/server.ts:95` (`POST /v1/backups` chama `startBackup('manual')` sem guarda). Impacto na retenção: plausível, não reproduzido.
  - **L6-02** — `apps/backup-agent/src/jobs.ts:83-89`: o `catch` devolve `null` para qualquer erro de leitura ou de JSON.
  - **L6-03** — `apps/backup-agent/src/restore-concurrency.spec.ts:27-132`: dez `expect(true).toBe(true); // Placeholder`; o cabeçalho (linhas 4-5) e os `describe` (linhas 13, 14, 51) citam BKP-021 e BKP-015.
  - **L4-06** — `apps/api/test/integration/database-guard.ts:30-37`: a guarda valida `hostname` (loopback) e o nome (`_it`) e não olha para a query string. O ficheiro `database-guard.spec.ts` existe e cobre um anfitrião remoto, mas não a query. Se o driver `pg` aceita `host=` na query e o usa, a ligação sai do loopback: continua **plausível**, porque o comportamento do driver não foi verificado.
- **Corrigido:** nada. Os números de linha, os nomes e as afirmações dos quatro achados altos conferem com `origin/main`, pelo que nenhum texto do relatório `02-autenticacao-isolamento-e-backup.md` foi alterado.
- **Ficou por verificar:**
  - O comportamento do driver `pg` com `host=` na query (L4-06), e a reprodução de L6-01 e L6-02 em execução.
  - Os médios de isolamento e autorização não foram relidos nesta hora (L2-02, L3-07, D-03, D-04, D-05) nem os restantes altos, médios e baixos.
  - Nenhuma suite de testes foi executada, por ordem do plano.

## Resumo do dia 3

Frontend web e i18n de 24/12/2026 (`apps/web/src`, `apps/web` configuração e `packages/i18n`), sem as specs E2E
(dia 4). 426 ficheiros de código, testes, stories, estilos e catálogo em 16 lotes, cada um lido por inteiro por um
subagente, mais 28 documentos de regras lidos por inteiro. **426 de 426 ficheiros lidos por inteiro.** Nada foi
executado nem alterado; nada foi visto no browser.

Nenhum achado crítico. **Dez achados altos**, todos relidos no código pela sessão principal:

- **WEB-02-01** — `lib/format.ts` L66-80: `formatDate` e `formatDateShort` formatam sem `timeZone: 'UTC'`; em fusos a oeste de UTC a data sai um dia antes.
- **WEB-03-01** — `BudgetPage.tsx` L266-267: a edição de limite mantém o valor do mês anterior quando o mês seguinte está em cache; pode gravar o valor errado.
- **WEB-03-02** — `BenefitCardsPage.tsx` L823-989: quota do cartão, validação de saldo e aritmética decimal no cliente, contra AGENTS.md.
- **WEB-04-01** — `CalendarPage.tsx` L153-163: `EventDetail` sem `key`; o estado de remoção, de «Mover» e do movimento ligado passa de um evento para outro.
- **WEB-06-01** — `FiscalObligationsPanel.tsx` L39, L78-81: o estado «Adicionado ao calendário» não depende do ano.
- **WEB-06-02** — `DocumentInboxPage.tsx` L97, L108-112: aprovação de documento envia `EUR` fixo, mesmo com conta noutra moeda.
- **WEB-07-01** — `RatesPage.tsx` L75, `RecurringPage.tsx` L62 e L360, `InvestmentsPage.tsx` L54: falhas de rede ao gravar são engolidas.
- **WEB-08-01** — `TransactionsPage.tsx` L107-114: falha ao criar regra é silenciosa (sem `onError`).
- **WEB-10-01** — `import-confirmation.ts` L33-37: um erro de rede no pedido de estado a meio da confirmação propaga-se em cru; impacto em dinheiro plausível, não reproduzido.
- **WEB-13-01** — `LoginPage.tsx` L91, L99: erros de autenticação e de convite mostram texto do servidor em vez do catálogo.

Médios e baixos: 97 médios e 188 baixos no total (295 achados), incluindo textos fora do catálogo, frases partidas
em fragmentos (WEB-15-01), erros em bruto, falta de estados de carregamento e vazio, e testes que passam sem verificar
o comportamento (WEB-01-03). Detalhe no [documento do dia 3](03-web.md).

## O que ficou por cobrir no dia 3

- As specs E2E de `apps/web/e2e/` ficam para o dia 4 (excluídas do âmbito de hoje).
- A suite de testes não foi executada; a qualidade dos testes foi avaliada por leitura.
- Os achados marcados «plausível» (vários na área de testes de componentes e nos que dependem de código de outro lote) não foram revistos um a um pela sessão principal.
- A cobertura de todas as chaves de i18n contra o seu uso em `apps/web` foi só por grep, não exaustiva.
- A adequação visual e a aparência de `styles.css` e dos componentes não foram avaliadas (sem browser).
- Limitação de método: o controlo de rondas falhou (até quatro subagentes em simultâneo em alguns momentos, em vez de dois); os resultados não dependem disso, mas fica registado no documento.

## Pontos para os dias seguintes

- **Dia 4 (E2E e testes):** as specs E2E de `apps/web/e2e/` (fora de hoje). Confirmar os testes de regressão propostos (fuso, estado de edição, `key` do calendário) contra a estratégia de testes.
- **Dia 4 (estado de ADR):** ADR-0036 aparece como aceite em alguns documentos e como proposto (aceitação pendente) noutro; ADR-0044 com revisão de 23/12 e trabalho por fazer; ADR-0043 diz WCAG 2.1 e o design system diz 2.2; Storybook no CI com indicações contraditórias. A decidir pelo proprietário.
- **Divergências do dia 1b que o dia 3 não confirma:** FIN-29 (o lote 04 verifica que a API preenche `realized` com os movimentos pagos); FIN-93 (o ADR-0047 §2 prevê os campos como opcionais, por isso não é defeito claro).
- **Dias 1 e 2:** IMP-R01 e IMP-R04 não aparecem nos ficheiros do frontend lidos; o efeito no ecrã continua por verificar.

## Verificação pós-3 (24/12/2026)

Verificação de leitura, sem execução de testes, contra `origin/main` em `8c52a256` (o commit revisto; `origin/main` não avançou desde o dia 1). Worktree de leitura própria, fora da árvore principal.

- **Verificado (confirmado por leitura, caminho e linha conferidos em `origin/main`):**
  - **WEB-02-01** — `apps/web/src/lib/format.ts`: `formatDate` e `formatDateShort` criam `Date.UTC(...)` mas formatam sem `timeZone: 'UTC'`, por isso o dia sai um dia antes a oeste de UTC.
  - **WEB-03-01** — `modules/finance/pages/BudgetPage.tsx:266-267` (`storedLimit` e `value` em `useState` sem o mês); `:234` usa `key={line.categoryId}` sem o mês; `:147` chaveia `CurrencySection` só por moeda.
  - **WEB-03-02** — `modules/finance/pages/BenefitCardsPage.tsx:954-963` (`cardShare`, com `return '0'` em `:958`), `:966` (`subtractDecimal`), `:982-989` (`wouldOverdraw`, `overdrawnBalance`).
  - **WEB-04-01** — `modules/finance/pages/CalendarPage.tsx:154-158`: `<EventDetail>` sem `key`; `:328`, `:337` e `:470` guardam estado local.
  - **WEB-06-01** — `FiscalObligationsPanel.tsx:39` (`outcome` indexado só por `o.id`), `:80` (`setDates({})` sem limpar `outcome`).
  - **WEB-06-02** — `DocumentInboxPage.tsx:97` (`useState('EUR')`) e `:108-112` (envia `currency` sem derivar do destino escolhido).
  - **WEB-07-01** — `RatesPage.tsx:75`: o erro só é mostrado se for `ApiError`, sem `onError` na mutação de criação.
  - **WEB-08-01** — `TransactionsPage.tsx:107-114`: `createRule` sem `onError`.
  - **WEB-10-01** — `modules/finance/pages/import-confirmation.ts:33-37`: `fetchStatus` é `await`ado sem `try`, o erro de rede propaga-se em cru. O impacto em dinheiro continua **plausível**, não reproduzido.
  - **WEB-13-01** — `platform/pages/LoginPage.tsx:91` e `:99`: erros de convite e de autenticação mostram `detail ?? title` do servidor.
- **Corrigido:** nada. Os caminhos, as linhas e as afirmações conferidos não exigiram alteração ao `03-web.md`. Pequenas diferenças de linha (1 a 2 linhas em alguns achados, p. ex. `CalendarPage` e `LoginPage`) não alteram o facto descrito e ficam como estão.
- **Ficou por verificar:**
  - Os achados médios e baixos e a contagem de 295 achados (a contagem não foi recontada; há 273 títulos `#### WEB-` e o resto está em listas).
  - O efeito de WEB-02-01 com um fuso real a oeste de UTC, e a reprodução de WEB-03-01 com cache em execução.
  - O aspeto visual e o comportamento no browser (nada foi visto).
  - Nenhuma suite de testes foi executada, por ordem do plano.

## Relatório final

**[00-relatorio.md](00-relatorio.md)** é o documento único e autossuficiente: resumo executivo com os 10 problemas mais importantes,
avaliação por área, padrões recorrentes, estrutura e arquitetura, qualidade dos testes, melhorias ordenadas por benefício/esforço,
cobertura e limitações, os 974 achados por fechar com o texto original, e a lista dos fechados. Os diários, o `04-` e o `05-` são o anexo com os 1100 achados.

## Resumo do dia 4

Testes, E2E, infraestrutura (CI, Docker, Compose, scripts, configuração e dependências), `apps/mcp-server`, estrutura e arquitetura,
e consolidação. 334 ficheiros em 14 lotes, todos lidos por inteiro por subagentes só de leitura. 423 achados: 1 crítico, 26 altos,
147 médios, 249 baixos. Verificados na sessão principal: o crítico e vários altos (ver `04-`, secção «Verificação pela sessão principal»).
Nada foi executado nem alterado.

## Verificação pós-dia 4 (25/12/2026)

Hora de verificação agendada, sobre `origin/main` = `8c52a2562464823aa13803e32012f82124831105` (ainda o commit revisto; não avançou). Lido por `git show`, sem trocar de branch nem executar testes.

**Verificado por leitura (confirmado, com caminho e linha em `origin/main`):**

- **L14-01** (crítico): `scripts/lib/client.mjs:45-46` e as chamadas `check(label, () => …)` em `scripts/test-restore-concurrency.mjs`. A função passa como `expected` e `actual` fica `undefined`, e `JSON.stringify` dos dois é igual, por isso aprova sempre.
- **L6-03** (alto): `apps/backup-agent/src/restore-concurrency.spec.ts` tem 10 `expect(true)`.
- **FIN-29** (alto): `apps/api/src/modules/finance/calendar/events.ts:79-82` marca `PAID` com `countsInTotal: false`, e `projectionRows` ignora essas linhas (`:201`), por isso `realized` fica sempre a zero. Não verifiquei o ponto de chamada de `withTerminalStatusFlags`.
- **IMP-R02** (alto): `apps/api/src/modules/finance/imports/ofx-reader.ts:36` lê todos os `STMTTRN` do ficheiro e `:78` lê `ACCTID` sem o comparar com conta nenhuma.
- **L6-01** (alto): `apps/backup-agent/src/jobs.ts:186` só aplica a guarda de manutenção quando `trigger === 'schedule'`.
- **L6-02** (alto): `apps/backup-agent/src/jobs.ts:83-89`, o `catch` devolve `null`, ou seja, falha aberta.
- **L04** (alto): `apps/api/test/integration/http/remaining-routes-http.itest.ts:244-251` e `:277-279` usam `${RANDOM}` com o cookie de outra casa e esperam 404. Confirmado por leitura.
- **WEB-02-01** (alto): `apps/web/src/lib/format.ts:66-79`, `formatDate` e `formatDateShort` criam a data em UTC e formatam sem `timeZone`.
- **WEB-03-01** (alto): `apps/web/src/modules/finance/pages/BudgetPage.tsx:266-267` inicializa `storedLimit` uma vez, e a linha tem `key={line.categoryId}` (`:234`), sem o mês. Confirmado por leitura; não vi o comportamento no browser.
- **L01-01** (alto): `.github/workflows/release.yml:129`, se a consulta ao registo falhar por erro transitório, o `if` é falso e o passo segue para a publicação.

**Corrigido:** nada. Os factos verificados batem com o texto do relatório, e não encontrei erro factual nos achados verificados. As referências `fin/imports/…` no relatório são abreviaturas de `apps/api/src/modules/finance/imports/…` e estão consistentes no documento; não as alterei.

**Por verificar (ficou por fazer nesta hora):**

- FIN-01 e FIN-30 (altos de finanças): não reli os caminhos (a pesquisa inicial por `expectedChargeId` não devolveu resultados).
- IMP-R01 e os restantes altos de finanças, importação, web e testes, em cerca de 35 dos 45 altos do relatório.
- Nenhum achado foi reproduzido em execução. Não corri a suite de testes, por ordem expressa desta tarefa.
- Worktree: `/Users/guilhermecarvalho/DevFolder/home-erp-wt-review-pos-4`, criada em modo `detached` a partir de `origin/docs/senior-code-review-20261224` (`7e1478b9`), porque o branch já está ativo em `home-erp-review-20261224`.

Nenhum achado nem secção do relatório foi alterado nesta hora; só este bloco foi acrescentado. Não houve merge.

## Por ler (após o incremento de 25/12/2026)

Finanças fora dos guardas (contratos, faturas, cartões, calendário, investimentos, categorização, benefícios, fornecedores, `price-tracking`, `game-deals`), migrations e `.prisma` fora de finanças, `deploy/scripts` de backup e restauro, frontend por completo, specs e testes de integração de finanças e de plataforma, e os ADR 0010, 0012, 0015, 0017, 0023, 0024, 0036, 0039 e 0047. Ver a secção 6 de `00-relatorio.md`.

## Hora de revisão pós-incremento (25/12/2026)

Hora agendada sobre o incremento (`05-incremento.md`, commit `8fad3a6b`), com `origin/main` = `01ef7de2c8a48f613b2138a90f8c6bf1d9750361` (o commit que o incremento revê). Leitura por `git show`, sem trocar de branch nem executar testes.

- **Verificado por leitura (alto, único do incremento):**
  - **INC-21** — confirmado. `apps/api/src/platform/http/nul-byte.middleware.ts:24-25` (`Object.entries` sobre um `Buffer`); `json-depth.middleware.ts:18` (`Object.values`); `apps/api/src/main.ts:30` (parser `raw`, até `MAX_ATTACHMENT_BYTES` = 10 MiB em `attachments/attachment-types.ts:9`) e `:43` (`rejectNulBytes`), por isso o corpo chega como `Buffer` antes da validação; `apps/api/test/integration/http/app.ts:57` instala `rejectNulBytes` e não `rejectExcessiveNesting`; o spec `nul-byte.middleware.spec.ts` não menciona `Buffer`. O impacto em memória e CPU continua **plausível, não medido**.
- **Corrigido (factos do `00-relatorio.md`):** a contagem total dizia 1055 achados, de cinco fontes, e não incluía o incremento, apesar de o próprio relatório o reproduzir. Passou a 1100 (1055 + 45): altos 46 (incluindo INC-21), médios 350, baixos 623, crítico 1 e 80 sem severidade. Acrescentou-se a linha «Incremento 25/12» à tabela da secção 10.1, com a conta de fecho atualizada. Nada mais no relatório foi alterado.
- **Por verificar:** os 44 achados médios e baixos do incremento não foram relidos nesta hora (a tarefa pedia só os de severidade alta). A tabela «Commit revisto» deste README ainda indica `8c52a256` para os dias 1 a 4; o incremento usa `01ef7de2`, indicado no próprio `05-incremento.md`. Não foram executados testes nem a reprodução de INC-21 (consumo de memória e CPU).

Não houve merge, release, tag nem alteração fora de `docs/reports/senior-code-review-20261224/`.
