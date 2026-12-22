# Registo de Decisões

Cada decisão estrutural do projeto tem um ADR. Um ADR aceite **não é editado para
mudar a decisão** — cria-se um novo ADR que o substitui, e o antigo passa a
`Substituído`, com ligação para o novo.

Ver [Protocolo de Mudança](../constitution/05-change-protocol.md) para saber quando
um ADR é obrigatório.

## Estados

| Estado | Significado |
| --- | --- |
| `Proposto` | Em discussão, ainda não vinculativo |
| `Aceite` | Vinculativo |
| `Rejeitado` | Considerado e recusado; o registo evita rediscutir |
| `Substituído` | Já não vigora; aponta para o ADR que o substitui |
| `Descontinuado` | Deixou de ser relevante sem substituição |

## Índice

| ADR | Título | Estado | Gate |
| --- | --- | --- | --- |
| [0001](ADR-0001-modular-monolith.md) | Monólito modular em vez de microserviços | Aceite | 0 |
| [0002](ADR-0002-nestjs-backend.md) | NestJS e TypeScript no backend | Aceite | 0 |
| [0003](ADR-0003-react-vite-frontend.md) | React, TypeScript e Vite no frontend | Aceite | 0 |
| [0004](ADR-0004-postgresql.md) | PostgreSQL como base de dados única | Aceite | 0 |
| [0005](ADR-0005-prisma-orm.md) | Prisma para acesso a dados e migrations | Aceite | 0 |
| [0006](ADR-0006-rest-over-graphql.md) | REST com OpenAPI; GraphQL rejeitado | Aceite | 0 |
| [0007](ADR-0007-pnpm-workspaces-monorepo.md) | Monorepo com pnpm workspaces, sem Nx nem Turborepo | Aceite | 0 |
| [0008](ADR-0008-generated-api-client.md) | Cliente da API gerado do OpenAPI, sem DTOs partilhados | Aceite | 0 |
| [0009](ADR-0009-internal-session-auth.md) | Autenticação interna com sessões, preparada para OIDC | Aceite | 0 |
| [0010](ADR-0010-filesystem-storage-adapter.md) | Storage em filesystem através de um adapter | Aceite | 0 |
| [0011](ADR-0011-postgres-outbox-worker.md) | Outbox em PostgreSQL para tarefas duráveis, sem Redis | Aceite | 0 |
| [0012](ADR-0012-uuidv7-identifiers.md) | UUIDv7 gerado pela aplicação como identificador | Aceite | 0 |
| [0013](ADR-0013-decimal-money.md) | Precisão monetária com `numeric` e decimal | Aceite | 0 |
| [0014](ADR-0014-repository-location-and-visibility.md) | Localização do projeto e repositório privado | Aceite | 0 |
| [0015](ADR-0015-investments-brazil-ledger-integration.md) | Investimentos Brasil: sub-razão próprio ligado ao ledger a custo | **Proposto** (exige aprovação) | a definir |
| [0016](ADR-0016-release-management.md) | Versionamento semântico, canais e distribuição de releases | Aceite | — |
| [0017](ADR-0017-meal-benefit-cards.md) | Cartões alimentação/refeição como conta de valor armazenado no ledger | Aceite em princípio | 3 |
| [0018](ADR-0018-people-holders-and-invites.md) | Pessoas, titularidade e convites, separados da autenticação | Aceite (âmbito) | 2, 3 (extensão) |
| [0019](ADR-0019-refund-links.md) | Reembolsos como ligações analíticas entre um crédito e despesas, sem alterar o ledger | Aceite | 3 |
| [0020](ADR-0020-access-control.md) | Acessos: dois níveis, revogação por agregado, limites de login e recuperação de palavra-passe | Aceite | 2 (extensão) |
| [0021](ADR-0021-card-credit-and-card-lines.md) | Cartões de crédito: saldo a favor transportado; linhas, conciliação e movimentos antigos confirmados por uma pessoa | Aceite | 3 |
| [0022](ADR-0022-bill-settlement.md) | Dinheiro devolvido numa fatura paga: redução da fatura ou nova dívida, decidido por uma pessoa | Aceite | 3 |
| [0023](ADR-0023-contract-prices-and-informative-items.md) | Preços de contrato com data de vigência; faturas negativas informativas; cobranças descartadas com motivo | Aceite | 3 |
| [0024](ADR-0024-commitments-fees-and-provenance.md) | Uma fonte de compromissos; tarifas de transferência como despesa; proveniência das duas linhas importadas | Aceite | 3 |
| [0025](ADR-0025-persistent-credential-failures.md) | Os limites de autenticação sobrevivem a um reinício da API | **Proposto** | 2 |
| [0026](ADR-0026-lost-database-startup.md) | Uma instalação que perdeu a base de dados não arranca vazia | Aceite (28/11/2026) | Remediação |
| [0027](ADR-0027-recurring-lock-order.md) | Ordem única de bloqueios nas recorrências e na liquidação; um período, uma cobrança, sem migration | Aceite (28/11/2026) | Remediação |
| [0028](ADR-0028-unverified-version-acknowledgement.md) | Restaurar um backup cuja versão não se pode comparar exige reconhecimento explícito | Aceite (01/12/2026) | Remediação |
| [0029](ADR-0029-import-atomicity-per-movement.md) | Atomicidade por movimento nas importações, não por lote | Aceite (03/12/2026) | Remediação |
| [0030](ADR-0030-janelas-de-ligacao-de-importacao.md) | Janelas de dias da ligação de importação: 2, 3 e 5 dias, intencionais | Aceite (07/12/2026) | Remediação |
| [0031](ADR-0031-medicao-de-cobertura.md) | Medição de cobertura com `@vitest/coverage-v8` 3.2.7; sem limiar e fora do CI | Aceite (13/12/2026) | Fora de Gate (ferramenta) |
| [0032](ADR-0032-ordem-de-bloqueios-recuperacao-e-acesso.md) | Ordem de bloqueios entre ligações de recuperação, uso e retirada de acesso (CON-019, CON-020) | Proposto (13/12/2026) | Fora de Gate (correção de segurança durante o congelamento) |
| [0033](ADR-0033-decisoes-auditoria-cartoes-calendario.md) | Decisões da auditoria de cartões e calendário: sem cobranças retroativas; saldo negativo alimentação; limite informativo; ocorrências excluídas fora dos totais; datas partilhadas; vencidas até liquidação | Aceite (13/12/2026) | Fora de Gate (integridade) |
| [0034](ADR-0034-acesso-mcp-somente-leitura.md) | Acesso de clientes de IA por servidor MCP, só de leitura, com credencial de API revogável e ligada a um household | Aceite (19/12/2026); MCP-2 alterado pelo ADR-0038 | Gate 10 (parcial, só MCP de leitura) |
| [0035](ADR-0035-papeis-do-agregado.md) | Papéis do agregado: sem `ADMIN`; `OWNER` único atribui `MEMBER` e `VIEWER`; backup só com `OWNER` e administrador da instância | Aceite (18/12/2026) | 2 (extensão de ADR-0020) |
| [0036](ADR-0036-textos-e-codigos-de-erro.md) | Internacionalização dos textos do utilizador e códigos de erro (i18next, catálogo pt-PT, códigos de erro estáveis) | Proposto (18/12/2026) | — |
| [0037](ADR-0037-submissao-qr-pilha-de-documentos.md) | Submissão de QR fiscal por credencial de API, para uma pilha de documentos por rever (exceção ao ADR-0034, só esta rota) | Aceite (18/12/2026) | Gate 10 e documentos (#231) |
| [0038](ADR-0038-escrita-mcp-por-permissao.md) | Escrita pelo MCP aceite em princípio, uma ferramenta de cada vez, com permissão própria e só para áreas de revisão humana (resolve MCP-2 do ADR-0034) | Aceite (19/12/2026) | Gate 10 (fase 2) |
| [0044](ADR-0044-gestao-de-estado-no-frontend.md) | Gestão de estado no frontend: manter TanStack Query e estado local, sem Redux Toolkit por agora; proteção de alterações não guardadas com `useBlocker` após migração para router de dados (#155) | Aceite (19/12/2026); migração do router feita | Fora de Gate (arquitetura do frontend) |
| [0045](ADR-0045-ferramenta-e2e.md) | Ferramenta de testes E2E: Playwright escolhido; a dependência entra só após prova de conceito e nova aprovação | Aceite (19/12/2026) | Fora de Gate (ferramenta de teste) |
| [0048](ADR-0048-idioma-da-instalacao.md) | Idioma da instalação: uma definição da instância, escolhida pelo administrador no primeiro acesso e trocável nas configurações; só pt-PT com catálogo completo (complementa o ponto 4 do ADR-0036 apenas para este idioma) | Aceite (21/12/2026) | Fora de Gate (internacionalização, #449) |
| [0049](ADR-0049-desemparelhamento-reversivel-e-proveniencia.md) | Emparelhamento com registo próprio de pares, reversão por evento compensatório e snapshot completo (issue #112) | Proposto (22/12/2026) | Fora de Gate (integridade financeira; decisão de modelo) |

## Template

Novos ADRs partem de [adr-template.md](adr-template.md).
