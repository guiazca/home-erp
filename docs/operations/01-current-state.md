# Estado Atual

**Última atualização:** 21 de dezembro de 2026
**Estado:** a última release estável é a `v1.0.0` (14/12/2026, commit `65d2a8e`), marcada como Latest no GitHub, com as imagens `api`, `web` e `backup-agent` publicadas (digests no [contrato de releases](14-contrato-releases.md#ciclo-stable-100-14122026)). A `v0.3.0` (24/11/2026) é a release anterior. A instalação em produção ainda não foi atualizada para a 1.0.0: esta publicação não tocou em nenhum ambiente real.

**Fase:** 1.0.0 publicada. O [congelamento funcional](../plans/14-congelamento-funcional-1.0.0.md) foi levantado a 14/12/2026. O trabalho organiza-se por módulos, segundo o [roadmap](../plans/00-roadmap.md); não há Gates de desenvolvimento.

**⚠️ Dois P0 abertos em produção:**

1. A 0.2.0 e a 0.3.0 permitem contornar o limite de login. Corrigido só na `main`; a [mitigação](20-mitigacao-login-0.3.0.md) está por aplicar, sem confirmação em contrário, e **a auditoria QA-001 encontrou um contorno dessa mitigação**.
2. **SEC-001:** um pedido sem autenticação derruba a API e repõe o limite de login (0.3.0 reproduzida; 0.2.0 presumida). [Contenção](24-contencao-sec-001.md) por aplicar.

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
| Contas multimoeda e multipaís | Saldos derivados, nunca materializados; titular opcional por conta (uma pessoa do household, com ou sem login); instituição e tipo nas vistas; saldo inicial editável só sem movimentos |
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
| Motivo de uma divergência (#286) | Em cada alerta de divergência, a pessoa escolhe um motivo (alteração contratual, consumo maior, cobrança indevida, acerto de período, despesa excecional, não sei, outro com texto). `PATCH /inbox/:id/answer`; a resposta fica em `AuditEvent` e não altera débitos, faturas, contratos nem valores. «Não sei» mantém o alerta aberto. Formulário na inbox. Sem reabertura de um alerta fechado sem facto novo |
| Anexos de contratos e faturas (#284) | API: `POST /contracts/:id/attachments` e `POST /bills/:id/attachments` (corpo binário, PDF, PNG ou JPEG, até 10 MB); o tipo guardado é o que o conteúdo prova; SHA-256 e tamanho; chave física gerada pelo servidor. Descarga com `attachment`, `nosniff` e verificação do hash. Sem ecrã e sem atualização ou eliminação de anexos |
| Histórico de consumo normalizado (#285) | API: `GET /bills/consumption/:providerId` com consumo por dia, totais por ano e unidade, e comparações entre faturas seguidas da mesma unidade. Leituras reais, estimadas ou desconhecidas (`readingKind`, campo novo nas faturas). Só conclui uma variação com duas leituras reais. Separa consumo, impostos e taxas nas linhas de `bills/history`. Ecrã na página de contas de serviços, com a tabela por dia, os totais por ano e as comparações (sem gráficos). O formulário de fatura pede o tipo de leitura e os valores de consumo, impostos, taxa fixa e outros encargos |
| Paginação por cursor (DE-12, integrada na `main` a 4 a 7/12/2026) | Transações e seletor de débito ([#159](https://github.com/guiazca/home-erp/pull/159), 04/12): lista paginada, pesquisa e escolha limpa ao sair da lista. Importações ([#177](https://github.com/guiazca/home-erp/pull/177)): histórico (`GET /imports`) e linhas de um lote (`GET /imports/:id/preview`), limite 1–200. Cartões ([#174](https://github.com/guiazca/home-erp/pull/174)): movimentos sem fatura e seletor de compras para reembolso; lista de faturas de um fornecedor (a janela de 36 mantém-se só para comparação e escala das barras). Contratos ([#175](https://github.com/guiazca/home-erp/pull/175)): histórico de auditoria, faturas do seletor «Com fatura» e convites, com «Mostrar mais»; a varredura de alertas processa faturas em lotes por cursor (`SWEEP_BATCH_SIZE` = 100 por consulta, sem limite global de faturas). Transferências ([#176](https://github.com/guiazca/home-erp/pull/176)): análise parcial visível, ver linha de transferências acima. Recorrências e inbox ([#178](https://github.com/guiazca/home-erp/pull/178)): cobranças descartadas paginadas por regra (`GET /recurring/:id/dismissed-charges`, com `dismissedCount`); fila da inbox (`GET /inbox`) com «Carregar mais»; seletor de movimentos do calendário com «Mais movimentos». Limites mantidos: `CATCH_UP_LIMIT` = 520 (recuperação de uma paragem longa, dez anos de regra semanal); `ANALYSIS_LIMIT` = 2 000 por consulta na análise de transferências; `take: 500` nos candidatos a reembolso, com lista de 50 e `truncated`; `MAX_PHYSICAL_LINES` = 20 000 e limite de 1 MB no processamento de importações; `take: 3` das próximas cobranças por regra e `slice(0, 10)` no dashboard e vencimentos (resumos) |
| Dashboard | Saldos bancários, benefícios e fluxo do mês **por moeda** (nunca somadas); compromissos de 30 dias vindos do calendário; tarifas de transferência como despesa; cartões |
| Relatórios multimoeda | `GET /reports/monthly` devolve totais por moeda original (EUR e BRL separados), valores por converter e, quando há taxa manual válida, resumo convertido com as taxas usadas; `GET /reports/balances` tem saldos por moeda; filtro por pessoa (`holderPersonId`) no mensal e nos saldos; taxas manuais em `/exchange-rates` e ecrã `/cambio` ([política](05-politica-cambio-relatorios.md)); relatório anual (`/reports/annual`, ecrã `/relatorio-anual`) também por moeda e com as mesmas taxas; nomes das pessoas em `/people`; ecrãs de relatório, importação, transações e regras verificados no browser; câmbio e conciliação com candidatos reais não |
| Pacote Docker de produção | `deploy/`: imagens multi-stage da API e do web (nginx), `compose.prod.yaml` (redes `backend` interna e `frontend`, volumes persistentes, healthchecks, migrations no arranque, API só-leitura/não-root), `gen-secrets.sh`, modelos do Infisical Agent, `backup.sh`/`verify-backup.sh`/`restore-isolated.sh`. Verificado em Docker Desktop (arm64) com os smoke tests através do nginx, persistência após reinício, backup e restauro isolado; imagens linux/amd64 construídas mas a stack não foi executada em amd64; **não** instalado em Debian 13 real. Guia: [06-instalacao-producao.md](06-instalacao-producao.md) |
| Categorização | Regras determinísticas (contém / começa por / igual) com CRUD (`/categorization/rules`, ecrã `/regras`), usadas na sugestão da importação; categoria alterável diretamente na lista de transações (`PATCH /transactions/:id/category`, auditado, uma transação de cada vez); proposta de regra após a correção, só criada com confirmação; nunca altera transações já registadas em massa |
| Emparelhamento de transferências | `GET /transfers/candidates` e `POST /transfers/pair` (ecrã `/conciliacao`): pares entre contas do mesmo household (mesmo montante e moeda, ≤3 dias; BRL/EUR só com taxa de relatório registada, ≤5 dias, ±10% da taxa), ambiguidades sinalizadas (julgadas com os movimentos do período e das margens de 5 dias à volta dele: um movimento de margem que pudesse ficar com uma perna torna o par ambíguo); três consultas com limite de 2 000 movimentos cada, a do período (os mais recentes primeiro), a da margem anterior e a da posterior, combinadas num único corte; acima de qualquer uma delas a análise é parcial e vem marcada (`truncated`, `analysisNote`, aviso no ecrã): os pares que podem ter um concorrente cortado vêm como ambíguos e `boundaryPairs` fica por contar (`null`); com zero candidatos e análise parcial o ecrã mostra só o aviso, sem a nota de câmbio; confirmar cria uma transferência e cancela as duas originais (revisão + auditoria, numa só transação); aceita tarifa opcional (`feeAmount` e `feeCategoryId`, despesa da categoria; o débito é capital mais tarifa) e **já não grava taxa implícita em `ExchangeRate`** (issue #112). **Desemparelhar** (`POST /transfers/:transferId/unpair`, issue #112, fase 1): só transferências entre contas bancárias, sem fatura de cartão, parcela, conta a pagar, cobrança prevista ou estorno; cancela a transferência, repõe os originais no estado anterior e devolve-lhes as linhas importadas, numa só transação, com auditoria (`transfer.unpaired`); o par fica marcado, nunca apagado. Sem ecrã ainda: só API. Pares criados antes desta alteração não têm registo de par e não são desfeitos. Cada cancelamento guarda agora o **estado completo** do movimento na revisão, não só estado, descrição e lançamentos. Os anteriores ficam com o estado parcial |
| Importação CSV | Pré-visualização, deduplicação, confirmação humana (uma linha sinalizada como possível duplicado de um movimento manual, de igual valor e moeda em ±3 dias, exige declaração explícita, auditada, ou pode ligar-se a esse movimento: a pré-visualização mostra data, descrição e valor; a ligação não cria movimento nem altera saldo ou categoria; candidatos ambíguos nunca são ligados sozinhos; [DE-11](../reports/eng-001/decisoes-pendentes.md), issue #123); API e ecrã; deteção automática de Millennium BCP, Banco do Brasil e Bradesco, com validação de saldos dos extratos brasileiros e passo dedicado no ecrã (escolha da conta; só testado com fixtures sintéticas e com `scripts/smoke-test-import-brazil.sh` contra PostgreSQL local) |
| 0.2.0 — Parcelamentos | 1.ª parcela na fatura do ciclo da compra (`firstStatementMonth` para ajustar); pagamento sem fatura limitado; [regra e impacto nos dados antigos](08-regra-parcelamentos.md) |
| 0.2.0 — Backup e restauro | Configurações → Backup e restauração; serviço `backup-agent` sem socket Docker, destinos autorizados, agendamento, retenção, verificação, ensaio isolado, restauro com bloqueio e rollback, `recover.sh`. Testado em Docker local; **não validado no OnPromise**: [09](09-backup-e-restauracao.md) |
| 0.2.0 — Ecrãs | Recorrências (criar/editar/pausar/reativar), Contas de serviços (fornecedores, faturas, histórico, comparação), botão de exportação CSV (simples ou contabilística) |
| 0.2.0 — Instância | Administrador da instância (`instance_settings`, distinto dos papéis de household) e cadastro público abrir/fechar, persistente; backups só para o administrador da instância: [10](10-registo-de-utilizadores.md) |
| 0.3.0 — Contas e cartões (1.ª entrega, [PR #9](https://github.com/guiazca/home-erp/pull/9) integrado) | Editar, arquivar e reativar contas e cartões (API e ecrãs), com confirmação e auditoria. Contas/cartões arquivados mantêm saldo, movimentos, faturas e parcelas, mas não aceitam novos movimentos (verificação central no livro); um cartão arquivado continua a poder ser pago. Moeda e dias de fecho/vencimento do cartão não são editáveis. Verificado com PostgreSQL real (testes de integração `pnpm --filter @home-erp/api test:integration`, base descartável `*_it`), smoke HTTP com dois households (`scripts/smoke-test-account-card-management.sh`) e no browser (desktop e móvel). Corrigida uma corrida entre arquivar e um movimento em curso (`SELECT … FOR SHARE` no livro). Autorização por papel continua por fazer |
| Orçamentos mensais (0.3.0, 2.ª entrega, [PR #13](https://github.com/guiazca/home-erp/pull/13) integrado) | Limite por mês, categoria e moeda; gasto efetivo, disponível e percentagem por moeda (nunca soma EUR e BRL); alertas aos 80% e 100%; criar, editar e eliminar limites com auditoria; navegação de meses. Verificado com PostgreSQL real (testes de integração), auditoria funcional HTTP e browser (desktop e móvel). Regras e limitações: [12](12-orcamentos-mensais.md) |
| 0.3.0 — Correções de integridade ([#16](https://github.com/guiazca/home-erp/pull/16)–[#18](https://github.com/guiazca/home-erp/pull/18)) | Concorrência em faturas e cancelamentos, confirmação atómica de importações, tarifas de transferência e parcelas canceladas. Verificados na suíte consolidada de 26/11 |
| Investimentos Brasil — cadastro (incremento 1, [PR #20](https://github.com/guiazca/home-erp/pull/20)) | Carteiras e ativos brasileiros com edição, arquivo, auditoria e isolamento; ecrã `/investimentos`. **Só cadastro.** Verificado de novo a 26/11 (integração e 52 verificações HTTP). Incrementos 2–5 não autorizados (faltam D2 dos enums e D4–D8, [ADR-0015](../decisions/ADR-0015-investments-brazil-ledger-integration.md)). Dados fictícios |
| Cartões alimentação/refeição (26/11, [#24](https://github.com/guiazca/home-erp/issues/24)) | Cadastro, titular auditado, vários cartões por pessoa, carregamentos e histórico, previsão periódica, compras, pagamento misto, estornos ligados, filtro por pessoa, relatório mensal de benefícios e importação CSV manual com deduplicação; saldos fora do dinheiro bancário; ecrã `/beneficios`; validade por carregamento indicada pelo utilizador, saldo separado por validade e aviso por cartão (janela, 30 dias por omissão) em «Precisa de atenção»; sugestões de conciliação de carregamentos com transferências bancárias, só leitura, sem ligação persistida (issue #288) ([ADR-0039](../decisions/ADR-0039-validade-saldo-cartoes-alimentacao.md), aceite a 19/12). [Estado e evidência](15-cartoes-alimentacao.md); [ADR-0017](../decisions/ADR-0017-meal-benefit-cards.md) aceite em princípio |
| Contratos e fornecedores (26/11) | Gestão e arquivo de fornecedores; contratos com categoria, fixo/variável, desconto com validade e tolerância; titular e responsável; um débito repartido por várias faturas (`bill_payments`); deteção automática de divergências, sem decisões financeiras automáticas nem alertas repetidos; contrato escolhido nas faturas e recorrências; ecrã `/contratos`. [Estado, regras e lacunas](16-contratos-e-auditoria.md) |
| Idioma da instalação (21/12, #449, [ADR-0048](../decisions/ADR-0048-idioma-da-instalacao.md)) | Definição da instância (`instance_settings.language`, migration `20261221120000_instance_language`), escolhida pelo administrador no primeiro acesso e trocável por `PATCH /instance/language` (só o administrador da instância, decidido no servidor). Só pt-PT tem catálogo completo, por isso é a única opção. Os textos de arranque seguem `APP_LOCALE` (reinício). A formatação de datas, montantes e percentagens usa o idioma da instalação. A troca aplica-se aos pedidos seguintes e não reescreve textos já gravados (o ecrã de troca avisa). O perfil deixou de oferecer pt-BR e en-GB. Testes unitários (`http/error-catalog.spec.ts`) e de integração (`test/integration/instance-language.itest.ts`) contra PostgreSQL de desenvolvimento. Ecrãs de entrada, configurações e perfil **não verificados em browser**. |
| Pessoas, perfil e convites (26/11, extensão E1) | Pessoas com ou sem login; titulares de contas, cartões, contratos e carteiras; responsáveis por contratos, recorrências e transações; perfil e preferências (idioma, país, moeda, fuso, página inicial); convites de utilização única. A visibilidade familiar não mudou. Ecrãs `/familia` e `/perfil`. [ADR-0018](../decisions/ADR-0018-people-holders-and-invites.md), [registo](10-registo-de-utilizadores.md) |
| Reembolsos ligados (26/11) | Um crédito reparte-se por várias despesas ou prestações e uma despesa recebe vários reembolsos; excedente fica receita; desfazer com motivo e auditoria; relatórios, dashboard e orçamentos com bruto, reembolsos e líquido; ledger e saldos intactos. [Estado e limites](19-reembolsos.md), [ADR-0019](../decisions/ADR-0019-refund-links.md) |
| Acessos (26/11) | Acesso total ou só leitura aplicado no servidor; retirar e restaurar por agregado; mudança e recuperação de palavra-passe; limites de 8 por endereço e conta e 30 por endereço. [ADR-0020](../decisions/ADR-0020-access-control.md), [como usar](10-registo-de-utilizadores.md) |
| Cartões de crédito (26/11) | Compra em moeda estrangeira só na API: lança o valor faturado na moeda do cartão e guarda o valor original como informação ([ADR-0047](../decisions/ADR-0047-compra-cartao-moeda-estrangeira.md)); no formulário de despesa, só com cartão como origem, campos «Valor original» e «Moeda original» (testes unitários e de integração; E2E escrito, por correr). Saldo a favor transportado entre faturas; devolução a partir do cartão; importação e conciliação confirmadas por uma pessoa; movimentos antigos um a um. [ADR-0021](../decisions/ADR-0021-card-credit-and-card-lines.md); um só caminho para pagar um cartão (parcial, antecipado, excedente); C8 mantida até validação bancária ([21](21-duvidas-em-aberto.md)) |
| Faturas de serviços (26/11) | Redução da fatura distinta de nova dívida, com «regularização pendente» até uma pessoa decidir. [ADR-0022](../decisions/ADR-0022-bill-settlement.md) |
| Decisões C11 e D12–D17 (26/11) | Restauro reconcilia acessos; sem transferências a partir de cartões; preços de contrato com data; compromissos do dashboard vindos do calendário; tarifas como despesa; proveniência das duas linhas importadas; faturas negativas informativas; descartar cobranças. [ADR-0023](../decisions/ADR-0023-contract-prices-and-informative-items.md), [ADR-0024](../decisions/ADR-0024-commitments-fees-and-provenance.md) |
| Calendário financeiro (26/11, extensão E2) | Vista mensal e próximos compromissos: faturas de cartão, recorrências, contratos, parcelas, carregamentos previstos e eventos manuais; estados e filtros; datas derivadas calculadas na leitura; «hoje» no fuso do household. Remoção de um evento manual só sem ocorrências pagas (com ocorrências pagas recusa e oferece «terminar a série», que termina em hoje); auditada ([#281](https://github.com/guiazca/home-erp/issues/281)). A agenda ainda não está iniciada. [Regras e limites](17-calendario-financeiro.md) |
| Biblioteca de componentes (26/11, extensão E3) | `apps/web/src/ui`, com teste de contraste dos tokens; navegação agrupada e menu em ecrã estreito. Migração **incremental**; as confirmações já usam o diálogo da aplicação. [Guia](../../apps/web/src/ui/README.md) |
| Storybook local (19/12) | `pnpm --filter @home-erp/web storybook` e `build-storybook`. 19 componentes de `ui/`, cada um com história e página de documentação (addon-docs), dados sintéticos, tema por `data-theme`, ordem do menu por grupo. No CI só quando o DS muda (`build-storybook`); páginas da aplicação ainda não migradas para os componentes. [ADR-0043](../decisions/ADR-0043-design-system-storybook-e-acessibilidade.md) |
| Identidade visual e temas (19/12) | Símbolo HG e logo provisórios (`BrandLogo`, favicon e ícones PWA), a validar pelo proprietário. Tokens com cores HG Outline 06 em `light-dark()`. Temas: o central vem no bundle; temas extra são ficheiros CSS montados em `/themes/<id>.css`, escolhidos por `HOME_ERP_THEME` no arranque do contentor e pelo seletor da barra lateral. Nginx, compose de produção e script de entrada mudaram para isto; ainda não foi validado no browser nem em instalação real. [ADR-0040](../decisions/ADR-0040-tokens-de-tema-com-light-dark.md), [ADR-0041](../decisions/ADR-0041-identidade-visual-hg-outline.md), [ADR-0042](../decisions/ADR-0042-temas-nomeados-sobre-a-camada-primitiva.md) |
| Release Management (24/11/2026, `main`) | Semver nos 4 pacotes (`0.3.0-alpha.0`), canais por pré-lançamento (`alpha`/`beta`/estável), `GET /api/v1/system/version` com token de serviço (404 sem `SYSTEM_INFO_TOKEN`), scripts `scripts/release/` (check, set-version, manifesto, notas do CHANGELOG), workflow `release.yml` (substitui `publish-images.yml`) com digests confirmados e GitHub Release. Verificado: testes unitários e imagem da API construída e consultada com PostgreSQL descartável. **Ciclo Development executado a 24/11/2026** (run 45432830493: imagens, digests, release `channel-development`, manifesto e download autenticado confirmados e coerentes com a imagem em execução). Beta `0.3.0-beta.1` e Stable `0.3.0` também publicadas e validadas (stack completa com as imagens publicadas, backup/restauro 136/136). Atualização de instalação real: [14 §8](14-contrato-releases.md), por executar. Contrato: [14](14-contrato-releases.md) |
| Documentos por rever (19/12, #231, ADR-0037 e ADR-0038) | QR fiscal português entra como pendente, por browser ou por MCP com credencial de submissão; na pilha de documentos (`/documentos`), uma pessoa aprova (cria **uma** despesa, com conta ou cartão e categoria escolhidos, chave de idempotência por documento) ou rejeita. Nada entra nas finanças sem aprovação humana. Testes unitários e de integração contra PostgreSQL, com isolamento entre households. Leitura de fotos e de PDF, e armazenamento dos originais, continuam por fazer. |
| Lint | Regras de fronteira entre módulos aplicadas por ESLint |
| Deduplicação | Identificador externo, impressão digital, sinal fraco por janela |
| Auditoria | Escrita na mesma transação do facto de negócio |

## Evidência

Execuções de **26/11/2026**, em macOS (arm64) com Docker local, só com dados
sintéticos.

| Verificação | Resultado |
| --- | --- |
| Testes unitários | **461** API, **102** web, **91** backup-agent (26/11); **282** backup-agent a 13/12/2026, após os testes acrescentados (ver cobertura); 15 de release |
| Integração PostgreSQL (base descartável) | **325 passaram**, nenhum pendente |
| Cobertura de linhas medida a 13/12/2026 (`@vitest/coverage-v8`, fora do CI e sem limiar): API unitários 48,48%, integração 77,91%, combinada 90,05%; web 77,16%; backup-agent 86,33% antes e **99,40%** linhas, **96,95%** ramos e 100% funções depois dos testes acrescentados a 13/12/2026 | Comandos e leitura em [cobertura dos testes](../engineering/02-cobertura-dos-testes.md#medição-de-cobertura-ferramenta). Sem percentagem mínima exigida. Funções: usar a combinada, a integração isolada subconta o denominador |
| Smoke HTTP e auditoria funcional, contra a API compilada | 16 conjuntos, 648 verificações, **0 falhas e 0 respostas 5xx** |
| Isolamento, leitura apenas, acessos e rajada de login (`pnpm smoke:isolation`) | **37/37** |
| Sequências aleatórias pela API, com comparação entre ecrãs | 8 households × 120 operações; 0 divergências e 0 5xx |
| Browser (`pnpm test:e2e`, Chrome headless) | **66/66**. Sem percurso próprio para preços de contrato e cobranças descartadas. Leitor de ecrã **não** testado |
| Login e CSRF através do nginx (imagens locais, antes destas decisões) | Limites de 30 por endereço e 8 por conta; CSRF: própria origem aceite, outra porta, outro site e `null` recusados |
| Lint, typecheck, build, secret scan | Limpos |
| Migrations desde base vazia | Aplicam; sem desvio face ao `schema.prisma` |
| Backup, restauro e acessos (`scripts/test-backup-restore.mjs`), arm64 | **161/161**, com as imagens da D12 (antes das restantes decisões, que não tocam nos scripts de restauro) |
| Atualização 0.3.0 → 0.4.0-alpha.0, restauro e rollback (`scripts/test-upgrade.mjs`), arm64, código final | **86/86**; [procedimento e limites](18-atualizacao-e-rollback.md) |

Evidência **anterior** a este trabalho, não repetida: imagens `linux/amd64`,
backup e restauro em amd64 emulado e smokes através do nginx nessa stack.

**Não executado:** teste em hardware amd64 ou Debian 13; leitor de ecrã;
`scripts/test-registration.mjs`; qualquer instalação ou atualização real.

> **P0 — defeitos de segurança presentes na 0.2.0 e na 0.3.0.** O limite de
> tentativas de login contorna-se com um IP falsificado **e** com pedidos em
> simultâneo.
> Corrigido na `main`, sem release. **P0:** mitigação para a 0.3.0, sem release,
> em [20](20-mitigacao-login-0.3.0.md); por aplicar pelo proprietário.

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

**Limitação conhecida ([#148](https://github.com/guiazca/home-erp/issues/148)).** A regra corrigida (#238) aplica-se só aos alertas criados depois dela. Os alertas gravados antes não são reclassificados: podem ainda dizer «tarifa» ou «consumo» onde a causa era um encargo pontual (linha `OTHER`). Não há reclassificação em massa. Os encargos pontuais não entram na base de preço; sem leituras de consumo, a causa é tratada como desconhecida.

## O que NÃO existe

- Autenticação de dois fatores (tarefa futura, decidida a 26/11/2026)
- Visibilidade por titular em contratos, faturas e eventos manuais do calendário (fora de [ADR-0046](../decisions/ADR-0046-visibilidade-contas-cartoes-por-titular.md))
- Importação OFX, XLSX, CAMT ou MT940 — só CSV
- Conciliação geral de movimentos importados contra lançamentos existentes (a importação só sugere ligação)
- Anexos de QR fiscais: os originais dos QR não são guardados (os anexos de contratos e faturas existem na API, sem ecrã)
- Operações e posições de investimento
- Sugestão de movimentos candidatos para uma fatura (a ligação é manual)
- Juntar a um household um utilizador que já tem conta (o convite só cria utilizadores novos)
- Gráficos de consumo (o histórico normalizado tem ecrã em tabela; ver tabela acima)
- Outbox worker a correr — a tabela existe, o consumidor não
- Testes de browser, smokes e imagens Docker a correr em CI (são manuais; o [CI](../../.github/workflows/ci.yml) corre secret scan, lint, typecheck, testes unitários e de release, build e integração PostgreSQL)

## Desenvolvimento diário autónomo

Uma rotina na cloud executa uma microtarefa por dia a partir de
[03-registo-diario.md](03-registo-diario.md), que é também o registo de progresso.

## Dívida técnica registada

| Item | Detalhe |
| --- | --- |
| Cliente da API escrito à mão | O [ADR-0008](../decisions/ADR-0008-generated-api-client.md) exige cliente **gerado** do OpenAPI. O atual é provisório |
| Permissões finas por módulo | Papéis `OWNER`, `MEMBER` e `VIEWER` ([ADR-0035](../decisions/ADR-0035-papeis-do-agregado.md)). Contas e cartões são visíveis só ao titular e ao `OWNER`, e os movimentos que os tocam ficam ocultos a quem não os vê ([ADR-0046](../decisions/ADR-0046-visibilidade-contas-cartoes-por-titular.md)). Contratos, faturas e eventos manuais continuam visíveis a todos os membros |
| `bills.isPaid` | A coluna existe e nada a escreve; o pagamento deriva dos débitos ligados |
| Worker do outbox | Eventos podem ser escritos; nada os consome |
| Pré-visualização de importação sem paginação | `POST /imports` ainda devolve e renderiza todas as linhas do lote. Paginar mexe na seleção e na confirmação atómica (IMP-014, ADR-0029): adiado por decisão do proprietário (08/12/2026). A página de linhas recalcula a análise do lote inteiro a cada página |
| Cobertura automatizada do frontend ainda parcial | Há páginas sem testes de componente; o teste de browser cobre carregamento, contraste e teclado, não todas as ações |
| Colunas obsoletas | `financial_accounts.ownerMembershipId` e `transactions.billId` ficam na base, sem uso. `households.locale` deixou de ser lida com o [ADR-0048](../decisions/ADR-0048-idioma-da-instalacao.md) (a formatação usa o idioma da instalação); remover numa migration própria |
| Um só idioma com catálogo | Só pt-PT tem catálogo completo. Um segundo idioma exige o catálogo no `dist` (`scripts/copy-catalog.mjs`) além do pacote `packages/i18n` ([ADR-0048](../decisions/ADR-0048-idioma-da-instalacao.md)) |
| Orçamentos: melhorias futuras | Limites em categorias principais. Ver [12](12-orcamentos-mensais.md) |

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
| Política de dados médicos indefinida | Gestão médica | Decisão do proprietário |
| RPO, RTO, destino e chave dos backups | Backups | Decisão do proprietário |

## Decisões pendentes do proprietário

1. Moeda principal e se a interface deve tratar multimoeda desde já
2. Formato de extrato do banco efetivamente usado — determina o primeiro importador
3. Limiares de alerta por categoria
4. Tolerância para "conta em falta"
5. Visibilidade por titular para contratos, faturas e eventos manuais (fora de [ADR-0046](../decisions/ADR-0046-visibilidade-contas-cartoes-por-titular.md))
6. Momento da autenticação de dois fatores (a recuperação de conta está decidida)
7. Autorização para usar dados reais
8. Incrementos 2–5 de investimentos ([ADR-0015](../decisions/ADR-0015-investments-brazil-ledger-integration.md))
9. Validação, com um extrato bancário real, da C8 e dos adiantamentos de cartão ([21](21-duvidas-em-aberto.md))
10. Aceitar ou substituir o [ADR-0025](../decisions/ADR-0025-persistent-credential-failures.md) (limites de login que sobrevivem a um reinício). O código já está em `origin/main` (PR #94), mas o ADR continua «Proposto»; a evidência está no próprio ADR

Defeitos conhecidos por corrigir: [auditoria de 26/11](23-auditoria-funcional.md#por-corrigir).
