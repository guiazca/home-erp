# 01 — Sumário executivo

Auditoria técnica independente do módulo financeiro do Home ERP, sobre `origin/main` em `0f8d6547`,
feita em 26/12/2026. Só produziu documentos: nenhum código, schema ou dado foi alterado.

## Veredito

**REPROVADO para instalação em produção neste commit**, por três defeitos de severidade alta. Não
há nenhum defeito crítico (P0). As três correções são pequenas; depois delas o veredito passaria a
«aprovado com ressalvas».

## Os três defeitos que decidem o veredito

| Issue | O que acontece | Como foi confirmado |
| --- | --- | --- |
| FIN-001 | Corrigir o valor de uma despesa importada e reimportar o mesmo extrato regista a despesa duas vezes | execução contra PostgreSQL |
| FIN-002 | Uma compra a prestações repetida cria um segundo plano: 2400,00 de dívida para uma compra de 1200,00 | execução contra PostgreSQL |
| FIN-046 | Escrever um valor no formulário de edição de recorrências derruba a aplicação | teste de componente |

## Números

| | |
| --- | --- |
| Issues | 60: 0 P0, 3 P1, 10 P2, 30 P3, 17 P4 |
| Testes executados | 4912, nenhum falhou (E2E não executados) |
| `typecheck`, `build`, lint por pacote | passam |
| `pnpm lint` na raiz | falha (FIN-045) |
| Migrations | 50 aplicadas numa base vazia; schema sem diferenças |
| Cobertura de linhas do financeiro (integração) | 93,6 % |
| Nota global | 7,4 em 10 |

## O que está sólido

Livro de partidas dobradas com soma zero exata e um só ponto de escrita; saldos sempre derivados dos
lançamentos; nada se apaga; dinheiro em decimal exato de ponta a ponta; concorrência testada contra
PostgreSQL; isolamento entre households imposto no guard. **Não foi encontrado nenhum erro de
cálculo, nenhuma fuga de dados entre households e nenhuma perda de dados.**

## Onde estão os problemas

1. **No cruzamento entre funcionalidades**: correção contra importação, documento fiscal contra
   extrato, emparelhamento contra cancelamento. Cada funcionalidade está certa sozinha.
2. **Idempotência por formulário** em vez de por plataforma: opcional na API, ausente nas prestações.
3. **Garantias só na aplicação**: a base de dados não impede um livro desequilibrado nem a alteração
   do trilho de auditoria.
4. **Faturas de serviço sem ciclo de vida**: não se corrigem nem se anulam.
5. **Robustez do web**: sem barreira de erros, mensagens do servidor perdidas, cache desigual.

## O que fazer

A etapa 1 do [plano de remediação](16-REMEDIATION-PLAN.md) são três correções de horas cada, com o
teste de regressão escrito primeiro. As etapas 2 a 7 tratam as restantes 57 issues por ordem de
risco. Vinte e duas dúvidas de produto esperam decisão do proprietário
([14](14-MISSING-FEATURES.md), secção 3); seis delas bloqueiam correções.

## O que esta auditoria não cobriu

Nada foi verificado num browser; os E2E não correram; não houve medição de desempenho nem teste de
atualização com dados; parte da plataforma (cópias de segurança, manutenção, OAuth) não foi lida; as
auditorias anteriores não foram consultadas, de propósito. Pormenor em
[18-FINAL-REPORT.md](18-FINAL-REPORT.md), secção 7.

## Documentos

| N.º | Documento |
| --- | --- |
| 00 | [Progresso e método](00-AUDIT-PROGRESS.md) |
| 02 | [Inventário](02-MODULE-INVENTORY.md) |
| 03 | [Arquitetura](03-ARCHITECTURE-REVIEW.md) |
| 04 | [Qualidade do código](04-CODE-QUALITY-REVIEW.md) |
| 05 | [Regras de negócio](05-BUSINESS-RULES-REVIEW.md) |
| 06 | [Integridade financeira](06-FINANCIAL-INTEGRITY-REVIEW.md) |
| 07 | [Base de dados](07-DATABASE-REVIEW.md) |
| 08 | [Segurança](08-SECURITY-REVIEW.md) |
| 09 | [Frontend](09-FRONTEND-REVIEW.md) |
| 10 | [Backend](10-BACKEND-REVIEW.md) |
| 11 | [Desempenho](11-PERFORMANCE-REVIEW.md) |
| 12 | [Testes e cobertura](12-TEST-COVERAGE-REVIEW.md) |
| 13 | [Matriz funcional](13-FUNCTIONAL-MATRIX.md) |
| 14 | [Funcionalidades ausentes e dúvidas](14-MISSING-FEATURES.md) |
| 15 | [Catálogo de issues](15-ISSUES-BACKLOG.md) |
| 16 | [Plano de remediação](16-REMEDIATION-PLAN.md) |
| 17 | [Plano de testes](17-TEST-PLAN.md) |
| 18 | [Relatório final](18-FINAL-REPORT.md) |
