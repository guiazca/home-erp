# Downloader de vídeos (API)

**Chave:** `video-downloads` · **Issue de origem:** [#25](https://github.com/guiazca/home-erp/issues/25) (fechada; texto em [backlog de ideias](../../../../../docs/plans/23-ideias-backlog.md))
**Estado:** primeiro incremento de domínio em `domain/` (validação de URL de origem com política de fornecedores e bloqueio de endereços privados, nomes de ficheiro seguros, máquina de estados de tarefas, seleção de formato, regras de repetição com atraso exponencial e apenas para falhas transitórias, cálculo de progresso), seleção de ficheiros temporários a remover (`temp-cleanup.ts`: só dentro da raiz, nunca tarefas ativas) e regras puras de admissão da fila (`queue-limits.ts`: concorrência FIFO e limite de armazenamento, em bytes com `bigint`). Sem rotas, tabelas, adaptadores de download, textos i18n nem interface. Adaptador de yt-dlp em `infrastructure/ytdlp-adapter.ts`: processo com argumentos em vetor (sem shell), URL validada de novo, `--no-playlist`, `--no-exec`, limite de tamanho e remoção do diretório temporário em falha. Testado com processo injetado e com um processo Node real; yt-dlp não está instalado nem empacotado (aprovação do proprietário para a dependência dada a 25/12/2026; instalação e ligação ao `DownloadPort` ficam para o incremento seguinte).

Segundo incremento: `application/job-runner.ts`, fila em memória (sem persistência) que usa as regras de domínio. Porta `DownloadPort` (testada com fakes, sem ferramenta externa): concorrência FIFO, limite de armazenamento por tarefa, repetição com atraso só para falhas transitórias, cancelamento de tarefas em fila ou em curso (os resultados tardios são ignorados) e nova tentativa manual de tarefas falhadas ou canceladas. Sem timers: o chamador invoca `tick()`. Erros inesperados do adaptador são tratados como `provider-unavailable` (transitórios).

Terceiro incremento: persistência e rotas HTTP do pedido de descarregamento (`/api/v1/video-downloads/jobs`). Tabela `video_downloads.download_jobs` (modelo `apps/api/prisma/video-downloads.prisma`, migração `20261225140000_video_downloads_jobs`) com `householdId`; `application/job-service.ts` valida o URL e o formato e cria tarefas em estado `queued`; rotas: listar, criar, ler e cancelar (só tarefas em fila). Nenhuma fonte está ativa por omissão (`enabledProviders` vazio em `video-downloads.module.ts`): ativar uma fonte exige a revisão legal e de termos dessa fonte. A execução (ligar a fila ao adaptador yt-dlp e persistir o progresso) fica para o incremento seguinte. Testes unitários e de controlador com repositório em memória e fake do Prisma; isolamento entre households testado no serviço e no controlador. Ainda sem testes de integração com PostgreSQL nem interface web.

Quarto incremento: `application/job-executor.ts`, execução de uma tarefa persistida em fila. Passa a tarefa a `running`, chama a porta `DownloadPort` (injetada; sem ferramenta externa), e grava `completed` com os bytes, ou `failed` com o motivo de domínio. Erros do adaptador que não sejam `DownloadFailure` ficam como `provider-unavailable` e a mensagem original nunca é gravada. Bytes acima do limite por tarefa dão `storage-full`. Só executa tarefas do próprio household e em estado `queued`. Ainda não faz: concorrência, repetição com atraso, cancelamento de tarefas em curso, ligação ao adaptador yt-dlp no módulo (`enabledProviders` continua vazio) nem persistência de progresso. Testes unitários com repositório em memória e port falso.

Quinto incremento: `POST /api/v1/video-downloads/jobs/:id/retry` repõe em fila uma tarefa `failed` ou `cancelled` (limpa o motivo de falha, mantém a contagem de tentativas). Outros estados devolvem `VIDEO_DOWNLOADS_JOB_STATE_INVALID`; outro household recebe `VIDEO_DOWNLOADS_JOB_NOT_FOUND`. Testes unitários do serviço e do controlador; sem alteração de esquema.

Sexto incremento: progresso na fila em memória. `DownloadRequest.reportProgress` (opcional) permite ao adaptador informar bytes transferidos e total conhecido; `JobRunner` guarda a percentagem (`progress`, `domain/download-progress.ts`) enquanto a tarefa está em curso, fixa 100 ao concluir, ignora relatórios tardios após cancelamento e limpa o valor ao voltar a pôr a tarefa em fila. Sem total conhecido o progresso fica `null`. O adaptador yt-dlp ainda não envia progresso, a progressão não é persistida nem exposta por rota. Testes em `application/job-runner-progress.spec.ts`, com porta falsa.

Sétimo incremento (sem ligação ao arranque): `infrastructure/temp-file-sweeper.ts`, remoção de ficheiros temporários antigos. Percorre a raiz recursivamente com `lstat`, nunca segue ligações simbólicas (remove a ligação, nunca o alvo), recusa caminhos relativos e trata raiz inexistente como nada a limpar. A seleção vem de `domain/temp-cleanup.ts`. Testes com diretório temporário real em `infrastructure/temp-file-sweeper.spec.ts`. Ainda não é chamado no arranque da aplicação.

**Objetivo:** descarregar vídeos quando o utilizador tem direitos ou autorização para o fazer, com fila, progresso e histórico.

**Desenvolvimento:** implementar o fluxo, fila e adaptadores para fontes e conteúdo cujo download seja permitido. Verificar requisitos legais, licenças e termos aplicáveis antes de ativar cada fonte concreta; não bloquear o restante módulo por uma fonte indisponível. Não contornar DRM nem controlos de acesso. A execução da ferramenta externa pode vir a ser um processo próprio (ADR-0052, ponto 8).

**Regras da estrutura** ([ADR-0052](../../../../../docs/decisions/ADR-0052-estrutura-multi-aplicacoes.md)):

- Rotas em `/api/v1/video-downloads/...`; tabelas no esquema PostgreSQL `video_downloads`; modelos em `apps/api/prisma/video-downloads.prisma`.
- Entrada pública em `index.ts` e manifesto em `manifest.ts`. Tarefas em segundo plano em `jobs/`, nunca dentro de um pedido HTTP.
- Credenciais de serviços externos ficam na plataforma, não nas tabelas desta aplicação.
- Testes de integração em `apps/api/test/integration/video-downloads/`.
- Textos em `packages/i18n/locales/pt-PT/video-downloads.json` e `errors-video-downloads.json`.
- Interface em `apps/web/src/modules/video-downloads/`.
- Outras aplicações só importam de `index.ts` desta pasta. Esta aplicação não importa o interior de nenhuma outra.
- Toda a tabela privada tem `household_id`; teste negativo de isolamento obrigatório.

**Comandos:** `pnpm --filter @home-erp/api test`, `pnpm --filter @home-erp/api typecheck`, `pnpm --filter @home-erp/api lint`.

**Ficheiros partilhados (uma linha, no fim):** `apps/api/src/app.module.ts`, `packages/i18n/src/index.ts`, `apps/api/prisma/*.prisma`, `apps/api/prisma/core.prisma`.

Sétimo incremento: `DownloadJobExecutor.cancelRunning` cancela uma tarefa em curso iniciada neste processo. Aborta o `signal` da porta, grava `cancelled` e ignora o resultado tardio do adaptador (a tarefa não passa a `completed`). Só atua sobre tentativas do próprio household; devolve `not-running` nos restantes casos. Ainda não há rota HTTP para isto nem ligação entre a fila persistida e o `JobRunner` em memória. Testes em `application/job-executor.spec.ts`, com porta falsa.
