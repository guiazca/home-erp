# 18 — Relatório final

Auditoria técnica independente do módulo financeiro do Home ERP.
Referência: `origin/main` em `0f8d6547bc31705a53afafd9d120b4c65e566a1a`. Data: 26/12/2026.

## 1. Veredito

**REPROVADO para instalação em produção neste commit.**

Há três defeitos de severidade alta, dois deles confirmados por execução contra PostgreSQL e um por
teste de componente:

- **FIN-001**: corrigir o valor de uma despesa importada e reimportar o mesmo extrato regista a
  despesa duas vezes.
- **FIN-002**: uma compra a prestações repetida (duplo clique, nova tentativa depois de falha de
  rede) cria um segundo plano completo. Observado: 2400,00 de dívida para uma compra de 1200,00.
- **FIN-046**: escrever um valor no formulário de edição de recorrências derruba a aplicação a meio
  da escrita.

Os dois primeiros gravam dinheiro que não existe, em fluxos de uso corrente, sem aviso. É esse o
motivo do veredito, e é um motivo estreito: **não foi encontrado nenhum defeito P0**, não foi
encontrado nenhum erro de cálculo, nenhuma fuga entre households e nenhuma perda de dados. As três
correções são pequenas (horas cada). Com a etapa 1 do [plano](16-REMEDIATION-PLAN.md) concluída e os
testes de regressão a passar, o veredito desta auditoria passaria a «aprovado com ressalvas», sendo
as ressalvas as dez issues P2.

## 2. Notas por área

Escala de 0 a 10. Cada nota remete para o documento que a sustenta.

| Área | Nota | Fundamento |
| --- | --- | --- |
| Arquitetura | 8 | um só caminho de escrita no livro; saldo nunca gravado; domínio puro separado. Invariantes só na aplicação. [03](03-ARCHITECTURE-REVIEW.md) |
| Qualidade do código | 7,5 | tipado com rigor, sem atalhos; um ficheiro de 1751 linhas, estruturas sem uso, `pnpm lint` falha na raiz. [04](04-CODE-QUALITY-REVIEW.md) |
| Regras de negócio | 7 | núcleo correto e testado; falhas no cruzamento entre funcionalidades; fatura de serviço sem ciclo de vida. [05](05-BUSINESS-RULES-REVIEW.md) |
| Precisão monetária | 9 | `Decimal(20,6)`, `decimal.js`, texto na API e no cliente, divisão em unidades mínimas. Nenhum erro de cálculo encontrado. [06](06-FINANCIAL-INTEGRITY-REVIEW.md) |
| Transações, concorrência e idempotência | 6,5 | locks ordenados e testados com rondas; idempotência opcional e ausente nas prestações. [06](06-FINANCIAL-INTEGRITY-REVIEW.md) |
| Base de dados | 7 | 50 migrations aplicam e coincidem com o schema; sem triggers; CHECKs desiguais. [07](07-DATABASE-REVIEW.md) |
| Segurança | 8 | guard com falha fechada, household nunca vindo do cliente, SQL parametrizado, logs limpos. `NODE_ENV` não validado. [08](08-SECURITY-REVIEW.md) |
| Auditoria e rastreabilidade | 6,5 | completa para movimentos; sem valores no resto, sem id do pedido, alterável na base de dados. [08](08-SECURITY-REVIEW.md), FIN-021 |
| Frontend | 6,5 | dinheiro e datas exemplares, sem regras no cliente; um erro de render derruba a aplicação; cache mantida ecrã a ecrã. [09](09-FRONTEND-REVIEW.md) |
| Backend e contratos | 8 | validação estrita, erros tipados; algumas respostas são a linha do Prisma. [10](10-BACKEND-REVIEW.md) |
| Datas e fusos | 8,5 | datas civis, «hoje» no fuso do household; três cortes de data errados no web. [10](10-BACKEND-REVIEW.md), [09](09-FRONTEND-REVIEW.md) |
| Desempenho | 7 | sem medição; nada observado; leituras que crescem com o histórico. [11](11-PERFORMANCE-REVIEW.md) |
| Erros e observabilidade | 7 | `problem+json` com código estável; correlação não chega à auditoria; sem métricas. [10](10-BACKEND-REVIEW.md) |
| Testes | 7,5 | 4912 testes passam; integração de boa qualidade; três P1 passaram por ela. [12](12-TEST-COVERAGE-REVIEW.md) |
| Completude funcional | 6,5 | cerca de 15 funcionalidades ausentes e 6 parciais numa matriz de 80. [13](13-FUNCTIONAL-MATRIX.md), [14](14-MISSING-FEATURES.md) |
| **Global** | **7,4** | média simples das quinze áreas |

A documentação do projeto (ADR, guias de operação) foi usada como fonte e mostrou-se fiel ao código
nos pontos confrontados, mas não foi auditada como área própria e não recebe nota.

## 3. Indicadores

| Indicador | Valor |
| --- | --- |
| Issues | 60 |
| P0 / P1 / P2 / P3 / P4 | 0 / 3 / 10 / 30 / 17 |
| Confirmadas por execução | 5 (FIN-001, 002, 003, 046, 045) |
| Submódulos financeiros | 22 |
| Código de produção financeiro (API) | 120 ficheiros, 23 094 linhas |
| Código de produção financeiro (web) | 62 ficheiros, 14 255 linhas |
| Rotas financeiras | cerca de 141 |
| Migrations | 50, aplicadas sem erro; schema sem diferenças |
| Testes executados | 4912, nenhum falhou |
| Testes E2E | 256, não executados |
| Cobertura de linhas, financeiro, integração | 93,6 % |
| Cobertura de linhas, financeiro, unitários | 65,4 % |
| `typecheck`, `build`, `pnpm -r lint` | passam |
| `pnpm lint` (raiz) | falha (FIN-045) |

## 4. Os principais riscos

1. **Duplicação silenciosa de registos** onde duas funcionalidades se cruzam: FIN-001, FIN-002,
   FIN-006, FIN-007.
2. **Invariantes do livro só na aplicação** (FIN-005): qualquer escrita fora do `LedgerService`,
   incluindo uma migration de dados ou uma intervenção manual, pode desequilibrar o livro sem que
   nada o recuse.
3. **Objeto sem ciclo de vida**: uma fatura de serviço errada não se corrige nem se anula (FIN-004).
4. **Robustez do web**: sem `ErrorBoundary`, mensagens do servidor perdidas, cache desigual
   (FIN-046 a FIN-049).
5. **Testes que não cruzam funcionalidades** (FIN-028): é a causa comum de os três P1 terem passado.

## 5. O que está bem feito

- Livro de partidas dobradas com soma zero exata por moeda e um só ponto de escrita.
- Saldos sempre derivados dos lançamentos: não há saldo gravado que possa divergir.
- Nada se apaga: cancelar guarda fotografia, motivo e autor; corrigir é cancelar e relançar na mesma
  transação.
- Dinheiro em decimal exato de ponta a ponta, incluindo no browser.
- Concorrência tratada com locks de ordem escrita e testada com rondas repetidas contra PostgreSQL.
- Isolamento entre households imposto no guard e verificado com testes negativos.
- Importação que nunca adivinha o formato de data nem converte moeda a 1:1.

## 6. Remediação e testes

Plano em sete etapas em [16-REMEDIATION-PLAN.md](16-REMEDIATION-PLAN.md); todas as 60 issues têm
etapa atribuída. Plano de testes em [17-TEST-PLAN.md](17-TEST-PLAN.md). A etapa 1 (três correções de
horas cada, com teste de regressão primeiro) é a condição para rever o veredito.

## 7. Limitações desta auditoria

- **Nada foi verificado num browser** e os testes E2E não foram executados.
- **Não foi feito teste de atualização com dados**; as migrations só foram aplicadas a uma base
  vazia.
- **Não houve medição de desempenho.**
- **Não lidos**: `platform/backup`, `maintenance`, `system`, `health`, a maior parte de `oauth`,
  parte de `auth`, e `server.ts`, `config.ts` e `projections.ts` do servidor MCP.
- **Muitos ficheiros de teste foram avaliados pelos títulos** e por pesquisa de padrões, não pela
  leitura do corpo.
- **Os tipos de resposta do web** só foram comparados com o backend em três casos.
- **As auditorias anteriores e `docs/reports/` não foram lidos**, de propósito. Pode haver
  sobreposição com achados já conhecidos.
- Das 60 issues, 5 foram confirmadas por execução; as restantes assentam em leitura do código, com a
  classe de evidência indicada em cada uma.
- A análise foi repartida por cinco revisões parciais em paralelo e depois consolidada; os achados
  P1 e P2 foram reconfirmados no código antes de entrarem no catálogo, os P3 e P4 por amostra.

Lista completa em [00-AUDIT-PROGRESS.md](00-AUDIT-PROGRESS.md), secção 5.

## 8. Próximo passo

Esta auditoria só produziu documentos. Nenhum código da aplicação, schema, dependência ou dado foi
alterado. A implementação das correções aguarda autorização do proprietário.
