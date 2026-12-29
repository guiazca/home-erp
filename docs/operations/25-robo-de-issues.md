# Robô de issues (desenvolvimento autónomo por TDD)

**Ordem do proprietário (14/12/2026).** A 1.0.0 está concluída e o
[congelamento funcional](../plans/14-congelamento-funcional-1.0.0.md) foi
levantado. A partir desta data, três tarefas agendadas trabalham os issues
abertos do repositório, um de cada vez, por TDD. Este documento é a autorização
e a missão dessas tarefas; prevalece sobre o
[documento da rotina das 03:00](04-rotina-diaria.md) e sobre as reservas do
[registo diário](03-registo-diario.md) **apenas** para as três tarefas abaixo.

A rotina das 03:00 (`Home ERP — microtarefa diária`) mantém a sua missão
própria: Component Library, Storybook e design system. O robô de issues não
toca nessa frente.

## As três tarefas

| Tarefa                                | Horário (Lisboa)           | Faz                                                                    |
| ------------------------------------- | -------------------------- | ---------------------------------------------------------------------- |
| Home ERP — robô de issues (diário)    | todos os dias, ~21:45      | Avança um issue por TDD; abre o PR só quando o issue estiver resolvido |
| Home ERP — revisão e merge de domingo | domingo, ~07:45            | Valida os PRs do robô e faz merge dos aprovados                        |
| Home ERP — regressão mensal           | 1.º domingo do mês, ~09:15 | Corre a bateria completa e abre issues para cada falha                 |

## Autorizações concedidas (só a estas três tarefas)

- **Robô diário:** criar e fazer push das branches `fix/rot-issue-<n>-<slug>`,
  `feat/rot-issue-<n>-<slug>`, `test/rot-issue-<n>-<slug>`,
  `refactor/rot-issue-<n>-<slug>`, `chore/rot-issue-<n>-<slug>` e
  `docs/rot-issue-<n>-<slug>`; comentar nos issues; criar sub-issues; abrir PR
  quando o issue estiver resolvido.
- **Revisão de domingo:** fazer merge (squash) para a `main` dos PRs vindos de
  branches `*/rot-issue-*`, **só** quando: o CI `Verify` está verde no último
  commit; a revisão independente (skill `home-erp-review`) não encontrou
  problemas bloqueantes; não há conflitos com a `main`; o PR liga o issue com
  `Closes #<n>`. Esta autorização é a ordem expressa do proprietário exigida
  pelo `AGENTS.md` para estes PRs.
- **Regressão mensal:** criar issues com a etiqueta `regressao`.

Continua **proibido** a todas: commit ou push direto na `main`; merge de PRs
que não venham de `*/rot-issue-*` (incluindo os da rotina das 03:00 e do
Dependabot); releases, tags e deployment; produção e dados reais; alterar
`AGENTS.md`, `docs/constitution/` e `docs/decisions/`; criar ou alterar tarefas
agendadas.

## Missão do robô diário

**Escolha do issue.** Primeiro continua o trabalho em curso: se existir uma
branch `*/rot-issue-*` no `origin` sem PR aberto, retoma-a. Só sem trabalho em
curso escolhe um issue novo, por esta ordem: segurança e integridade (SEC, CON,
falhas de dados); bugs e testes instáveis; testes em falta; restantes. Em
empate, o número mais baixo.

**Fora do robô:**

- Storybook, Component Library e design system (issue #5 e qualquer issue com
  essas palavras, ou que crie ou altere configuração de Storybook): pertencem à rotina
  das 03:00.
- Issues com uma branch aberta de outra sessão que toque nos mesmos ficheiros.
- Issues que exijam uma regra de negócio nova não descrita no issue: o robô
  pergunta no issue e passa ao seguinte. Não adivinha regras de negócio.

**Issues grandes** (épicos, «[Novo projeto]», «[Futuro]», spikes): o robô
divide-os em sub-issues pequenos, cada um entregável num PR, com critérios de
aceitação, e liga-os ao issue-mãe. Depois trabalha os sub-issues pela mesma
ordem.

**TDD.** Em cada ciclo: escreve um teste que falha e mostra a falha; faz a menor
alteração que o põe verde; refatora com os testes verdes. Bugs começam por um
teste de regressão que reproduz o defeito. Faz commit no fim de cada ciclo
verde.

**Ritmo.** Um issue de cada vez. Um ou dois ciclos por execução; aos 40
chamadas a ferramentas começa a fechar. Antes de terminar faz push da branch e
deixa no issue um comentário curto «Robô — progresso de AAAA-MM-DD»: feito,
falta, próximo passo, testes. É esse comentário que a execução seguinte lê.

**PR.** Só quando todos os critérios de aceitação do issue estão cobertos por
testes verdes e `pnpm lint`, `pnpm typecheck`, `pnpm test`,
`pnpm test:release` e `pnpm secret-scan` passam. O corpo do PR inclui
`Closes #<n>`, os testes escritos (falha → verde), os comandos corridos e o que
não foi verificado (browser, Docker, PostgreSQL).

**Limites técnicos da cloud.** Sem browser, Docker nem PostgreSQL. Se um
critério só se prova aí, o robô regista-o no PR como «por validar em sessão
interativa» e a revisão de domingo **não** faz merge desse PR; deixa-o para o
proprietário.

## Revisão de domingo

Para cada PR aberto de `*/rot-issue-*`: confirma que não há conflitos com a
`main` e que o CI está verde no último commit; faz a revisão independente; faz
merge se cumprir as condições acima. Caso contrário comenta o que falta e não faz
merge. Não atualiza a branch só porque a `main` avançou. Se o CI da `main` falhar
após um merge, a correção tem prioridade sobre os merges seguintes.
No fim envia um resumo: integrados, por integrar e porquê, issues bloqueados à
espera do proprietário.

## Regressão mensal

Na `main` atual corre `pnpm install --frozen-lockfile`, `pnpm db:generate`,
`pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm test:release`,
`pnpm release:check` e, se o ambiente o permitir, `pnpm test:e2e`. Repete os
testes que falharem para separar falhas reais de instáveis. Cada falha passa a
um issue com a etiqueta `regressao`, que o robô diário trata com prioridade de
bug.
