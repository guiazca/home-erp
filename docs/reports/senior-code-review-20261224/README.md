# Revisão sénior do código — dezembro de 2026

Revisão completa do código do Home ERP, pedida pelo proprietário a 24/12/2026 e
dividida por quatro dias. O resultado é um relatório. **Nada é corrigido aqui:**
nenhum código, teste ou configuração foi alterado por esta revisão.

## Estado

| Dia | Data | Área | Estado | Documento |
| --- | --- | --- | --- | --- |
| 1 | 24/12/2026 | Finanças e cálculo monetário; importação | **Feito** | [01-financas-e-importacao.md](01-financas-e-importacao.md) |
| 1b | 24/12/2026 | Finanças e importação: complemento de cobertura (investimentos, ficheiros em falta, schema e migrations, testes e ADR lidos por inteiro) | **Feito** | [01b-financas-e-importacao-complemento.md](01b-financas-e-importacao-complemento.md) |
| 2 | 24/12/2026 | Autenticação, autorização, isolamento entre households, segredos, logs e erros, backup e restauro (inclui `apps/backup-agent`) | **Feito** | [02-autenticacao-isolamento-e-backup.md](02-autenticacao-isolamento-e-backup.md) |
| 3 | 26/12/2026 | `apps/web` e `packages/i18n` | Por fazer | — |
| 4 | 27/12/2026 | Qualidade transversal dos testes e E2E, infraestrutura/CI/Docker/scripts, `apps/mcp-server`, estrutura e arquitetura, consolidação | Por fazer | — |

## Commit revisto

| Dia | `origin/main` |
| --- | --- |
| 1 | `8c52a2562464823aa13803e32012f82124831105` |
| 1b | `8c52a2562464823aa13803e32012f82124831105` (o mesmo do dia 1) |
| 2 | `8c52a2562464823aa13803e32012f82124831105` (o mesmo do dia 1; `origin/main` não avançou durante a leitura) |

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
