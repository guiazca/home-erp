# Registo diário do desenvolvimento autónomo

**Função deste ficheiro:** regras e reservas em vigor para a rotina diária, que o
lê em cada execução mas **já não o escreve**. Manter curto. Muda só por PR.

**Objetivo:** módulo financeiro familiar completo, integrado e testado até
**2026-12-31**, para utilização pela família a partir de janeiro de 2027.
Requisitos detalhados: issue #1 do GitHub (`guiazca/home-erp`). Não reler
diariamente; só quando uma tarefa o exigir.

**Autorizações do proprietário (27/11/2026):** a autorização de 03/11 para merge
automático está **revogada**. Sem commits na `main`, incluindo neste ficheiro: tudo
por branch e pull request, com merge só com aprovação do proprietário. A rotina
segue a [missão corretiva](04-rotina-diaria.md) e regista cada correção no corpo do
PR. A 28/11 a missão passou a ser **por pequenas funcionalidades**, em lotes.
Tudo o que está a partir de «Como verificar» é referência ou histórico: **as
filas, prioridades, autorizações e referências a merges que lá estejam não estão em
vigor.**
Sem dados reais, sem operações destrutivas e sem dependências estruturais novas
sem aprovação.

## Robô de issues (14/12/2026) — prevalece sobre tudo abaixo para as suas tarefas

O congelamento funcional foi **levantado** a 14/12/2026. As tarefas do
[robô de issues](25-robo-de-issues.md) seguem a missão e as autorizações desse
documento; as reservas desta página não se lhes aplicam, exceto as branches
abertas de outras sessões. A rotina das 03:00 mantém a sua missão (design system
e Storybook).

## Congelamento funcional (26/11/2026) — levantado a 14/12/2026 (histórico)

Ordem do proprietário ([decisão](../plans/14-congelamento-funcional-1.0.0.md)):
**sem funcionalidades, módulos ou expansão de escopo**. Alvo: 1.0.0 Stable a
31/12/2026.

**Rotina diária:** a missão em vigor é a do
[documento da rotina](04-rotina-diaria.md), só corretiva, por lotes. **Sem trabalho elegível,
termina sem alterações e sem registar nada aqui.** Não altera migrations, não
publica releases e não faz deployment. Uma dúvida de negócio vai para o resumo da
execução ou para o corpo do PR.

## Áreas reservadas (ENG-001, D16, 27/11/2026)

Uma secção de **sessão interativa em curso** prevalece sobre a lista de
elegíveis. Uma frente que precise de um ficheiro da lista retira primeiro o lote;
com um PR da rotina aberto nesse ficheiro, decide-se esse antes.

**Tudo está reservado** para as frentes de remediação, exceto o que a
[lista de elegíveis](../plans/15-plano-de-remediacao-1.0.0.md#rotina) permite: a
rotina diária só altera os ficheiros da linha do lote que escolher e, se
precisar, um ficheiro de teste novo ao lado. Não altera `AGENTS.md`,
`docs/constitution/`, `docs/decisions/` nem `docs/reports/`. Não altera, integra
nem apaga `docs/qa-001-deep-audit` nem `fix/sec-001-throttle-persistence`. A
reserva muda só por PR aprovado.

**Importações: reservadas à sessão principal (28/11).** Defeitos IMP, XIMP e TRC,
`apps/api/src/imports/`, `ImportPage.tsx` e `BenefitImport.tsx`.

**Sessão interativa em curso (PR #160, 04/12/2026):** `apps/web/src/pages/LoginPage.tsx` e `apps/web/src/pages/LoginPage.test.tsx` estão reservados até o PR ser integrado (lotes UI-023 e UI-014 parte, retirados da lista de elegíveis).

**Sessão principal e rotina (28/11):** a sessão principal trabalha nas
funcionalidades maiores; a rotina, nos lotes da lista. Enquanto um lote estiver na
lista, a sessão principal não corrige essa parte nem altera esses ficheiros sem
primeiro retirar o lote. Uma branch aberta no `origin` sobre um ficheiro conta como
trabalho em curso.

## P0 e coordenação com sessões interativas

**P0 (proprietário, 26/11/2026):** contorno do limite de login em produção
(0.2.0/0.3.0). São dois defeitos (cabeçalho falsificado e pedidos em simultâneo),
ambos corrigidos na `main`; a mitigação para a 0.3.0 está em
[20](20-mitigacao-login-0.3.0.md) e aplicá-la é do proprietário. A auditoria
QA-001 mostrou que a versão anterior dessa mitigação se contornava (BKP-005, corrigida a 28/11; voltar a aplicá-la é do proprietário). **Sem
release nem deployment sem autorização.**

**Em espera por ordem do proprietário:** os incrementos 2–5 de investimentos.

**Rotina diária:** continua ativa, sem autorização de merge.

1. `git pull --ff-only` antes de começar. Se o push for recusado, não forces:
   termina.
2. Respeita as áreas reservadas acima e na secção «Sessão interativa em curso»,
   quando existir. Se a tua tarefa precisar delas, escolhe outra.
3. Antes do push, corre também `pnpm secret-scan` (**depois** de `git add`) e
   `pnpm test:release`: o [CI](../../.github/workflows/ci.yml) corre-os na `main`.

**Sessões interativas:** uma reserva publica-se ou retira-se **por PR**. Reserva só
o que está a mexer, módulo a módulo. Até o PR ser integrado, os PR abertos contam
como trabalho em curso.

## Como verificar

> **A partir daqui é referência e histórico.** Nada abaixo dá instruções,
> prioridades ou autorizações em vigor, salvo os comandos de verificação.

```
pnpm install --frozen-lockfile && pnpm db:generate
pnpm lint && pnpm typecheck && pnpm test      # sem base de dados
pnpm test:release && pnpm secret-scan         # secret scan depois de git add
pnpm smoke:isolation                          # base vazia e descartável; obrigatório ao criar rotas
pnpm smoke                                    # exige PostgreSQL em Docker; só localmente
```

## Estado resumido

**Existe e está verificado** (detalhe em [01-current-state.md](01-current-state.md)):
autenticação e sessões; isolamento por household; contas multimoeda; categorias
hierárquicas; receitas, despesas e transferências; cartões, ciclos e faturas;
parcelas; recorrências com cobranças esperadas; faturas de consumo com leituras
e decomposição de variação; divergências; Financial Inbox; dashboard;
importação CSV com pré-visualização e deduplicação (API e ecrã); relatório mensal e anual consolidados (API); orçamentos com
coluna de comprometido (API e ecrã); lint com regras de fronteira.

**Acrescentado a 26/11:** cartões alimentação ([15](15-cartoes-alimentacao.md)); contratos e auditoria ([16](16-contratos-e-auditoria.md)); pessoas, perfil e convites ([ADR-0018](../decisions/ADR-0018-people-holders-and-invites.md)); calendário ([17](17-calendario-financeiro.md)); biblioteca de componentes (`apps/web/src/ui`); atualização e rollback ([18](18-atualizacao-e-rollback.md)).

**Não existe:** permissões por titular; importação OFX/PDF; conciliação geral de importados; documentos originais anexos; alertas com pergunta ao utilizador; gráficos.

**CI:** [`ci.yml`](../../.github/workflows/ci.yml) corre em pull requests e na `main`; o de release continua separado.

**Reembolsos (26/11):** implementados e integrados ([19](19-reembolsos.md)).

**Testes (26/11):** 422 API, 77 web, 88 backup-agent; 195 de integração PostgreSQL (`pnpm --filter @home-erp/api test:integration`, base `*_it`); 16 conjuntos de smoke (`pnpm smoke`; o de pessoas exige base acabada de criar); `pnpm test:e2e` ([guia](../../scripts/e2e/README.md)). O secret scan só analisa ficheiros já no git: correr **depois** de `git add`.

## Autorização excecional de maior esforço — 20 e 21/11/2026

**Pedido expresso do proprietário (20/11):** nestes dois dias, o agente pode usar substancialmente mais tempo e tokens do que o habitual, até cerca de **5 horas por execução**, se os limites reais da plataforma o permitirem. O proprietário indicou aproximadamente 57% de quota restante; **isto não é quota verificada pelo agente nem autorização para gastar sem critério**. Não é necessário esgotar o limite: parar quando o trabalho útil estiver concluído, perante bloqueios, ou quando os testes falharem sem solução segura. **Esta exceção termina após 21/11/2026; não altera a rotina permanente.**

**Exceção temporária à regra de uma microtarefa/dia:** executar várias fatias completas e testáveis por sessão, preferindo (1) integração do Banco do Brasil e Bradesco no ecrã de importação, validação de saldos e testes com fixtures totalmente sintéticas; (2) fluxo ponta-a-ponta da importação, confirmação, conciliação e relatório mensal; (3) seletor por pessoa no relatório; (4) preparação de smoke test com PostgreSQL e estratégia de backup/restore. Priorizar utilidade em janeiro de 2027 sobre funcionalidades avançadas. Trabalhar em incrementos pequenos, com lint/typecheck/testes, commits rastreáveis e merge na main apenas após verificações verdes. Não inventar resultados de testes de integração ou execução em Docker. Não adicionar dados bancários reais ao GitHub, nem fazer operações destrutivas. Se a execução de 20/11 já tiver ocorrido quando esta nota for lida, **não assumir que houve uma segunda execução nesse dia**: aplicar o esforço extra na próxima execução disponível, sem criar uma agenda nova nem alterar o horário automaticamente.

## Pedido de sessões adicionais — 20 e 21/11/2026

**Pedido explícito do proprietário em 20/11 à noite:** além da execução diária habitual, realizar **mais uma sessão em 20/11** e **duas sessões em 21/11**, com esforço maior, dentro dos limites efetivamente disponíveis do Claude Code. Captura de ecrã do utilizador: Session (5hr) 1%, Weekly (7 day) 57%, Weekly Fable 17%; percentagens de uso apresentadas pela interface, **não uma garantia de tempo/tokens disponíveis para qualquer modelo**. A quota semanal reinicia em 22/11 às 18:59 conforme captura; a sessão reinicia às 23:59. Atenção: o painel mostra *utilização*, não saldo restante — 57% semanal é quota usada, não 57% restante.

**Importante — este ficheiro NÃO agenda nem inicia execuções:** o operador/serviço que invoca Claude Code tem de criar/disparar as sessões extra na plataforma onde o agente roda. Não declarar que estão agendadas até haver confirmação de configuração. Caso não seja possível iniciar a sessão extra de hoje, não inventar execução retroativa. Para cada sessão, trabalhar até ~5h apenas se útil e permitido, com tarefas incrementais, testes e paragem segura. Prioridades: parsers BB/Bradesco e interface, validação de saldos, fluxo ponta a ponta, relatório por pessoa, testes e backup. Manter commits isolados e não sacrificar qualidade para consumir quota.

## Decisão do proprietário — relatórios multimoeda (20/11/2026)

**Decisão após execução local intensiva:** o relatório mensal deve apresentar **totais separados por moeda original (EUR e BRL)** mesmo quando não há câmbio. Não somar moedas diferentes. A consolidação em EUR é **adicional**, só quando existir taxa de câmbio explícita, identificada por data/fonte e política de conversão; não inventar taxas nem apresentar total parcial como total completo. Indicar claramente valores não convertidos. Uma taxa efetiva de transferência internacional não deve ser aplicada automaticamente a despesas não relacionadas. Preferir implementação incremental: (1) API e ecrã com receitas/despesas/saldos por moeda, por categoria quando possível, testes; (2) modelo de taxas manuais auditáveis e consolidação convertida, com tratamento explícito de ausência de taxa. Preservar exclusão de transferências próprias, pagamentos de cartão e estornos das despesas.

**Relatório da sessão local recebido:** alterações de importação BB/Bradesco e smoke test PostgreSQL foram concluídos localmente com 209 testes unitários e 14/14 verificações de importação, mas commits `4a38db0`, `b58635c`, `6ec9252` estão **apenas na main local, três commits à frente de origin; ainda não houve push**. Não assumir que o agente remoto já os vê. Antes de trabalho remoto sobre estes ficheiros, sincronizar com segurança; evitar sobrescrever branches ou perder alterações. Os testes reportados não incluem verificação visual nem extratos reais.

## Entrega obrigatória de pacote Docker — 20/12/2026

**Decisão do proprietário (20/11):** entregar até **20/12/2026** um **pacote Docker de produção instalável e testado** para servidor doméstico Debian 13 linux/amd64; não apenas Dockerfiles. Antecipar trabalho em dezembro, em paralelo com MVP financeiro, e reservar 21–31/12 para instalação, validação e correções. Esta decisão substitui a regra antiga de dockerização apenas após todas as tarefas I.

**Aceitação:** Compose com web/API/PostgreSQL, DB sem porta externa, volumes persistentes para DB e documentos, healthchecks, ordem de arranque; Dockerfiles multi-stage compatíveis com CPU X99 sem AVX-512; frontend estático com proxy da API; .env.example e geração segura de segredos; Prisma migrate deploy sem reset; backups e restauro de DB + ficheiros testados em ambiente isolado; guia de instalação, atualização, rollback, logs e portas. Após configuração, arranque com `docker compose up -d --build` sem pnpm/Node no servidor. Smoke test real em Docker de login, importação CSV e relatório com dados sintéticos; não declarar pronto sem testes. Não publicar dados bancários reais ou segredos. O proprietário instala no servidor; o agente prepara e testa o pacote.

## Integração Docker com OnPromise / Infisical — decisão de arquitetura (20/11/2026)

O proprietário já possui homelab Proxmox/OnPromise e Infisical para gestão de segredos. No histórico OnPromise foi documentado o padrão **Infisical Agent dedicado → ficheiro .env root:root 0600 fora do Git → Docker Compose env_file**, com diretório em /srv/homelab/secrets/, agente com identidade de privilégio mínimo e serviços na rede Docker `proxy` quando necessário. **Adaptar ao Home ERP**, sem presumir que caminhos, domínios, redes ou agentes estejam ativos na máquina de destino: confirmar a configuração real antes da entrega.

Para o pacote de 20/12: fornecer Dockerfiles multi-stage de web/API e Compose de produção, mais integração **opcional** com o Infisical existente via identidade/agent específicos do Home ERP e ficheiro dedicado `/srv/homelab/secrets/home-erp/.env` (permissões restritas); documentar bootstrap e recuperação quando Infisical estiver indisponível. Segredos do próprio Infisical nunca são guardados no Infisical. API e PostgreSQL recebem apenas variáveis necessárias, frontend nunca recebe segredos, DB sem porta pública, não partilhar credenciais de outros serviços. Considerar rede proxy existente para acesso web, mas não assumir domínio/TLS já configurados. Nunca copiar valores secretos para logs, repositório, imagens ou comandos. **O utilizador quer um pacote completo, não apenas um Dockerfile.** Não alterar stacks existentes OnPromise sem autorização explícita.

## Release Management & Distribution — ordem do proprietário (24/11/2026)

Implementado numa só sessão a pedido expresso do proprietário, fora da sequência de Gates (registado no roadmap e no [ADR-0016](../decisions/ADR-0016-release-management.md)). Contrato para o OnPromise em [14](14-contrato-releases.md). Só consulta; **sem atualização automática, sem acesso ao OnPromise/Proxmox/produção, sem publicação**. Ciclo Development validado de ponta a ponta no mesmo dia (ver [14](14-contrato-releases.md)). Pendente do proprietário: token GitHub só de leitura para o OnPromise; primeira release Beta/Stable (requer autorização).

## Regra de alternância

Tarefas de **mapeamento/pesquisa** (A1, E1, pesquisa de formatos) e de
**implementação** alternam: depois de um dia de mapeamento, o dia seguinte
implementa; nunca dois dias seguidos só de pesquisa. O resultado do
mapeamento fica em 10 linhas na própria tarefa, para a implementação do dia
seguinte não ter de reler código.

## Backlog (suspenso pelo congelamento funcional)

**Nenhuma tarefa desta secção se executa**, mesmo que esteja por concluir. Fica
como registo.

### A — Titularidade e consolidação do casal
Modelo de uso: **a importação é separada por conta** (cada um importa o seu extrato); **o relatório é um só**, consolidado.
Situação real (2026-11-03): o casal tem **contas separadas**, cada pessoa com a sua; não há conta conjunta por agora. Cada conta tem um titular; o titular nulo (conta conjunta) fica suportado no modelo, mas não é o caso principal. O que mais importa: o total consolidado por categoria, independentemente de quem pagou. Gastos por pessoa são secundários e derivam do titular da conta. Reembolsos e transferências entre as contas de ambos não contam como despesa. Pressuposto até o proprietário dizer o contrário: ambos veem todas as contas do household; a vista por pessoa é um filtro, não uma restrição de acesso.
- [x] A1. (concluída 2026-11-04) Mapeamento do `schema.prisma`, resultado:
  1. `Household`: `baseCurrency` (moeda de consolidação, por omissão EUR), timezone, locale; relações para contas, transações, categorias, memberships, etc.
  2. `HouseholdMembership`: `householdId`, `userId`, `role` (string livre, por omissão OWNER); único por (household, user). É a única noção de «pessoa» no household.
  3. `FinancialAccount`: **não tem titular**. Tem `householdId`, `kind`, `type`, `currency`, `status`, `openingBalance`, `institutionId`. A2 acrescenta `ownerMembershipId` opcional + relação a `HouseholdMembership`.
  4. `Transaction`: `householdId`, `kind` (EXPENSE, INCOME, TRANSFER, CARD_PAYMENT, ADJUSTMENT, OPENING_BALANCE), `status`, `date`, `merchantId`, `provenance`; **sem** pagador, beneficiário nem pessoal/familiar.
  5. Montantes e conta vivem em `Posting` (`accountId`, `categoryId`, `amount` Decimal(20,6), `currency`, `baseAmount` opcional na moeda do household). A categoria está no posting, não na transação.
  6. Já excluídos por tipo: TRANSFER e CARD_PAYMENT «nunca receita nem despesa» (comentário no enum); isto sustenta A4 sem dupla contagem, sendo a lacuna só o emparelhamento de transferências importadas (A3b).
  7. Consequência para A4: «quem pagou» = titular da conta do posting (A2); consolidar com `baseAmount` quando existir, senão `amount` só se `currency` = `baseCurrency`.
  8. Não existe campo de pessoal/familiar nem pagador; A3 continua opcional.
- [x] A2. (concluída 2026-11-05) Titularidade da conta: `ownerMembershipId` opcional (nulo = conjunta); migration `20261105090000_account_owner` (escrita à mão, **não aplicada**); validação no serviço (membro tem de ser do mesmo household); teste de isolamento. Exposto em `POST/PATCH /accounts` e na listagem.
- [ ] A3. (opcional, baixa prioridade) Campos `paidByMembershipId` e `scope` (`PERSONAL` | `FAMILY`) nas transações. Só fazer depois de A4 e A5, e só se o proprietário sentir falta. Por omissão, «quem pagou» é o titular da conta (A2), sem campo novo.
- [ ] A4. (fatia 1 concluída 2026-11-06: `GET /reports/monthly` com receitas, despesas, líquido, despesas por categoria e por pessoa, sem dupla contagem, `reports/consolidated-report.ts`; fatia 2 concluída 2026-11-07: `GET /reports/balances` com saldo por conta, património na moeda base e contagem de candidatos a transferência por emparelhar, `reports/balances.ts`; fatia 3 concluída 2026-11-10: estornos explícitos (`refunds`) e fluxo diário com líquido acumulado (`dailyFlow`) no relatório mensal; **A4 concluída**) **Relatório consolidado (prioridade máxima do proprietário).** Endpoint mensal por household com: receitas e despesas totais; despesas por categoria; a **vista principal é por categoria, somando as contas de todos**: a luz é luz, pague quem pagar; como vista secundária, despesas por pessoa, derivadas do titular da conta (A2), sem campos novos; saldo e património somados das contas de ambos; fluxo do mês. Sem dupla contagem: transferências entre contas próprias, pagamentos de cartão e estornos não entram como despesa. Cenários de teste: a mesma categoria paga por um mês por um e no mês seguinte pelo outro (o total da categoria é igual, independentemente de quem pagou); reembolso entre cônjuges tratado como transferência entre contas próprias; pagamento de cartão e estorno; transferência entre as contas do casal; o total consolidado é igual à soma das partes por pessoa. O relatório mostra, de forma discreta, o número de movimentos candidatos a transferência ainda por emparelhar, porque afetam receitas e despesas (não o saldo total).
- [ ] A5. (fatia 1 concluída 2026-11-17: `GET /transactions?ownerMembershipId=` filtra por titular da conta, só como filtro de vista; fatia 2 concluída 2026-11-18: ecrã `/relatorio` com escolha de mês, resumo, categorias, vista por pessoa e fluxo diário; falta seletor de pessoa e vista no dashboard) Ecrã do relatório consolidado (mensal, com escolha de mês) e filtro por pessoa: filtro por pessoa nas transações e vista consolidada/por pessoa no dashboard.
- [ ] A6. (fatia 1 concluída 2026-11-14: `GET /reports/annual?year=` com totais por mês, acumulado do ano, por categoria e ano anterior, `reports/annual-report.ts`; fatia 2 concluída 2026-11-22: `GET /reports/export/annual?year=` devolve CSV com meses e categorias na moeda base, `buildAnnualCsv`; **A6 concluída**, falta só o botão no ecrã, ver I1) Relatório consolidado anual: totais por mês e por categoria, acumulado do ano, comparação com o mesmo mês do ano anterior quando existir histórico; exportável (CSV) quando I1 existir.
- [x] A3b. (concluída 2026-11-20: `GET /transfers/candidates` e `POST /transfers/pair`, ecrã `/conciliacao`, incl. BRL/EUR; comissões ficam na taxa efetiva implícita) (baixa prioridade; decisão do proprietário em 2026-11-03: transferências entre os dois são raras e o saldo total não muda) **Emparelhar transferências entre contas do casal vindas de importações separadas.** Cada pessoa importa o extrato da sua conta (importação por conta, relatório único). Uma transferência de um para o outro aparece como débito num extrato e crédito no outro, e sem emparelhamento contaria como despesa e como receita no consolidado. Regra: na pré-visualização e depois da importação, propor emparelhar um débito e um crédito em contas diferentes do mesmo household com o mesmo montante, sinais opostos e datas a menos de 3 dias; **a ligação só se faz com confirmação humana** e passa a ser uma transferência (não entra em despesas nem receitas). Mesmo critério para reembolsos entre os dois. Testes: par claro, dois candidatos ambíguos (pede escolha), montante igual em household diferente (nunca emparelha), isolamento por household.

### B — Importação de extratos
O banco do proprietário exporta **CSV e PDF**, não OFX. O CSV é o caminho principal; o OFX (B1, B2) passa a baixa prioridade e só se faz quando o resto da fila o permitir.
- [ ] B0. (fatia 1 concluída 2026-11-08: `millennium-bcp.ts` localiza o cabeçalho, lê metadados e dá o mapeamento por omissão; fatia 2 concluída 2026-11-09: `checkStatement` avisa se a moeda difere ou se a soma dos movimentos não bate com o saldo, devolvido em `warnings` na pré-visualização; fatia 3 concluída 2026-11-11: ecrã deteta o cabeçalho Millennium, aplica o mapeamento por omissão e mostra os `warnings`; **B0 concluída**) Suportar o extrato Millennium BCP. Estrutura observada num exemplo do proprietário (2026-11-03; nada do conteúdo real foi copiado para o repositório): cerca de 11 linhas de metadados antes da tabela (título, conta, rede, moeda base, quatro saldos, período «Data de/até», linha em branco); cabeçalho `Data lançamento | Data valor | Descrição | Montante | Tipo | Saldo`; datas `dd-mm-aaaa`; montante com ponto decimal e sinal negativo para débitos (`-3.29`); `Tipo` = Débito/Crédito; `Saldo` por linha. **Lacuna do parser atual:** `toRows` assume o cabeçalho na primeira linha, por isso falha com o bloco de metadados. Fatia 1: localizar a linha de cabeçalho (primeira linha que contenha «Data lançamento» e «Montante»), ler o período e a moeda dos metadados, ignorar o resto acima; mapeamento por omissão para este banco; fixture **inventada** (nunca copiar números de conta nem descrições reais); testes. Fatia 2: usar o saldo da última linha para validar a soma dos movimentos. **Confirmado em 2026-11-03:** o ficheiro descarregado é CSV (`MOVS_0_AAAA.csv`), separador `;`, 12 linhas antes do cabeçalho (a 12.ª em branco), cabeçalho na linha 13, metadados no formato `Rótulo:;valor`. Não é preciso nenhuma dependência nova. O agente nunca lê o ficheiro real do proprietário; usa só esta descrição e fixtures inventadas.
- [ ] B1. (baixa prioridade) Parser OFX (SGML 1.x e XML 2.x) puro, sem dependências, em `apps/api/src/imports/ofx-parser.ts`, com a mesma forma de saída do `csv-parser.ts`; testes com ficheiros sintéticos.
- [ ] B2. (baixa prioridade) Ligar OFX ao fluxo preview/confirm existente (deteção por extensão e conteúdo); teste.
- [ ] B3. (fatia 1 concluída 2026-11-12: `reconciliation.ts` escolhe o candidato mais próximo (±2 dias) e a pré-visualização devolve `linkCandidate` com `ambiguous`; fatia 2 concluída 2026-11-13: `confirm` aceita `linkToTransactionId` em vez de `categoryId` e liga sem criar lançamento nem alterar valores; falta só o ecrã, em B5) Conciliação: na pré-visualização, procurar lançamento existente equivalente (mesma conta, mesmo montante, data ± 2 dias) e propor «ligar» em vez de «criar»; testes.
- [ ] B4. (fatia 1 concluída 2026-11-15: `StoragePort` + `FilesystemStorage` em `apps/api/src/storage/` e `createBatch` guarda o original, cria `FileObject` com SHA-256 e liga `ImportBatch.fileId`; sem migration, o schema já tinha os modelos; fatia 2 concluída 2026-11-19: aviso na pré-visualização quando o mesmo SHA-256 já foi importado para a conta; falta só o MIME detetado) Preservar o ficheiro original: hash SHA-256 e armazenamento pelo adaptador de ficheiros (ADR-0010), isolado por household; migration; testes.
- [ ] B5. Ecrã de importação: OFX e ação «ligar a existente».

### B-BR — Extratos brasileiros (prioridade para 01/01/2027)
Decisão do proprietário (2026-11-15): além do Millennium BCP (Portugal), **Banco do Brasil e Bradesco** são indispensáveis para começar a controlar as finanças familiares em janeiro de 2027. Importação por conta, mantendo BRL como moeda original e consolidação familiar em EUR somente com taxa de câmbio explícita/justificável; nunca somar BRL e EUR diretamente.
**Amostra de layout do Banco do Brasil confirmada pelo proprietário em 2026-11-19:** CSV com cabeçalho `Data,Lançamento,Detalhes,Nº documento,Valor,Tipo Lançamento` (texto fornecido com mojibake, p.ex. `LanÁamento`, `N∞ documento`, `SaÌda`). Datas `dd/mm/aaaa`; BRL com milhares `.` e decimais `,`; montantes negativos e positivos; tipo `Entrada`/`Saída`; ignorar como movimentos `Saldo Anterior`, `Saldo do dia`, `S A L D O` (usar saldos para validação). Conservar referência documental e detalhes para conciliação; TED/Pix repetidos com mesmo valor mas datas/referências diferentes não são duplicados. Não incluir dados reais de contrapartes, documentos, saldos ou valores da amostra no repositório. Criar fixtures inteiramente sintéticas. Este layout é do Banco do Brasil; ainda falta exemplo do Bradesco. Implementar mapeamento BB com fixtures inteiramente sintéticas.

**Amostra de layout Bradesco confirmada pelo proprietário em 2026-11-19:** CSV delimitado por `;`, primeira linha informativa `Extrato de: Ag: ... | Conta: ...` (não é cabeçalho nem movimento); cabeçalho de movimentos `Data;Histórico;Docto.;Crédito (R$);Débito (R$);Saldo (R$)`; datas `dd/mm/aaaa`, decimal `,`, milhares `.`, créditos e débitos em colunas separadas, débitos positivos convertidos em saída negativa, saldo usado para conferência. Ignorar linhas `;;;;;`, rodapé `Os dados acima têm como base ...`, secção `Lançamentos periódicos` e seu segundo cabeçalho, `Não há lançamentos disponíveis`, e `Total` (não importar como movimentos). Cabeçalho de movimentos pode ter menos colunas do que linhas vazias ou secções de rodapé; parser deve localizar e delimitar a tabela correta. Não copiar números de agência, conta, documentos ou valores reais para o repositório; criar fixtures sintéticas. **BR1: layouts de Banco do Brasil e Bradesco agora fornecidos; falta implementar e validar parsers específicos.**

- [ ] BR1. (2026-11-16: o parser genérico já cobre vírgula decimal, milhares com ponto, dd/mm/aaaa, colunas débito/crédito e BRL, provado em `brazil-csv.spec.ts` com fixtures inventadas; falta só o layout real de cada banco, que exige exemplos anonimizados do proprietário) Mapear formatos de exportação realmente disponíveis no Banco do Brasil e no Bradesco (CSV, OFX, XLSX, PDF, conforme canal e tipo de conta). Não presumir layout; obter confirmação ou exemplos anonimizados antes de implementar parser específico. Não copiar dados bancários reais para o repositório.
- [ ] BR2. (fatia 1 concluída 2026-11-20: `brazil-banks.ts` com deteção/parsers BB e Bradesco ligados ao preview; fatia 2 concluída 2026-11-20: validação de saldos BB/Bradesco e deteção no ecrã; falta só testar com extratos reais) Implementar importação para ambos os bancos pelo formato viável, reutilizando preview, deduplicação, conciliação e confirmação; testes com fixtures sintéticas de datas, separadores, sinais, vírgula decimal, acentos e BRL.
- [x] BR3. (concluída 2026-11-20 no âmbito do ecrã, câmbio e validação; falta só testar com extratos reais) (parcial 2026-11-20: o ecrã reconhece BB/Bradesco, salta o mapeamento, deixa escolher a conta e avisa se não for BRL; consolidação BRL+EUR feita em 2026-11-20 (2.ª sessão): totais por moeda e conversão com taxa manual explícita) Disponibilizar seleção/mapeamento no ecrã, validar extratos de ambos e testar a coexistência de contas BRL e EUR, sem dupla contagem. Incluir no teste de aceitação antes de 01/01/2027.
Priorizar BR1–BR3 frente a OFX genérico, PDF avançado e funcionalidades não essenciais para o arranque, sem interromper correções críticas e segurança.

### C — Categorização
- [x] C1. (concluída 2026-11-20: regras com CRUD e isolamento, ver `categorization/`) Verificar o que o motor de regras já lê e expor CRUD de regras na API; testes de isolamento.
- [x] C2. (concluída 2026-11-20: correção com proposta de regra confirmada pelo humano) Aprendizagem por correção: ao recategorizar uma transação importada, propor regra (descritivo contém/prefixo) para confirmação humana; testes.
- [x] C3. (concluída 2026-11-20: as categorias por omissão já existiam no registo do household) Categorias por omissão: supermercado, farmácia, eletricidade, água, gás, telecomunicações, ginásio, seguros, restaurantes, transportes, saúde, educação, lazer, viagens.
- [x] C4. (concluída 2026-11-20: ecrã `/regras` e correção inline em `/transacoes`) Ecrã de regras e correção inline.

### D — Contratos e trilha contrato → fatura → banco
- [x] D1. (concluída 2026-11-26, [16](16-contratos-e-auditoria.md); fatia 1 concluída 2026-11-26: `contracts/` com `GET/POST/PATCH /contracts` sobre o modelo `Contract` já existente, sem migration, com isolamento e auditoria; falta fatia 2: categoria, fixo/variável, descontos com validade, tolerância, o que exige migration; e CRUD de fornecedores, que ainda não existe) Modelo `Contract` (fornecedor, serviço, categoria, valor esperado, fixo/variável, periodicidade, vigência, fidelização, descontos com validade, tolerância); migration; CRUD; testes de isolamento.
- [x] D2. (concluída 2026-11-26: faturas e recorrências escolhem o contrato no ecrã) Ligação contrato ↔ recorrência existente e contrato ↔ fatura de consumo.
- [ ] D3. (2026-11-26: 1:N, parcial e agregado — um débito por várias faturas — concluídos, com ligação manual; **falta** sugerir candidatos) Correspondência fatura ↔ movimento bancário (1:N, parcial, agregado); testes.
- [x] D4. (concluída 2026-11-26) Divergência contrato × fatura × banco com esperado, faturado, debitado e diferença; cenário de teste €39,90 contratado vs €49,90 debitado.
- [x] D5. (concluída 2026-11-26) Ecrã de contratos.

### E — Alertas com pergunta ao utilizador
- [ ] E1. Mapear, só leitura, que tipos a Inbox já cobre face a: duplicado, não identificado, em falta, acima do esperado, aumento, desconto expirado, recorrente desconhecido. 10 linhas aqui.
- [ ] E2. Explicação do utilizador: motivo enumerado (alteração contratual, consumo maior, cobrança indevida, acerto de período, despesa excecional, não sei) + texto livre + estado + evidências; auditoria; nunca alterar valores originais; testes.
- [ ] E3. Anti-ruído: severidade, tolerância configurável, snooze, agrupamento, não reabrir sem facto novo.
- [ ] E4. Ecrã Inbox: pergunta «qual o motivo?» com opções.

### F — Histórico de consumo
- [ ] F1. Agregação mensal e anual por serviço (kWh, m³, €, €/unidade, impostos) normalizada por dias; endpoint; testes.
- [ ] F2. Comparativo de períodos equivalentes e resposta explícita «não é possível concluir».
- [ ] F3. Gráficos no frontend.

### G — Documentos PDF
- [ ] G1. Extração de texto de PDF digital. Exige biblioteca nova: registar em dúvidas e esperar autorização. Definir estados de extração; nunca inventar valores.
- [ ] G2. Extração de campos de fatura com nível de confiança e revisão humana.
- [ ] G3. OCR para digitalizados (depois de G1 e G2).

### H — Planeamento
- [ ] H1. Despesas fixas vs variáveis no orçamento; previsão de pagamentos do mês; orçamento vs real por pessoa e categoria.
- [ ] H2. Oportunidades de poupança com regras simples e explicáveis.

### I — Prontidão para 2027
- [ ] I1. (fatia 1 concluída 2026-11-21: `GET /reports/export/transactions?month=` devolve CSV por posting, com montantes em string e proteção contra injeção de fórmulas, `reports/export-csv.ts`; fatia 2 em 2026-11-22: exportação CSV anual; fatia 3 em 2026-11-23: `GET /reports/export/transactions.json` com os mesmos filtros; botão de exportação anual no ecrã em 2026-11-24, o das transações já existia; **I1 concluída**)
  Exportação CSV/JSON por household.
- [ ] I2. Listar no guia, em 10 linhas, o que o proprietário tem de guardar (dump da base com `pg_dump` e volume dos ficheiros) e como restaurar. O agente não implementa nem agenda backups.
- [x] I3. (concluída 2026-11-25: `reports/acceptance-month.spec.ts`, mês sintético com receitas, despesas, estorno, transferência, pagamento de cartão, cancelado e BRL; totais batem com a soma das partes; só nível função pura, sem PostgreSQL) Teste de aceitação com um mês sintético completo da família, incluindo a conferência do relatório consolidado: cada total tem de bater com a soma das partes.

### J — Pacote Docker de produção (entrega obrigatória até 20/12/2026; começar antes, em paralelo com I)
Destino: home server Debian 13 (Trixie), x86_64, CPU da plataforma X99 (Haswell-E/Broadwell-E ou Xeon E5 v3/v4: tem AVX2, não tem AVX-512), na rede local. O proprietário instala e corre o Docker; o agente só escreve e revê os ficheiros e o guia. Imagens linux/amd64 (multi-arquitetura é opcional e não é necessário). Usar imagens base Debian ou slim em vez de Alpine, para coincidir com o servidor; não usar imagens que exijam AVX-512.
- [ ] J1. Dockerfile da API: multi-stage, `pnpm install --frozen-lockfile`, `prisma generate`, utilizador não-root, sem segredos na imagem, `HEALTHCHECK` no endpoint de saúde existente.
- [ ] J2. Dockerfile do frontend: build estático servido por servidor web mínimo, API em proxy no mesmo domínio. Se a escolha do servidor for relevante, registar um ADR curto.
- [ ] J1. Dockerfile da API: multi-stage, `pnpm install --frozen-lockfile`, `prisma generate`, utilizador não-root, sem segredos na imagem, `HEALTHCHECK` no endpoint de saúde existente.
- [ ] J2. Dockerfile do frontend: build estático servido por servidor web mínimo, API em proxy no mesmo domínio. Se a escolha do servidor for relevante, registar um ADR curto.
- [ ] J0. Antes de J1: pedir ao proprietário, na secção de dúvidas, os dados do home server (SO, arquitetura, Docker instalado, forma de acesso). Imagens multi-arquitetura se for ARM. Não instalar nada no servidor sem aprovação.
- [ ] J3. `compose.prod.yaml`: PostgreSQL, API e web; volumes nomeados para dados e ficheiros; `prisma migrate deploy` no arranque da API; variáveis por `.env` com `.env.example` sem segredos; sem portas da base de dados expostas; API e web só na rede local (HTTPS por proxy reverso é decisão futura); `restart: unless-stopped`; sem rotinas de backup (o backup é responsabilidade do proprietário).
- [ ] J4. Guia em português europeu: instalação, atualização e rollback. O que guardar e como restaurar fica descrito em I2; os backups em si são do proprietário. Os passos de build e arranque só podem ser **validados localmente pelo proprietário** (a cloud não tem Docker); o agente escreve e revê, e regista que não foi executado.

## Dúvidas para o proprietário (não bloqueiam; o agente avança noutra tarefa)

1. (resolvido em 2026-11-03) GitHub ligado ao Claude; rotina diária criada. Confirmar após a primeira execução (2026-11-04) que clonou, testou e fez push.
2. Autorizar biblioteca de extração de PDF (`pdf-parse` ou `pdfjs-dist`) para o épico G; e, mais tarde, motor de OCR.
3. Moeda principal e tratamento multimoeda na interface.
4. (parcialmente respondido em 2026-11-03: o banco dá CSV e PDF) Banco: Millennium BCP, CSV com `;` (descrito em B0). Resta apenas, ao testar com um extrato real, o proprietário confirmar que a importação funciona. O PDF de extrato fica abaixo do CSV, porque os movimentos já vêm no CSV; o PDF importa sobretudo para faturas e contratos (épico G).
5. Limiares de alerta por categoria e tolerância para «conta em falta».
6. (RESOLVIDO em 2026-11-15) Visibilidade de contas: o proprietário é o utilizador principal e a esposa não precisa de login. Todas as contas e cartões do household são visíveis ao utilizador autorizado, independentemente do titular; a separação por pessoa é apenas filtro para relatórios. A5 está desbloqueada. Preservar sempre isolamento entre households e autenticação; não interpretar esta decisão como acesso público.
7. (respondido em 2026-11-03) Produção: home server Debian 13 x86_64 (X99), rede local, Docker gerido pelo proprietário. Backups: responsabilidade do proprietário. Resta saber se haverá acesso fora de casa (VPN ou domínio); não bloqueia.
8. Gates 1–4 têm código sem relatório formal de aprovação; o roadmap ainda diz «aprovado no Gate 0». Assume-se que o mandato de 2026-11-03 autoriza o trabalho financeiro (Gates 3–4).

## Histórico (mais recente primeiro)

| Data | Tarefa executada | Resultado | Testes | Próximo passo | Bloqueios |
| --- | --- | --- | --- | --- | --- |
| 2026-12-02 (sessão interativa, terceira passagem) | Estados separados em implementação, integração, validação e necessidade. Verificado no GitHub Actions que a integração em PostgreSQL corre na `main` (runs 46470115192, 46441151580 e 46460148409) e que IMP-021 está na `main` via #85 | Só documentação e gerador; sem código, release nem deployment; PR #128, sem merge | Revisão e validação humanas; decisões (DE-10, DE-12, atomicidade do IMP-014, parciais DOM-008 e TRC-008) | Nenhum | Validação com extratos reais (D14) e testes de restauro e de upgrade |
| 2026-12-02 (sessão interativa, segunda passagem) | Estados de 66 defeitos confirmados contra o corpo, revisões, testes e merge das PRs na `main`: 71 integrados, 31 pendentes, 8 parciais, 1 aceite, 15 abertos. Lista de elegíveis sem lotes | Só documentação e gerador; sem código, release nem deployment; PR #128 na branch `docs/reconcile-defect-catalogue`, sem merge | Revisão e validação humanas dos pendentes; decisões sobre os parciais | Nenhum | Validação independente e extratos reais por fazer (ver pendentes)
| 2026-12-02 (sessão interativa, reconciliação) | Catálogo QA-001 e plano reconciliados com as PRs da API (estados, contagens por prioridade, complexidade e funcionalidade); lista de elegíveis `FUNC-2026-12-02` sem lotes (RL-2, RL-3, RL-7 e RL-8 integrados) | Só documentação e gerador; sem código, release nem deployment; branch `docs/reconcile-defect-catalogue`, sem merge | Revisão e integração pelo proprietário; reauditoria dos «a reconciliar» | Nenhum | Não é possível confirmar a 100% a prova das PRs fundidas sem reler cada PR (ver «a reconciliar»)
| 2026-11-26 (sessão com o proprietário) | P0: mitigação do contorno do limite de login para a 0.3.0; CI para PRs e `main` | Sem release nem deployment. Ver [20](20-mitigacao-login-0.3.0.md) | Mitigação testada nas imagens 0.3.0 (vulnerável → protegida); 14 testes de release | Proprietário aplica a mitigação; auditoria funcional | P0 aberto até o proprietário confirmar a aplicação |
| 2026-11-26 (sessão com o proprietário) | Reembolsos: ligações muitos-para-muitos, relatórios, orçamentos, ecrã; correções ao secret scan e ao contexto do Docker | Integrado na `main` após validação; sem release nem deployment. O Docker local foi limpo por ordem do proprietário e o ambiente de desenvolvimento recriado | 422 API, 77 web, 195 integração, 644 smoke, 37 browser; atualização/rollback 70/70; backup 136/136 (arm64 e amd64 emulado) | B4 (MIME), sugerir candidatos (D3), «hoje» no fuso do household | Investimentos 2–5 esperam o proprietário: **não implementar** |
| 2026-11-26 (sessão com o proprietário, congelamento) | Aprovadas as cinco interpretações; ronda de decisões encerrada; **congelamento funcional**; fila anterior passa a backlog | Só documentação; sem tag, release ou deployment | Lint, links e secret scan | Auditoria QA independente em sessão dedicada | **P0 continua aberto em produção** |
| 2026-11-26 (sessão com o proprietário, C11 e D12–D17) | D12 primeiro; depois C11, D13–D17 e achados restantes; ADR-0023 e ADR-0024; 3 migrations; **áreas reservadas libertadas** | Publicado em `origin/main`; sem tag, release ou deployment | Ver «Evidência» em [01](01-current-state.md#evidência) | Sem dúvidas de regras em aberto. Validar C8 e adiantamentos com extrato real (proprietário) | P0 continua em produção |
| 2026-11-26 (sessão com o proprietário, C9, C10 e auditoria) | C9, C10 e [auditoria funcional](23-auditoria-funcional.md); **áreas reservadas libertadas** | Publicado em `origin/main`; sem tag, release ou deployment | Ver «Evidência» em [01](01-current-state.md#evidência) | Os defeitos «por corrigir» do relatório que não dependam de dúvidas | P0 continua em produção |
| 2026-11-26 (sessão com o proprietário, decisões S1, R1–R3, C2–C7) | Acessos (ADR-0020), cartões (ADR-0021), faturas de serviços (ADR-0022); 3 migrations; **áreas reservadas libertadas** | Publicado em `origin/main` (`792b5c4` e fecho de documentação), CI verde; sem tag, release ou deployment | Ver «Evidência» em [01](01-current-state.md#evidência) | Auditoria funcional profunda, em sessão própria. A rotina **não decide** C8–C10 nem altera essas regras | P0 continua em produção até o proprietário aplicar a mitigação ou autorizar uma release |
| 2026-11-26 (sessão com o proprietário, 2.ª ronda) | Pessoas e convites, repartição de débitos, calendário, benefícios, biblioteca de componentes, correções de revisão independente (incl. contorno do limite de login via `X-Forwarded-For`), ensaio de atualização e rollback | Publicado em `origin/main`; sem tag, release ou deployment. 5 migrations desde a 0.3.0 | Ver «Testes» acima; backup 136/136 (arm64 e amd64 emulado), atualização 66/66 | B4 (MIME), sugerir candidatos (D3), «hoje» no fuso do household | Reembolsos e investimentos 2–5 esperam o proprietário: **não implementar** |
| 2026-11-26 (sessão com o proprietário) | Sprint: #24 cartões alimentação, D1/D4/D5 contratos, 20+ defeitos corrigidos | Integrado na `main` **local, sem push**; antes de trabalhar, a rotina tem de ver estes commits em `origin/main`, senão há divergência. Migrations novas: `meal_benefit_cards`, `contract_terms` | lint, typecheck, build, 514 unitários, 113 integração, 13 smokes, browser; **backup/restauro e imagens não testados** | Convites (se autorizado); campo contrato nas recorrências (D2); D3 agregado | Ver [01](01-current-state.md#decisões-pendentes-do-proprietário) |
| 2026-11-26 | D1 fatia 1: CRUD de contratos (`contracts/`) | Branch `daily/2026-11-26-contracts-crud` integrada na main; modelo e tabela já existiam, sem migration; fornecedor validado por household; `customerRef` mascarado na resposta; sem endpoint de fornecedores (só IDs existentes) | lint, typecheck e 388 testes API (17 web, 88 backup-agent) verdes, corridos nesta execução; sem PostgreSQL | D1 fatia 2 (campos em falta + CRUD de fornecedores) ou D2 | Nenhum |
| 2026-11-25 | I3: teste de aceitação do mês sintético (`acceptance-month.spec.ts`) | Branch `daily/2026-11-25-acceptance-month` integrada na main; só testes, nenhum código de produção alterado; função pura, não passa por PostgreSQL | lint, typecheck e 380 testes API (+88 backup-agent, 17 web) verdes, corridos nesta execução | D1 (modelo `Contract`) ou J (pacote Docker) | Nenhum |
| 2026-11-24 | I1 fatia 4: botão «Descarregar CSV do ano» no ecrã do relatório anual (`AnnualReportPage`) | Branch `daily/2026-11-24-export-buttons` integrada na main; só liga ao endpoint existente; não verificado visualmente | lint, typecheck e 365 testes unitários verdes (corridos nesta execução) | I3 (mês sintético completo) ou D1 | Nenhum |
| 2026-11-23 | I1 fatia 3: exportação JSON de lançamentos (`GET /reports/export/transactions.json`) | Branch `daily/2026-11-23-export-json` integrada na main; partilha filtros e linhas com o CSV (refactor `loadExportRows`, `parseExportQuery`); filtra por household; montantes como string | lint, typecheck e 365 testes unitários verdes (corridos nesta execução; endpoint não corrido contra PostgreSQL) | I1: botão de exportação no ecrã; depois I3 (mês sintético) ou D1 | Nenhum |
| 2026-11-22 | A6 fatia 2: exportação CSV do relatório anual (`GET /reports/export/annual`) | Branch `daily/2026-11-22-annual-report-csv` integrada na main; reutiliza `annual` (mesma política de câmbio e filtro por household); montantes como string, proteção contra fórmulas | lint, typecheck e 276 testes unitários verdes (corridos nesta execução) | I1: JSON e botão de exportação no ecrã; depois D1 | Nenhum |
| 2026-11-21 | I1 fatia 1: exportação CSV de lançamentos por mês (`GET /reports/export/transactions`) | Branch `daily/2026-11-21-export-transactions-csv` integrada na main; filtra por household; montantes originais como string; células de texto neutralizam `=,+,-,@` | 258 unitários, lint, typecheck verdes (sem PostgreSQL; endpoint não corrido a sério) | I1 fatia 2: JSON e CSV anual/botão no ecrã; depois I3 | Nenhum |
| 2026-11-21 | **Auditoria funcional e de segurança da 0.1.0** ([relatório](07-auditoria-0.1.0.md)): corrigidos movimentos em moeda diferente da conta (e formulário que enviava sempre a moeda base), categoria de tipo errado, pagamentos de fatura acima da dívida ou de conta noutra moeda, cartão/recorrência com conta de outro household, vencimentos de recorrência, 413, força bruta no login, X-Powered-By, cabeçalhos do nginx, vírgula decimal nos formulários | Branch `audit/functional-validation` integrada na main; **sem publicar imagens e sem tocar no OnPromise** | 273 unitários, lint, typecheck; auditoria 135/135 e 7 smoke tests (187) contra a stack de produção reconstruída localmente através do nginx; browser: 12 ecrãs sem erros, vista 390 px sem overflow | Decidir a regra da 1.ª parcela; ecrãs de recorrências/contas de serviços/exportação; validar Infisical, backups e exposição no servidor | OnPromise inalcançável da máquina de desenvolvimento (timeouts) |
| 2026-11-20 (3.ª sessão) | **Erros corrigidos:** (1) saldos das contas somavam também a perna em moeda contrária das transferências BRL↔EUR (Millennium 2996,71 em vez de 2396,71; BB 330,88 em vez de 430,88) → só contam lançamentos na moeda da conta (contas, `accountBalance`, `/reports/balances`); (2) transferências entre moedas listavam 4 contas; (3) «maiores categorias» do dashboard somava BRL+EUR e mostrava em EUR → agrupa por moeda; (4) smoke script falhava em bash 3.2 (aspas aninhadas). **Funcionalidades:** ecrãs `/relatorio` e `/cambio` com os cartões do sistema atual; extrato BB em Latin-1 reconhecido no ecrã; **pacote Docker de produção** (`deploy/`, ver guia 06) com `API_HOST`, `COOKIE_SECURE` e `TRUST_PROXY` configuráveis; **backup, verificação e restauro isolado**; **C1–C4** (regras CRUD, ecrã `/regras`, correção inline com proposta de regra confirmada, categorias por omissão já existentes); **emparelhamento de transferências** incl. BRL/EUR com taxa efetiva implícita. Branches `fix/cross-currency-balances`, `feat/docker-production-package`, `feat/categorization-rules`, `feat/transfer-pairing`, integradas na main | 254 unitários, lint (0 avisos), typecheck, secret-scan; **contra PostgreSQL em Docker:** 7 smoke tests, 187 verificações (29+27+21+14+49+23+24), todos também **através do nginx na stack Docker de produção reconstruída com o código final** (arm64); persistência após `down`/`up`; backup→verificação→restauro isolado repetido na stack final: contagens iguais e 28/28 ficheiros com SHA-256 igual; backup adulterado detetado. Ecrãs verificados no browser: relatório, importação (BB Latin-1), transações com correção de categoria, regras | **Pacote Docker:** build amd64 feito, stack só testada em arm64, falta instalar num Debian 13 real e o Agent do Infisical real. **Backups:** nenhum agendamento (cron é do proprietário). Também feito: relatório anual por moeda (`/reports/annual`, ecrã `/relatorio-anual`, com taxas manuais) e nomes dos membros no seletor de pessoa (`GET /auth/members`; a esposa só tem nome se tiver membership, o que hoje exige login). Pendente: filtro por categoria no relatório, retroativo explícito de regras, comissões do câmbio como despesa separada no emparelhamento, ecrã de conciliação não visto com candidatos reais | Primeiro: instalar o pacote no servidor (proprietário) e ensaiar o restauro lá; depois I1 (exportação CSV/JSON), I3 (mês sintético completo), ecrã para atribuir titular às contas, e verificar o ecrã de conciliação com candidatos reais | Sem acesso ao servidor nem ao Infisical; SSH à VM do OnPromise intermitente (timeouts), por isso o padrão do Infisical Agent foi lido só em parte e os modelos precisam de ser comparados com a configuração em serviço |
| 2026-11-20 (2.ª sessão) | **Erro em `transactions.service.ts`:** (1) com o cliente Prisma gerado antes da migration `account_owner`, o `tsc` falhava no filtro `account.ownerMembershipId` da listagem e a consulta `GET /transactions?ownerMembershipId=` falharia em execução; causa: `typecheck`/`lint`/`test` da API não regeneravam o cliente → `prisma generate` em `pre*` + teste de regressão; (2) **achado nos testes:** `createTransfer` entre moedas fazia `exchangeRate.create` numa tabela global com unicidade (par, data, fonte): segunda transferência BRL→EUR no mesmo dia (qualquer household) dava HTTP 409 → `upsert` com a taxa na chave única (migration `20261121100000`) + teste de regressão. Relatórios multimoeda etapa 1 (totais por moeda, saldos por moeda, filtro e seletor de pessoa) e etapa 2 (taxas manuais `reporting_rates` append-only, política de 31 dias, ecrã `/cambio`, [política](05-politica-cambio-relatorios.md)). Percurso completo `scripts/smoke-test-e2e-multicurrency.sh`. Branches `fix/stale-prisma-client-transactions`, `feat/multicurrency-reports`, `feat/reporting-exchange-rates`, integradas na main e publicadas | 224 unitários, lint (0 avisos na API), typecheck; **corridos contra PostgreSQL em Docker local:** smoke 29+27+21 (existentes), 14 (BR), 38 (e2e EUR/BRL com Millennium, BB, Bradesco, duplicados, saldos, transferências, ausência de taxa, isolamento) — todos passaram | Totais de `/reports/annual` por moeda e com taxas; verificar os ecrãs no browser; extratos reais; categorização (C1–C4); conciliação de transferências entre contas (A3b); backup (I2) | Ecrãs `/relatorio` e `/cambio` não verificados visualmente (web sem testes); filtro positivo por titular só testado em unitário; nomes das pessoas ainda aparecem como «Pessoa N» |
| 2026-11-20 | BR2 fatia 2 + BR3 parcial: conferência de saldos BB/Bradesco (âncora + pontos de controlo, em cêntimos com bigint), cabeçalhos tolerantes a mojibake, leitura Windows-1252 no browser, passo «extrato reconhecido» com escolha de conta, `detectedBank` no preview; `scripts/smoke-test-import-brazil.sh` | Branch `feat/br-balance-validation-import-screen` integrada na main; importação, duplicados, aviso BRL/EUR e reimportação provados contra PostgreSQL real em Docker local; **achado:** relatório mensal não mostra movimentos BRL (sem taxa de câmbio, `unconvertedCount`) | 209 unitários, lint (0 erros), typecheck, secret-scan; smoke Brasil 14/14 (os outros smokes não foram corridos) | Consolidação multimoeda: totais por moeda no relatório ou taxa explícita (decisão do proprietário); A5 fatia 3; testar com extratos reais | Ecrã não verificado visualmente; ordem cronológica assumida na validação de saldo |
| 2026-11-20 | BR2 fatia 1: deteção e parsers de Banco do Brasil e Bradesco (`imports/brazil-banks.ts`), integrados no preview; ignora linhas de saldo, rodapé e secção de lançamentos periódicos; aviso se a conta não for BRL | Branch `daily/2026-11-20-br-bank-parsers` integrada na main; o mapeamento do banco prevalece sobre o enviado; documento do BB entra na descrição para não colapsar transferências repetidas | 198 unitários, lint, typecheck verdes | BR2 fatia 2 (validação de saldo BB/Bradesco) e BR3 (ecrã); A5 fatia 3 | Nenhum; não testado com extratos reais |
| 2026-11-19 | B4 fatia 2: aviso de reimportação do mesmo ficheiro (SHA-256 por household e conta) na pré-visualização | Branch `daily/2026-11-19-reimport-hash-warning` integrada na main; só avisa, não bloqueia (os fingerprints por registo continuam a marcar duplicados); sem migration | 193 unitários, lint, typecheck verdes | A5 fatia 3 (seletor de pessoa) ou C1; BR1 recebeu amostras de layout de ambos os bancos em 2026-11-19 | Nenhum |
| 2026-11-18 | A5 fatia 2: ecrã do relatório mensal consolidado (`/relatorio`, `ReportPage`) | Branch `daily/2026-11-18-report-screen` integrada na main; só apresenta valores da API; pessoas rotuladas «Pessoa N» por falta de nomes na API; não verificado visualmente | 190 unitários, lint, typecheck verdes (web sem testes) | A5 fatia 3 (seletor de pessoa, dashboard) ou B4 fatia 2 | Nenhum |
| 2026-11-17 | A5 fatia 1: filtro por pessoa (`ownerMembershipId`, titular da conta) na listagem de transações | Branch `daily/2026-11-17-transactions-owner-filter` integrada na main; filtro de vista, sem restringir acesso; scoping por household mantido | 190 unitários, lint, typecheck verdes | A5 fatia 2: ecrã do relatório mensal com seletor de mês e pessoa | Nenhum |
| 2026-11-16 | BR2 (prova de viabilidade): testes do parser CSV com fixtures sintéticas em estilo brasileiro (BRL, vírgula decimal, dd/mm/aaaa, débito/crédito) | Branch `daily/2026-11-16-brazil-csv-fixtures` integrada na main; nenhum código de produção alterado; layouts reais de BB e Bradesco continuam por confirmar | 187 unitários, lint, typecheck verdes (ver abaixo) | A5 (ecrã do relatório) ou BR1 se o proprietário fornecer exemplos anonimizados | BR1 depende de exemplos do proprietário |
| 2026-11-15 | B4 fatia 1: porta de storage em filesystem e preservação do original na importação | Branch `daily/2026-11-15-import-original-file` integrada na main; diretório por `STORAGE_DIR` (omissão `data/files`, ignorado pelo git); chave física UUID por household, nunca sobrescreve; blob apagado se a transação falhar; não testado contra disco real da app nem PostgreSQL | 184 unitários, lint, typecheck verdes | B4 fatia 2 (avisar reimportação do mesmo hash) ou A5 se a dúvida 6 for respondida | Nenhum |
| 2026-11-14 | A6 fatia 1: relatório anual consolidado (`GET /reports/annual`) | Branch `daily/2026-11-14-annual-report` integrada na main; reutiliza o relatório mensal (sem dupla contagem); comparação com ano anterior só se houver movimentos; A5 não feita por causa da dúvida 6 pendente | 180 unitários, lint, typecheck verdes | B4 (hash e armazenamento do original) ou A5 se a dúvida 6 for respondida | Nenhum |
| 2026-11-13 | B3 fatia 2: ação «ligar» no confirm da importação (`linkToTransactionId`) | Branch `daily/2026-11-13-import-link-confirm` integrada na main; só liga lançamento do mesmo household e conta, com o mesmo montante e ainda sem ligação; valores nunca alterados | 176 unitários, lint, typecheck verdes | A5 (dúvida 6 resolvida em 2026-11-15) ou B4 | Nenhum |
| 2026-11-12 | B3 fatia 1: candidato de ligação (`linkCandidate`) na pré-visualização de importação | Branch `daily/2026-11-12-import-link-candidate` integrada na main; ação «ligar» ainda não existe | 171 unitários, lint, typecheck verdes | B3 fatia 2 (ligar no confirm, sem duplicar lançamento) ou A5 (confirmar dúvida 6) | Nenhum |
| 2026-11-11 | B0 fatia 3: ecrã de importação com mapeamento Millennium por omissão e avisos do extrato | Branch `daily/2026-11-11-import-screen-warnings` integrada na main; sem testes web (pacote não os tem), estilo `alert--warning` não verificado visualmente | 167 unitários, lint, typecheck verdes | A5 (confirmar dúvida 6) ou B3 | Nenhum |
| 2026-11-10 | A4 fatia 3: estornos explícitos e fluxo diário no relatório mensal | Branch `daily/2026-11-10-report-flow` integrada na main | 167 unitários, lint, typecheck verdes | A5 (confirmar dúvida 6) ou B0 ecrã | Nenhum |
| 2026-11-09 | B0 fatia 2: validação de moeda e de saldo do extrato Millennium BCP (`warnings` no preview) | Branch `daily/2026-11-09-statement-checks` integrada na main | 165 unitários, lint, typecheck verdes | A4 (fluxo/estornos) ou A5 | Nenhum |
| 2026-11-08 | B0 fatia 1: localizar cabeçalho Millennium BCP após metadados; deteção de separador em 15 linhas | Branch `daily/2026-11-08-millennium-table` integrada na main | 163 unitários, lint, typecheck verdes | B0 fatia 2 ou A4 (fluxo/estornos) | Nenhum |
| 2026-11-07 | A4 fatia 2: saldos por conta, património e candidatos a transferência (`GET /reports/balances`) | Branch `daily/2026-11-07-report-balances` integrada na main | 159 unitários, lint, typecheck verdes | A5 (ecrã do relatório) ou fluxo/estornos do A4 | Nenhum |
| 2026-11-06 | A4 fatia 1: relatório mensal consolidado (função pura, serviço, endpoint) | Branch `daily/2026-11-06-consolidated-report` integrada na main | 159 unitários, lint, typecheck verdes | A4 fatia 2 (saldo/património, fluxo, estornos, candidatos a transferência) | Nenhum |
| 2026-11-05 | A2: titular opcional da conta (schema, migration à mão, serviço, DTOs) | Branch `daily/2026-11-05-account-owner` integrada na main | 148 unitários, lint, typecheck verdes (migration não aplicada, `pnpm smoke` não corrido) | A4 (relatório consolidado; A3 é opcional) | Nenhum |
| 2026-11-04 | A1: mapeamento só leitura de titularidade no schema | Resultado em 8 pontos na tarefa A1; conta sem titular, A2 é o passo seguinte | Nenhum (só docs; não corridos) | A2 (ownerMembershipId + migration à mão) | Nenhum |
| 2026-11-03 | Arranque: levantamento do estado, criação deste registo, correção de divergências em AGENTS.md e current-state, `pnpm test` passa sem testes web, `pnpm db:generate` na raiz, rotina diária criada | Baseline verde | 145 unitários, typecheck, lint | A1 | Primeira execução da rotina por confirmar |
