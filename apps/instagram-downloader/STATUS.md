# Estado da branch `feat/instagram-downloader` (26/12/2026)

Sessão agendada parada: a tarefa assenta em pressupostos que já não são verdade. Precisa de
decisão do proprietário.

## O que foi verificado

- A PR #593 **já foi integrada** na `main` em 24/12/2026 (commit `6595ebfd`), a partir de um
  histórico diferente do desta branch (cabeça `fadc5879`, que não é antepassada desta branch).
- A PR #599 (`b353e806`, servidor HTTP na imagem Docker) também já está na `main`.
- A `main` tem uma versão mais avançada do módulo do que esta branch: descarregamento desativado
  por defeito (`INSTAGRAM_DOWNLOADER_ENABLED`), `exec-runner.spec.ts` e correções da revisão
  sénior. Esta branch diverge da `main` em 14 ficheiros do módulo.
- Os cinco passos da tarefa já estavam feitos e commitados nesta branch (`dc2bc154`). Nesta sessão
  só foram verificados, sem alterar código:
  - `node --test src/*.spec.ts`: 24 testes, 24 passam, 0 falham.
  - `docker build -t home-erp/instagram-downloader:dev apps/instagram-downloader`: constrói.
  - Contentor arranca como utilizador `node`, responde 200 em `GET /` com a página e 400
    (`unsupported-host`) em `POST /api/resolve` com um URL que não é do Instagram. Os 24 testes
    também passam dentro da imagem.
- Não foi feita nenhuma chamada real ao Instagram.

## Decisão que falta

Esta branch está obsoleta em relação à `main` e não tem PR aberta. Continuar a trabalhar aqui
criaria conflitos com o que já foi integrado. O proprietário decide:

1. se o trabalho futuro no módulo parte de uma branch nova a partir da `main` (com PR nova), e
2. se a tarefa agendada `instagram-downloader-diario` deve ser atualizada ou desligada, porque
   a lista de passos em falta já está concluída na `main`.

Até lá, nenhuma sessão deve fazer mais commits de código nesta branch.
