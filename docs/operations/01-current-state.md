# Estado Atual

**Última atualização:** 26 de novembro de 2026
**Estado:** vertical financeiro funcional em desenvolvimento local. A `main` contém a versão `v0.2.0` e as duas primeiras entregas da 0.3.0 ([PR #9](https://github.com/guiazca/home-erp/pull/9) e [PR #13](https://github.com/guiazca/home-erp/pull/13), integrados). A 0.3.0 foi lançada a 24/11/2026 (tag `v0.3.0`) e a validação operacional continua pendente ([11](11-pendente-validacao-0.2.0.md)).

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
| Contas multimoeda e multipaís | Saldos derivados, nunca materializados; titular opcional por conta (migration não aplicada) |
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
| Dashboard | Saldos por moeda, fluxo do mês, compromissos, cartões |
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
| 0.3.0 — Correções de integridade ([#16](https://github.com/guiazca/home-erp/pull/16), [#17](https://github.com/guiazca/home-erp/pull/17), [#18](https://github.com/guiazca/home-erp/pull/18) integrados) | Tratamento de concorrência em faturas e cancelamentos, confirmação atómica de registos importados, validação de tarifas de transferência e estado de parcelas canceladas. Testes de regressão adicionados; verificação consolidada da nova `main` ainda não executada |
| Investimentos Brasil — cadastro (Gate 5B, incremento 1, [PR #20](https://github.com/guiazca/home-erp/pull/20) integrado) | Cadastro de carteiras e ativos brasileiros (Tesouro Direto, CDB, LCI/LCA, ações, FIIs, ETFs e fundos) com criação, edição, arquivo, reativação, auditoria e isolamento por household; ecrã `/investimentos`. **Só cadastro, sem operações, posições, cotações, rendimentos ou ligação ao ledger**. Verificações PostgreSQL e browser documentadas no PR; **regressão consolidada após integração por executar**. Dados exclusivamente fictícios |
| Contratos (26/11/2026, `main`) | `GET/POST/PATCH /contracts`: fornecedor do mesmo household, valor contratado em string, datas validadas, referência de cliente mascarada, auditoria; usa a tabela `contracts` já existente (sem migration). Sem DELETE (desativa-se com `isActive`). Faltam categoria, fixo/variável, descontos e tolerância (D1 fatia 2). Testado só com Prisma simulado |
| Release Management (24/11/2026, `main`) | Semver nos 4 pacotes (`0.3.0-alpha.0`), canais por pré-lançamento (`alpha`/`beta`/estável), `GET /api/v1/system/version` com token de serviço (404 sem `SYSTEM_INFO_TOKEN`), scripts `scripts/release/` (check, set-version, manifesto, notas do CHANGELOG), workflow `release.yml` (substitui `publish-images.yml`) com digests confirmados e GitHub Release. Verificado: testes unitários e imagem da API construída e consultada com PostgreSQL descartável. **Ciclo Development executado a 24/11/2026** (run 45432830493: imagens, digests, release `channel-development`, manifesto e download autenticado confirmados e coerentes com a imagem em execução). Beta `0.3.0-beta.1` e Stable `0.3.0` também publicadas e validadas (stack completa com as imagens publicadas, backup/restauro 136/136). Atualização de instalação real: [14 §8](14-contrato-releases.md), por executar. Contrato: [14](14-contrato-releases.md) |
| Lint | Regras de fronteira entre módulos aplicadas por ESLint |
| Deduplicação | Identificador externo, impressão digital, sinal fraco por janela |
| Auditoria | Escrita na mesma transação do facto de negócio |

## Evidência

| Verificação | Resultado |
| --- | --- |
| Testes unitários | **356 passaram** (API) e 88 (backup-agent) na última verificação consolidada anterior aos PRs #16–#19. O [PR #19](https://github.com/guiazca/home-erp/pull/19), agora integrado, acrescentou 17 testes do web; nova execução consolidada da `main` pendente |
| Testes de integração PostgreSQL | **32 passaram** na versão consolidada anterior às correções #16–#18. Estes PRs acrescentaram testes de concorrência, integridade de importação e cancelamento; ainda falta executar a suíte consolidada sobre a `main` atual |
| Smoke de contas e cartões | **39 verificações, 0 falhas** (dois households) |
| Auditoria funcional | **172 verificações, 0 falhas** |
| Smoke do fluxo financeiro | **29 verificações, 0 falhas** |
| Smoke de análise e Inbox | **27 verificações, 0 falhas** |
| Smoke de importação | **21 verificações, 0 falhas** |
| Typecheck (API e web) | Limpo |
| Lint | Limpo |
| Build (API e web) | Limpo |
| Secret scan | Limpo |
| Migrations desde base vazia | Aplicam |
| Seed | Idempotente |

Os smoke tests correm contra a stack a funcionar, não contra mocks. Verificam
comportamento — que uma transferência não conta como despesa, que o pagamento de
fatura não duplica gasto, que outro household não lê dados alheios mesmo com o
id na mão.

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

- Importação OFX, XLSX, CAMT ou MT940 — só CSV existe
- Conciliação de movimentos importados contra lançamentos já existentes
- Contratos com auditoria a três níveis (contrato × fatura × banco)
- Anexos e ficheiros
- Titularidade por pessoa e consolidação familiar sem dupla contagem
- Alertas com pergunta ao utilizador e explicação registada
- Histórico de consumo mensal/anual normalizado e gráficos
- Outbox worker a correr — a tabela existe, o consumidor não
- Validação operacional de backup e restauro no servidor definitivo (não realizada)
- CI — **bloqueado** pelo scope `workflow` em falta no token GitHub
- Testes end-to-end de browser
- Storybook e design system formal

## Desenvolvimento diário autónomo

Uma rotina na cloud executa uma microtarefa por dia a partir de
[03-registo-diario.md](03-registo-diario.md), que é também o registo de progresso.

## Dívida técnica registada

| Item | Detalhe |
| --- | --- |
| Cliente da API escrito à mão | O [ADR-0008](../decisions/ADR-0008-generated-api-client.md) exige cliente **gerado** do OpenAPI. O atual é provisório |
| Papéis de membership não usados | O campo existe; a autorização por papel ainda não distingue |
| Worker do outbox | Eventos podem ser escritos; nada os consome |
| Cobertura automatizada do frontend ainda parcial | O [PR #19](https://github.com/guiazca/home-erp/pull/19) integrou 17 testes de formatação, login e contas; permanecem por cobrir outros componentes, páginas e fluxos reais de browser |
| Orçamentos: melhorias futuras | Reembolsos importados a abater o gasto (desenho e cenários pendentes integrados no [PR #21](https://github.com/guiazca/home-erp/pull/21), ainda sem implementação), limites em categorias principais (agregação). A validação da tarifa de transferência foi corrigida no #18, mas a integração analítica dessa tarifa nos orçamentos continua por definir. Ver [12](12-orcamentos-mensais.md) |

## Repositório

`github.com/guiazca/home-erp`, privado, branch `main`.

**A proteção de branch não está ativa:** exige GitHub Pro em repositórios
privados. Só ficaram aplicados o squash merge exclusivo e a eliminação de branch
após merge. Ver
[política de commits](../constitution/07-commit-and-review-policy.md).

## Bloqueios

| Bloqueio | Afeta | Ação |
| --- | --- | --- |
| Token GitHub sem scope `workflow` | CI | `gh auth refresh -s workflow`, pelo proprietário |
| Espaço em disco a 89% | Uso prolongado | Monitorizar |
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
