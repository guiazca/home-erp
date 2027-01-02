# Descarregador de vídeos (API)

**Chave:** `video-downloads` · **Issue de origem:** [#25](https://github.com/guiazca/home-erp/issues/25) (fechada; texto em [backlog de ideias](../../../../../docs/plans/23-ideias-backlog.md))
**Estado:** completo para YouTube e Instagram com o `yt-dlp` e o `ffmpeg` incluídos na imagem da API; testado com processo simulado, nunca contra as fontes reais. A revisão dos termos de cada fonte está por validar (issue #25).

- **Pedido** (`application/job-service.ts`, `domain/source-url.ts`): só endereços `https` das fontes ativas (`enabled-providers.ts`). Um só pedido ativo ou concluído por vídeo e formato em cada agregado, garantido por um índice único parcial.
- **Execução** (`jobs/`, `application/job-executor.ts`): o worker corre no processo da API, com `VIDEO_DOWNLOADS_WORKER=on`, `VIDEO_DOWNLOADS_YTDLP` e `VIDEO_DOWNLOADS_DIR`; opcionais `VIDEO_DOWNLOADS_CONCURRENCY` (1 a 4, por omissão 2) e `VIDEO_DOWNLOADS_STORAGE_BUDGET_BYTES` (espaço por agregado; os descarregamentos em curso reservam a sua parte).
- **Ferramenta** (`infrastructure/ytdlp-adapter.ts`): argumentos em vetor, sem shell; sem listas, `--exec` nem transmissões em direto. Parada ao fim de duas horas, ao passar o dobro do limite em disco, ao cancelar ou em manutenção, com todos os processos que arrancou. O motivo da falha vai para o registo do servidor sem endereços.
- **Ficheiros:** `tmp/` durante o descarregamento (esvaziada no arranque) e `done/<id>/` depois. Remover o pedido apaga o ficheiro.
- **Arranque:** o que ficou a meio volta à fila, até três tentativas.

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

Décimo segundo incremento: duplicados. `VideoDownloadJobService.enqueue` recusa um pedido quando o mesmo household já tem, para o mesmo URL normalizado e formato, uma tarefa em `queued`, `running` ou `completed`. Tarefas `failed` ou `cancelled` não bloqueiam um novo pedido. O controlador responde `409` com `messageCode: VIDEO_DOWNLOADS_JOB_DUPLICATE` e o `jobId` existente. Sem alteração de esquema; a verificação lê a lista do próprio household. Testes no serviço e no controlador.

Décimo terceiro incremento: orçamento de armazenamento por household no executor persistido. `DownloadJobExecutorDeps.storageBudgetBytes` (opcional, sem valor por omissão) limita os bytes de tarefas `completed` do mesmo household. Antes do descarregamento, o limite de cada tentativa passa a ser o menor entre o limite por tarefa e o orçamento restante; sem orçamento restante a tarefa falha com `storage-full` sem chamar a porta. Só tarefas `completed` contam para o orçamento. Ainda não está ligado à configuração do módulo (`video-downloads.module.ts` não lhe passa valor), por isso não altera o comportamento em execução. Testes em `application/job-executor-storage-budget.spec.ts`, com porta falsa.

Décimo quarto incremento: orçamento de armazenamento por household ligado à configuração. `VIDEO_DOWNLOADS_STORAGE_BUDGET_BYTES` (opcional, inteiro positivo em bytes) passa a `storageBudgetBytes` do executor persistido. Sem a variável, não há orçamento (comportamento anterior). Valores inválidos (zero, negativos, decimais, notação científica) impedem o arranque com `VIDEO_DOWNLOADS_CONFIG_INVALID`. Testes em `jobs/worker-config.spec.ts`. Continua por fazer: gestão dos ficheiros produzidos, testes de integração com PostgreSQL, interface e registo de navegação (decisões do proprietário pendentes).

Décimo quinto incremento: o módulo passa a ser utilizável de ponta a ponta. `best` junta a melhor imagem até 1080p com o som (MP4) e `audio` extrai M4A; o título vem da fonte (`title`, migração `20261229210000_video_downloads_title`). Cada ficheiro concluído fica em `done/<id da tarefa>/`. Rotas novas: `GET .../jobs/:id/file` (sempre anexo) e `DELETE .../jobs/:id` (apaga o ficheiro e a tarefa; só estados finais). A lista indica `enabled` e, por tarefa, `hasFile`. O yt-dlp e o ffmpeg estão na imagem da API. O adaptador foi corrido com o yt-dlp 2026.12.12 real contra vídeos sintéticos servidos localmente; **não foi corrido contra o YouTube nem o Instagram**.

Formato `p720`: vídeo até 720p com o mesmo som (MP4), para ficheiros mais pequenos. Os formatos conhecidos estão em `FORMAT_ARGS` no adaptador (`best`, `p720`, `audio`); a interface oferece os três. Testes em `infrastructure/ytdlp-adapter.spec.ts` e na página da interface.

Incremento de pré-visualização (só domínio, sem rota): `domain/video-metadata.ts` converte o JSON do `yt-dlp --dump-single-json` em título, duração, miniatura (só https) e alturas disponíveis. Ainda não está ligado a nenhuma rota nem à interface; a chamada ao yt-dlp para obter esse JSON fica para o passo seguinte. Testes em `domain/video-metadata.spec.ts`.
