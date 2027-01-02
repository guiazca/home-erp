# Central de alertas (plataforma)

Um alerta é um facto que é verdade agora. Ver [ADR-0066](../../../../../docs/decisions/ADR-0066-central-de-alertas.md).

- `alert-source.ts`: o contrato de uma fonte (`app`, `collect`) e a lista fechada de tipos (`ALERT_KINDS`).
  Um tipo novo exige também a tradução na web (`apps/web/src/platform/alerts/alert-text.ts`).
- `alert-sources.ts`: o registo, uma fonte por aplicação. Registar duas é erro.
- `alert-plan.ts`: a comparação pura entre o que a fonte diz e o que está gravado (criar, atualizar, fechar,
  reabrir e apagar leituras). Sem base de dados nem relógio.
  Recusa a recolha inteira se um rascunho trouxer um tipo fora da lista, uma rota que não comece por «/»
  ou uma chave vazia ou com mais de 300 caracteres: a fonte conta como falhada e nada é fechado.
- `alerts.service.ts`: a lista (por ler primeiro, no máximo 200), a marcação como lido e a aplicação do plano
  sob um bloqueio do agregado.
- `alert-collector.ts`: de 5 em 5 minutos, por agregado, sem correr no arranque, sem correr em manutenção.
  Uma fonte que falha não fecha os seus alertas. Limpa alertas fechados há mais de 90 dias. A limpeza também não corre em manutenção.
- `platform-alert-source.ts`: a fonte da própria plataforma (app `platform`, sempre ativa e sempre listada): senha trocada, acesso dado a uma IA (token de API, OAuth), aparelho novo e tarefas de fundo que desistiram.
- `alerts.controller.ts`: `GET /alerts` e `POST /alerts/read`. Sem acesso para credenciais de IA.

Fontes existentes: `modules/finance/alerts` (inclui investimentos a vencer), `modules/price-tracking/alerts`, `modules/game-deals/alerts`, `modules/mail/alerts` (Gmail a religar, só ao titular) e `modules/video-downloads/alerts` (vídeos falhados).
Uma chave nova é única no agregado: as fontes prefixam-nas pelo tipo.
