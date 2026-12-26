# Prompt — teste no browser e testes end-to-end

Colar numa sessão nova, na pasta do projeto.

```text
Lê o AGENTS.md, a skill home-erp-testing e o roteiro
docs/reports/qa/roteiro-browser-20261226.md (PR #696).

Objetivo: testar a aplicação num browser e acrescentar testes end-to-end para o que o
roteiro cobre.

Código: trabalha numa worktree própria, numa branch test/e2e-auditoria criada a partir de
origin/fix/fin-audit-p3. Se essa branch já estiver integrada, parte de origin/main. Antes
de testar a parte C, confirma no 15-ISSUES-BACKLOG.md que as correções já lá estão.

Ambiente: só desenvolvimento, com dados fictícios, numa base descartável e própria.
Confirma o alvo (host, base, projeto Compose) antes de qualquer reset. Os testes E2E
fazem reset à base; se o Prisma recusar o reset, não contornes a proteção: diz-me o
comando e eu corro-o.

Fase 1 — browser: percorre as partes A a E do roteiro. Não corrijas código nesta fase.
Regista cada falha no formato pedido no fim do roteiro, em
docs/reports/qa/resultado-browser-AAAAMMDD.md, incluindo o que não testaste.

Fase 2 — end-to-end (Playwright, apps/web/e2e/screens, `pnpm --filter @home-erp/web e2e`):
- Um teste por linha das partes A, B e C que se possa verificar no ecrã, um ecrã de cada vez.
- O teste age pela interface (clica, escreve, grava) e verifica o resultado visível. Chamadas
  à API só para preparar o estado inicial. Não serve um teste que apenas olha para o ecrã.
- Usa os helpers existentes; dados sintéticos; cada teste cria o que precisa.
- Se um teste falhar por defeito real, deixa-o marcado como test.fail com o identificador e
  regista-o no resultado. Não ajustes o teste para passar.
- Corre a suite inteira duas vezes antes de dizer que passa.

Fim: commits em inglês (Conventional Commits), push e um PR contra main. Não integres.
No relatório final diz o que passou, o que falhou e o que ficou por testar, sem dar por
verificado o que não correste.
```
