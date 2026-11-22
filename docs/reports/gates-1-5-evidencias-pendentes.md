# Gates 1–5 — evidências pendentes de aprovação

**Data:** 22 de novembro de 2026
**Natureza:** inventário de evidências. **Nenhum Gate de 1 a 5 está declarado
concluído.** Só existe relatório formal do [Gate 0](gate-0-report.md). Este
documento não aprova nada: lista o que cada Gate exige
([00-roadmap-gates.md](../plans/00-roadmap-gates.md)), o que o repositório
mostra hoje ([01-current-state.md](../operations/01-current-state.md)) e o que
falta para o proprietário poder aprovar.

Legenda: **Existe** = há código e testes que cobrem o critério, mas **não** há
relatório de Gate nem aprovação do proprietário; **Falta** = não há evidência no
repositório.

| Gate | Critério de aprovação | Indícios no repositório | Falta para aprovar |
| --- | --- | --- | --- |
| **1** Skeleton | Ambiente reproduzível a partir de clone limpo; CI verde; relatório de reprodução | Monorepo, Compose, health, smoke tests, `pnpm check:full` | Relatório de reprodução a partir de clone limpo; evidência de CI verde; confirmação do scope `workflow` |
| **2** Identidade | **Testes negativos de isolamento entre households**; relatório de segurança | Isolamento verificado por testes negativos (unitários, integração e smokes com dois households); sessões com hash; Argon2id | Relatório de segurança; evidência de CSRF, rate limiting, revogação e expiração; decisões do proprietário: recuperação de conta, papéis, MFA. **Autorização por papel não existe** |
| **3** Financeiro core | Cálculos exatos, histórico preservado, isolamento mantido; cenários reproduzíveis | Dinheiro em `decimal` (ADR-0013), partida dobrada, cancelamento com revisão, multimoeda, testes de integração PostgreSQL | Relatório com cenários reproduzíveis; revisão do escopo pelo estudo F1-FIN; metas simples (escopo do Gate) **não implementadas** |
| **4** Importação | Importações idempotentes e rastreáveis; relatório de reconciliação | CSV com pré-visualização, deduplicação, auditoria, outbox (ADR-0011); correção de confirmação simultânea no PR #17 | Relatório de reconciliação; testes de falhas parciais e reprocessamento documentados; ficheiros inválidos |
| **5** MVP operacional | **Restore completo num ambiente limpo**; checklist de segurança; release candidata | Backup/restauro testados em Docker local ([09](../operations/09-backup-e-restauracao.md)); pacote de produção | Restore demonstrado em ambiente limpo **real** (não validado no OnPromise nem em Debian 13); checklist de segurança; RPO/RTO; destino e chave dos backups; relatório de restore |

## Pendências transversais

1. Testes de frontend: só existem para helpers de formatação (PR #19); sem testes de componentes ou fluxos.
2. Papéis e permissões (OWNER/ADMIN/MEMBER/VIEWER) por decidir; hoje todos os membros do household têm o mesmo acesso.
3. Sem verificação operacional no host real; as imagens `linux/amd64` foram construídas mas a stack não foi executada em amd64.
4. Os PRs #16–#18 corrigem defeitos de concorrência e integridade do financeiro e ainda não estão integrados.

## Como fechar

Para cada Gate, o agente prepara o relatório de evidências a partir deste
inventário e o proprietário decide a aprovação. Até lá, a exceção do
[Gate 5B](../plans/08-proposta-gate-investimentos-br.md) é a única autorização de
trabalho em paralelo, e só com dados fictícios.
