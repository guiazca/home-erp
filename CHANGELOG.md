# Changelog

Todas as alterações relevantes deste projeto são registadas neste ficheiro.

O formato segue [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/) e o
projeto adere a [Semantic Versioning](https://semver.org/lang/pt-BR/). Enquanto o
MVP não estabilizar, o projeto permanece em `0.x` e a API é considerada instável.

## [Não lançado] — 0.3.0 em desenvolvimento (issue #7)

### Orçamentos mensais (2.ª entrega)

- Limite por (mês, categoria, **moeda**); estado e totais **por moeda**, sem somar EUR e BRL. Migration `20261122120000_budget_lines_per_currency`.
- `PUT /budgets/limits` e `DELETE /budgets/limits` (auditados com valor anterior/novo). **Removido** `POST /budgets`; `GET /budgets/status` devolve `byCurrency[]`.
- Alertas aos 80% e 100% sobre o gasto efetivo (antes 85%/>100% incluindo o comprometido). O gasto passa a ser filtrado por moeda (antes somava moedas diferentes).
- Página de Orçamentos: navegação de meses, barras de progresso, criar/editar/eliminar limites. Regras e limitações em `docs/operations/12-orcamentos-mensais.md`.

## [0.2.0] — 2026-11-22 (PR #6; imagens não publicadas)

Pendente de validação na instalação definitiva: ver `docs/operations/11-pendente-validacao-0.2.0.md`.

### Alterado

- **Parcelamentos:** a 1.ª parcela entra na fatura do ciclo da compra (conforme o dia de fecho do cartão), não na seguinte; `firstStatementMonth` permite ajustá-la. Ver `docs/operations/08-regra-parcelamentos.md`. Dados antigos não são alterados.
- Pagamento de fatura sem `statementId` vai para a fatura mais antiga em dívida e é recusado acima do que falta.
- Recorrências `DAILY` passam a ser recusadas (o cálculo de vencimentos não as suportava).
- `restore-isolated.sh`, `backup.sh`, `verify-backup.sh`: modo direto (sem Docker), conjunto `.partial` renomeado só depois de verificado, ficheiros copiados antes da base.

### Adicionado

- Configurações → Backup e Restauração (serviço auxiliar `backup-agent`, API autenticada, modo de manutenção, `recover.sh`). Ver `docs/operations/09-backup-e-restauracao.md`.
- Ecrãs de Recorrências (criar, editar, pausar, reativar, próximos vencimentos) e de Contas de serviços (fornecedores, faturas, histórico, comparação); `PATCH /recurring/:id`.
- Administrador da instância e controlo do cadastro público (migration `instance_settings`); backups com metadados de compatibilidade e recusa de restauros incompatíveis; o serviço de backup recebe um ficheiro de ambiente próprio, sem `SESSION_SECRET`.
- Exportação CSV com botão: simples (uma linha por transação) ou contabilística, com filtros.

## [Não publicado — fundação]

### Adicionado

- Fundação documental do Gate 0: constituição do projeto, princípios de
  arquitetura, invariantes de segurança, política de dados, protocolo de mudança,
  definição dos Gates e política de commits e revisão.
- Dossier de arquitetura, fronteiras de módulos, fluxos de dados, estratégia de
  API e estratégia de frontend.
- Catorze ADRs iniciais cobrindo arquitetura, stack, contratos, autenticação,
  storage, processamento assíncrono, identificadores, precisão monetária e
  localização do repositório.
- Threat model inicial, classificação de dados e política de segredos.
- Descoberta do ambiente de desenvolvimento e documento de estado atual.
- Roadmap por Gates, plano do Gate 1, escopo do MVP e registo de riscos.
- Script de verificação de segredos.

---

Ainda não existe versão publicada. A primeira tag será criada quando o Gate 1
for aprovado.
