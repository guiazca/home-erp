# Estado Atual

**Última atualização:** 26 de novembro de 2026
**Estado:** vertical financeiro funcional em desenvolvimento local. A última release é a `v0.3.0` (24/11/2026). A `main` local está em `0.4.0-alpha.0`, com trabalho de 25 e 26/11 **ainda não publicado** (sem push, tag ou imagens).

**Operação:** a 26/11/2026 o proprietário confirmou a validação do Home ERP no OnPromise no contexto da atualização para a Stable 0.3.0 ([comentário na #7](https://github.com/guiazca/home-erp/issues/7)). É uma **confirmação do proprietário**, sem verificação técnica independente, sem versão ou digests recolhidos e sem resultados teste a teste. A [lista de validação](11-pendente-validacao-0.2.0.md) não foi percorrida nem atualizada ponto a ponto. Nada do trabalho posterior à 0.3.0 está instalado.

> Este documento descreve **apenas o que existe**. Intenção futura vive em
> [docs/plans/](../plans/) e nos [ADRs](../decisions/). Nunca misturar os dois.

---

## O que corre hoje

```
pnpm setup && pnpm dev
→ PostgreSQL 17 em Docker, porta 5434
→ API em http://127.0.0.1:3333/api/v1
→ Frontend em http://127.0.0.1:5173
→ demo@home-erp.local / demonstracao-local-123
```

## Funcionalidades implementadas e verificadas

| Área | Estado |
| --- | --- |
| Registo, sessões, logout | Argon2id, token opaco com apenas o hash persistido |
| Isolamento por household | Verificado por testes negativos |
| Contas multimoeda e multipaís | Saldos derivados, nunca materializados; titular opcional por conta (membro do household); instituição e tipo nas vistas; saldo inicial editável só sem movimentos |
| Categorias hierárquicas | Criadas por omissão no registo |
| Receitas e despesas | Com beneficiário e etiquetas |
| Transferências | Incluindo entre moedas diferentes |
| Cartões de crédito | Ciclos, faturas, alocação por dia de fecho |
| Pagamento de fatura | Sem duplicar a despesa |
| Compras parceladas | Série ligada a origem única |
| Recorrências | Cobranças esperadas idempotentes; deteção de ausência |
| Faturas de consumo | Linhas, leituras de contador, mapa histórico |
| Decomposição de variação | Separa efeito de consumo de efeito de tarifa |
| Divergências | Determinísticas, com evidência e regra versionada |
| Financial Inbox | Fila unificada com resolver, adiar e ignorar |
| Dashboard | Saldos bancários, benefícios e fluxo do mês **por moeda** (nunca somadas); compromissos de 30 dias sem contar parcelas em duplicado; cartões |
| Relatórios multimoeda | `GET /reports/monthly` devolve totais por moeda original (EUR e BRL separados), valores por converter e, quando há taxa manual válida, resumo convertido com as taxas usadas; `GET /reports/balances` tem saldos por moeda; filtro por pessoa (`ownerMembershipId`) no mensal e nos saldos; taxas manuais em `/exchange-rates` e ecrã `/cambio` ([política](05-politica-cambio-relatorios.md)); relatório anual (`/reports/annual`, ecrã `/relatorio-anual`) também por moeda e com as mesmas taxas; nomes dos membros em `/auth/members`; ecrãs de relatório, importação, transações e regras verificados no browser; câmbio e conciliação com candidatos reais não |
| Pacote Docker de produção | `deploy/`: imagens multi-stage da API e do web (nginx), `compose.prod.yaml` (redes `backend` interna e `frontend`, volumes persistentes, healthchecks, migrations no arranque, API só-leitura/não-root), `gen-secrets.sh`, modelos do Infisical Agent, `backup.sh`/`verify-backup.sh`/`restore-isolated.sh`. Verificado em Docker Desktop (arm64) com os smoke tests através do nginx, persistência após reinício, backup e restauro isolado; imagens linux/amd64 construídas mas a stack não foi executada em amd64; **não** instalado em Debian 13 real. Guia: [06-instalacao-producao.md](06-instalacao-producao.md) |
| Categorização | Regras determinísticas (contém / começa por / igual) com CRUD (`/categorization/rules`, ecrã `/regras`), usadas na sugestão da importação; categoria alterável diretamente na lista de transações (`PATCH /transactions/:id/category`, auditado, uma transação de cada vez); proposta de regra após a correção, só criada com confirmação; nunca altera transações já registadas em massa |
| Emparelhamento de transferências | `GET /transfers/candidates` e `POST /transfers/pair` (ecrã `/conciliacao`): pares entre contas do mesmo household (mesmo montante e moeda, ≤3 dias; BRL/EUR só com taxa de relatório registada, ≤5 dias, ±10% da taxa), ambiguidades sinalizadas; confirmar cria uma transferência e cancela as duas originais (revisão + auditoria, numa só transação) |
| Importação CSV | Pré-visualização, deduplicação, confirmação humana; API e ecrã; deteção automática de Millennium BCP, Banco do Brasil e Bradesco, com validação de saldos dos extratos brasileiros e passo dedicado no ecrã (escolha da conta; só testado com fixtures sintéticas e com `scripts/smoke-test-import-brazil.sh` contra PostgreSQL local) |
| 0.2.0 — Parcelamentos | 1.ª parcela na fatura do ciclo da compra (`firstStatementMonth` para ajustar); pagamento sem fatura limitado; [regra e impacto nos dados antigos](08-regra-parcelamentos.md) |
| 0.2.0 — Backup e restauro | Configurações → Backup e restauração; serviço `backup-agent` sem socket Docker, destinos autorizados, agendamento, retenção, verificação, ensaio isolado, restauro com bloqueio e rollback, `recover.sh`. Testado em Docker local; **não validado no OnPromise**: [09](09-backup-e-restauracao.md) |
| 0.2.0 — Ecrãs | Recorrências (criar/editar/pausar/reativar), Contas de serviços (fornecedores, faturas, histórico, comparação), botão de exportação CSV (simples ou contabilística) |
| 0.2.0 — Instância | Administrador da instância (`instance_settings`, distinto dos papéis de household) e cadastro público abrir/fechar, persistente; backups só para o administrador da instância: [10](10-registo-de-utilizadores.md) |
| 0.3.0 — Contas e cartões (1.ª entrega, [PR #9](https://github.com/guiazca/home-erp/pull/9) integrado) | Editar, arquivar e reativar contas e cartões (API e ecrãs), com confirmação e auditoria. Contas/cartões arquivados mantêm saldo, movimentos, faturas e parcelas, mas não aceitam novos movimentos (verificação central no livro); um cartão arquivado continua a poder ser pago. Moeda e dias de fecho/vencimento do cartão não são editáveis. Verificado com PostgreSQL real (testes de integração `pnpm --filter @home-erp/api test:integration`, base descartável `*_it`), smoke HTTP com dois households (`scripts/smoke-test-account-card-management.sh`) e no browser (desktop e móvel). Corrigida uma corrida entre arquivar e um movimento em curso (`SELECT … FOR SHARE` no livro). Autorização por papel continua por fazer |
| Orçamentos mensais (0.3.0, 2.ª entrega, [PR #13](https://github.com/guiazca/home-erp/pull/13) integrado) | Limite por mês, categoria e moeda; gasto efetivo, disponível e percentagem por moeda (nunca soma EUR e BRL); alertas aos 80% e 100%; criar, editar e eliminar limites com auditoria; navegação de meses. Verificado com PostgreSQL real (testes de integração), auditoria funcional HTTP e browser (desktop e móvel). Regras e limitações: [12](12-orcamentos-mensais.md) |
| 0.3.0 — Correções de integridade ([#16](https://github.com/guiazca/home-erp/pull/16)–[#18](https://github.com/guiazca/home-erp/pull/18)) | Concorrência em faturas e cancelamentos, confirmação atómica de importações, tarifas de transferência e parcelas canceladas. Verificados na suíte consolidada de 26/11 |
| Investimentos Brasil — cadastro (Gate 5B, incremento 1, [PR #20](https://github.com/guiazca/home-erp/pull/20)) | Carteiras e ativos brasileiros com edição, arquivo, auditoria e isolamento; ecrã `/investimentos`. **Só cadastro.** Verificado de novo a 26/11 (integração e 52 verificações HTTP). Incrementos 2–5 não autorizados (faltam D2 dos enums e D4–D8, [ADR-0015](../decisions/ADR-0015-investments-brazil-ledger-integration.md)). Dados fictícios |
| Cartões alimentação/refeição (26/11, [#24](https://github.com/guiazca/home-erp/issues/24)) | Cadastro, carregamentos, compras, pagamento misto, estornos ligados, previsão mensal e saldos fora do dinheiro bancário; ecrã `/beneficios`. **Lacuna principal:** sem convites, só existe um titular identificável; sem permissões por titular; sem importação. [Estado e evidência](15-cartoes-alimentacao.md); modelo [ADR-0017](../decisions/ADR-0017-meal-benefit-cards.md) por confirmar |
| Contratos e fornecedores (26/11) | Gestão e arquivo de fornecedores; contratos com categoria, fixo/variável, desconto com validade e tolerância; histórico; débitos ligados a faturas; auditoria contrato × fatura × banco sem alertas repetidos; ecrã `/contratos`. [Estado, regras e lacunas](16-contratos-e-auditoria.md) |
| Release Management (24/11/2026, `main`) | Semver nos 4 pacotes (`0.3.0-alpha.0`), canais por pré-lançamento (`alpha`/`beta`/estável), `GET /api/v1/system/version` com token de serviço (404 sem `SYSTEM_INFO_TOKEN`), scripts `scripts/release/` (check, set-version, manifesto, notas do CHANGELOG), workflow `release.yml` (substitui `publish-images.yml`) com digests confirmados e GitHub Release. Verificado: testes unitários e imagem da API construída e consultada com PostgreSQL descartável. **Ciclo Development executado a 24/11/2026** (run 45432830493: imagens, digests, release `channel-development`, manifesto e download autenticado confirmados e coerentes com a imagem em execução). Beta `0.3.0-beta.1` e Stable `0.3.0` também publicadas e validadas (stack completa com as imagens publicadas, backup/restauro 136/136). Atualização de instalação real: [14 §8](14-contrato-releases.md), por executar. Contrato: [14](14-contrato-releases.md) |
| Lint | Regras de fronteira entre módulos aplicadas por ESLint |
| Deduplicação | Identificador externo, impressão digital, sinal fraco por janela |
| Auditoria | Escrita na mesma transação do facto de negócio |

## Evidência

Execuções de **26/11/2026** sobre a `main` local, em macOS (arm64) com PostgreSQL 17
em Docker local, só com dados sintéticos.

| Verificação | Resultado |
| --- | --- |
| Testes unitários | **403** API, **23** web, **88** backup-agent; 8 de release |
| Integração PostgreSQL (base descartável) | **113 passaram**, 17 `todo` (reembolsos, por implementar); 3 execuções seguidas |
| Smoke HTTP (12 scripts) e auditoria funcional, contra a API compilada | 13 conjuntos, **0 falhas e 0 respostas 5xx** (inclui 39 cartões alimentação, 25 contratos, 22 de `PATCH` com `null`, 172 de auditoria) |
| Browser (Chrome headless, 1280 px e 390 px) | Cartões alimentação (13 passos), contratos (6) e as 19 páginas: sem exceções de JavaScript, sem scroll horizontal, todos os campos com nome. Guião fora do repositório; **não é um teste E2E permanente**. Contraste, teclado e leitor de ecrã não verificados |
| Lint, typecheck, build, secret scan, `release:check` | Limpos |
| Migrations desde base vazia | Aplicam; sem desvio face ao `schema.prisma` |
| Atualização de base com dados | Base de desenvolvimento: 5 migrations aplicadas sobre 472 transações; contagens e soma de verificação das postings iguais antes e depois |
| Seed | Duas execuções com o mesmo resultado |

**Não executado a 26/11:** imagens Docker de produção, backup e restauro
(`scripts/test-backup-restore.mjs`), `scripts/test-registration.mjs`, linux/amd64.
As migrations novas **não foram testadas com backup e restauro**.

### Decomposição de variação, com os dados de demonstração

```
ELETRICIDADE          valor      consumo   €/kWh
2026-06               82,10      241 kWh   0,3407
2026-07               95,80      271 kWh   0,3535
2026-08              119,30      289 kWh   0,4128

Variação de julho para agosto: +23,50 (+24,53%)
  consumo      +5,57
  preço       +16,93
  impostos     +1,00
  por explicar  0,00
```

## O que NÃO existe

- Importação OFX, XLSX, CAMT ou MT940 — só CSV
- Conciliação geral de movimentos importados contra lançamentos existentes (a importação só sugere ligação)
- Anexos e documentos de contratos e faturas
- Convites e segundo membro do household; perfil do utilizador; pessoas sem login ([proposta](../plans/12-perfis-e-estrutura-familiar-proposta.md))
- Autorização por papel ou por titular
- Reembolsos ligados fora dos cartões alimentação ([desenho](../plans/10-reembolsos-desenho.md), por aprovar)
- Calendário financeiro ([desenho](../plans/11-calendario-financeiro-desenho.md), Gate 6)
- Operações e posições de investimento
- Auditoria automática de contratos; débito agregado de várias faturas
- Alertas com pergunta ao utilizador e explicação registada
- Histórico de consumo normalizado e gráficos
- Outbox worker a correr — a tabela existe, o consumidor não
- CI em pull requests ou na `main` (só existe o workflow de release, que corre lint, typecheck e testes)
- Testes end-to-end de browser no repositório
- Biblioteca de componentes e Storybook ([auditoria](../plans/13-design-system-proposta.md))

## Desenvolvimento diário autónomo

Uma rotina na cloud executa uma microtarefa por dia a partir de
[03-registo-diario.md](03-registo-diario.md), que é também o registo de progresso.

## Dívida técnica registada

| Item | Detalhe |
| --- | --- |
| Cliente da API escrito à mão | O [ADR-0008](../decisions/ADR-0008-generated-api-client.md) exige cliente **gerado** do OpenAPI. O atual é provisório |
| Papéis de membership não usados | O campo existe; a autorização por papel ainda não distingue |
| «Hoje» calculado em UTC | O dashboard, as recorrências e a auditoria usam a data UTC em vez do fuso do household; perto da meia-noite (sobretudo no Brasil) o dia pode ser outro |
| `bills.isPaid` | A coluna existe e nada a escreve; o pagamento deriva dos débitos ligados |
| Worker do outbox | Eventos podem ser escritos; nada os consome |
| Cobertura automatizada do frontend ainda parcial | 23 testes (formatação, login, contas, dashboard, cartões alimentação, contratos); restantes páginas sem testes |
| Orçamentos: melhorias futuras | Reembolsos importados a abater o gasto ([desenho](../plans/10-reembolsos-desenho.md)), limites em categorias principais, tarifa de transferência na análise. Ver [12](12-orcamentos-mensais.md) |

Disco do Mac (volume de dados), medido a 26/11/2026: 58% usado, 180 GiB livres.

## Repositório

`github.com/guiazca/home-erp`, privado, branch `main`.

**A proteção de branch não está ativa:** exige GitHub Pro em repositórios
privados. Só ficaram aplicados o squash merge exclusivo e a eliminação de branch
após merge. Ver
[política de commits](../constitution/07-commit-and-review-policy.md).

## Bloqueios

| Bloqueio | Afeta | Ação |
| --- | --- | --- |
| Sem CI em PRs | Regressões só são apanhadas localmente ou na release | Decidir um workflow de CI |
| Segundo membro impossível | Titularidade nos cartões alimentação (prazo 31/12) | Priorizar convites ([proposta](../plans/12-perfis-e-estrutura-familiar-proposta.md)) |
| Política de dados médicos indefinida | Gate 7 | Decisão do proprietário |
| RPO, RTO, destino e chave dos backups | Backups | Decisão do proprietário |

## Decisões pendentes do proprietário

1. Moeda principal e se a interface deve tratar multimoeda desde já
2. Formato de extrato do banco efetivamente usado — determina o primeiro importador
3. Limiares de alerta por categoria
4. Tolerância para "conta em falta"
5. Visibilidade de contas e cartões pessoais dentro do household
6. Política de recuperação de conta e momento da MFA
7. Autorização para usar dados reais
8. Questões do [ADR-0017](../decisions/ADR-0017-meal-benefit-cards.md) (cartões alimentação)
