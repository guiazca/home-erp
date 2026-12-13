# Roadmap por Gates

**Estado:** documento de planeamento. A aprovação formal de cada Gate **não é
inferida** do código nem dos testes: está registada, ou não, na secção
[Estado de aprovação](#estado-de-aprovação).

A estrutura obrigatória de um Gate e as regras de aprovação estão em
[Definição dos Gates](../constitution/06-gates-definition.md).

---

## Estado de aprovação

Registo a **13/12/2026**. Separa três coisas: **implementado** (há código integrado
em `origin/main`), **aprovado formalmente** (decisão do proprietário registada no
repositório) e **futuro**. Ter código e testes não é aprovação, como diz a
[definição dos Gates](../constitution/06-gates-definition.md).

| Gate | Implementado | Aprovação formal registada | Evidência |
| --- | --- | --- | --- |
| **0** Fundação e decisões | Documentação, ADRs e threat model inicial | **Não registada.** O relatório de 08/08/2026 diz «aguarda decisão expressa do proprietário». Os documentos que dizem «aprovado no Gate 0» aguardam essa confirmação | [relatório](../reports/gate-0-report.md) |
| **1** Skeleton executável | Monorepo, Compose, saúde, smoke tests, CI | **Não registada** | [inventário de evidências](../reports/gates-1-5-evidencias-pendentes.md) |
| **2** Identidade e household | Sessões, Argon2id, isolamento, acessos ([ADR-0020](../decisions/ADR-0020-access-control.md)), limites de login | **Não registada**. Falta o threat model de identidade que o próprio Gate exige | idem |
| **3** Financeiro core | Ledger, cartões, faturas, recorrências, reembolsos, contratos | **Não registada**. ADRs 0013, 0019 e 0021–0024 aceites | idem |
| **4** Importação, ficheiros e auditoria | CSV, deduplicação, ligação manual, confirmação por movimento ([ADR-0029](../decisions/ADR-0029-import-atomicity-per-movement.md)) | **Não registada**. Falta o threat model de ficheiros e importação | idem |
| **5** MVP operacional e recuperação | Backup, restauro e atualização ensaiados em Docker; pacote de produção | **Não registada**. Restauro num ambiente limpo **real** não demonstrado | idem; [09](../operations/09-backup-e-restauracao.md) |
| **5B** Investimentos Brasil | Incremento 1 (cadastro), [PR #20](https://github.com/guiazca/home-erp/pull/20). Incrementos 2–5 não autorizados | **Aprovado pelo proprietário a 22/11/2026**, como exceção de execução paralela e só com dados fictícios | [secção Gate 5B](#gate-5b--investimentos-brasil) |
| **6** Agenda e notificações | Não aberto. O calendário financeiro é a extensão E2 de 26/11, que **não** abre o Gate 6 | **Não aberto** | [extensões de 26/11](#extensões-limitadas-de-26112026) |
| **7** Gestão médica | Não iniciado | **Bloqueado** até a política de dados médicos ser aprovada | — |
| **8–10** | Não iniciados | Planeados | — |

Além dos Gates, o proprietário autorizou por escrito, a 26/11/2026, as
[extensões limitadas](#extensões-limitadas-de-26112026) e as
[interpretações do congelamento](../plans/14-congelamento-funcional-1.0.0.md#interpretações-aprovadas-26112026).
Essas autorizações **não abrem nem aprovam Gates**.

Quem aprova um Gate é só o proprietário. Os Gates 1 a 5 não se consideram
concluídos até haver essa decisão registada.

---

## Sequência

```
Gate 0  Fundação e decisões              ← concluído do lado documental
Gate 1  Skeleton executável
Gate 2  Identidade e household
Gate 3  Financeiro core
Gate 4  Importação, ficheiros e auditoria
Gate 5  MVP operacional e recuperação    ← fronteira para dados reais
Gate 5B Investimentos Brasil             ← autorizado em 22/11/2026, em paralelo, só dados fictícios
Gate 6  Agenda e notificações
Gate 7  Gestão médica
Gate 8  Treino e fitness
Gate 9  Património e documentos
Gate 10 IA e automações
```

## Alteração de sequência face à proposta inicial

**Backup, restore e hardening foram antecipados para o Gate 5**, em vez de ficarem
para o fim.

Motivo: não é aceitável esperar que todos os módulos estejam concluídos para validar
recuperação operacional. O Gate 5 é a fronteira a partir da qual o sistema recebe
dados reais, e essa fronteira exige um restore demonstrado num ambiente limpo. Um
backup por testar é uma falsa sensação de segurança — e é o risco crítico número
cinco do [registo de riscos](03-risk-register.md).

---

## Gate 0 — Fundação e decisões

| Campo | Conteúdo |
| --- | --- |
| **Objetivo** | Aprovar arquitetura, governação, localização e repositório |
| **Escopo** | Documentos normativos, ADRs iniciais, threat model inicial, plano do Gate 1 |
| **Não-objetivos** | Aplicação executável, infraestrutura, qualquer código |
| **Entrada** | Aprovação do relatório F0 e descoberta no host real |
| **Aprovação** | Documentos coerentes, decisões expressas, secret scan vazio |
| **Testes** | Validação documental e de ligações internas |
| **Evidência** | [Relatório do Gate 0](../reports/gate-0-report.md) |
| **Rollback** | Reverter o commit documental |
| **Revisão** | Arquitetura e segurança |
| **Decisão do proprietário** | Localização, owner GitHub, stack, MVP |

## Gate 1 — Skeleton executável

| Campo | Conteúdo |
| --- | --- |
| **Objetivo** | Web, API e PostgreSQL a executar localmente |
| **Escopo** | Monorepo, lint, typecheck, testes mínimos, Compose, health checks, CI |
| **Não-objetivos** | Autenticação funcional, dados pessoais, lógica de negócio |
| **Entrada** | Gate 0 aprovado; scope `workflow` no token GitHub |
| **Aprovação** | Ambiente reproduzível a partir de clone limpo |
| **Testes** | Build, health, migration vazia, smoke test |
| **Evidência** | CI verde e relatório de reprodução |
| **Rollback** | Tag anterior; remoção dos volumes |

Plano detalhado em [01-gate-1-plan.md](01-gate-1-plan.md).

## Gate 2 — Identidade e household

| Campo | Conteúdo |
| --- | --- |
| **Objetivo** | Login seguro e isolamento familiar |
| **Escopo** | Credenciais, sessões, utilizadores, households, memberships, autorização |
| **Não-objetivos** | Qualquer funcionalidade financeira |
| **Entrada** | Threat model de identidade aprovado |
| **Aprovação** | **Testes negativos de isolamento entre households a passar** |
| **Testes** | Auth, CSRF, rate limiting, revogação, expiração, permissões |
| **Evidência** | Relatório de segurança |
| **Rollback** | Desativar criação de contas; restaurar schema anterior |
| **Decisão do proprietário** | Política de recuperação, papéis, momento da MFA |

## Gate 3 — Financeiro core

| Campo | Conteúdo |
| --- | --- |
| **Objetivo** | Registar e consultar finanças manualmente |
| **Escopo** | Contas, cartões, categorias, receitas, despesas, transferências, fluxo de caixa, metas simples |
| **Não-objetivos** | OCR, IA, integração bancária |
| **Entrada** | Gate 2 aprovado; escopo revisto pelo estudo F1-FIN |
| **Aprovação** | Cálculos exatos, histórico preservado, isolamento mantido |
| **Testes** | Decimais, transferências, correções, múltiplas moedas, permissões |
| **Evidência** | Cenários financeiros reproduzíveis |
| **Rollback** | Migrations compatíveis ou restore pré-migration |

> O escopo deste Gate está sob revisão pelo mandato **F1-FIN**.

## Gate 4 — Importação, ficheiros e auditoria

| Campo | Conteúdo |
| --- | --- |
| **Objetivo** | Importar dados com proveniência e revisão |
| **Escopo** | Upload, hash, CSV inicial, import batch, deduplicação, auditoria, outbox |
| **Não-objetivos** | OCR, classificação por IA |
| **Entrada** | Modelo financeiro estável |
| **Aprovação** | Importações idempotentes e rastreáveis |
| **Testes** | Duplicados, reprocessamento, ficheiros inválidos, falhas parciais |
| **Evidência** | Relatório de reconciliação |
| **Rollback** | Desativar importação sem apagar registos originais |

## Gate 5 — MVP operacional e recuperação

**Esta é a fronteira a partir da qual o sistema pode receber dados reais.**

| Campo | Conteúdo |
| --- | --- |
| **Objetivo** | Tornar o vertical financeiro utilizável com segurança |
| **Escopo** | Dashboard, exportação, logs, backup, restore, hardening, instalação piloto |
| **Não-objetivos** | Módulos adicionais |
| **Entrada** | Gates 2–4 aprovados |
| **Aprovação** | **Restore completo num ambiente limpo** e checklist de segurança |
| **Testes** | End-to-end, backup/restore, atualização, rollback |
| **Evidência** | Relatório de restore e release candidata |
| **Decisão do proprietário** | Autorização para dados reais; RPO/RTO; destino e chave dos backups |

## Gate 5B — Investimentos Brasil

**Aprovado pelo proprietário em 22 de novembro de 2026**, como antecipação de
Investimentos Brasil ([issue #14](https://github.com/guiazca/home-erp/issues/14)) **em
paralelo ao fecho do Gate 5**.

> **Exceção de execução paralela (registo expresso).** O protocolo
> ([06-gates-definition.md](../constitution/06-gates-definition.md)) proíbe trabalhar
> em dois Gates em simultâneo. O proprietário autorizou esta exceção
> **exclusivamente para desenvolvimento e testes com dados fictícios**. A exceção:
> não aprova retroativamente os Gates 3–5 (evidências pendentes em
> [gates-1-5-evidencias-pendentes.md](../reports/gates-1-5-evidencias-pendentes.md));
> não autoriza entrada em produção nem dados reais; não dispensa o Gate 5 para
> dados reais; e só cobre os incrementos expressamente autorizados abaixo.

| Campo | Conteúdo |
| --- | --- |
| **Objetivo** | Registar carteiras, ativos e, mais tarde, operações manuais de investimento em BRL, ligados ao caixa sem distorcer saldos, receitas, despesas nem orçamentos |
| **Escopo** | Módulo `investments` (ver [08](08-proposta-gate-investimentos-br.md) e [09](09-investimentos-brasil-especificacao.md)) |
| **Não-objetivos** | Cotações automáticas, importação de corretoras/B3, apuração fiscal, rentabilidade percentual, benchmarks, simuladores, execução de ordens, moeda estrangeira, cripto, IA que escreva em dados |
| **Incrementos autorizados** | **Só o 1:** cadastro de carteiras e ativos, sobre instituições existentes, carteiras partilhadas pelo household, ativos brasileiros; tabelas novas estritamente necessárias; **sem** tocar no ledger, nos enums financeiros nem em migrations existentes |
| **Incrementos não autorizados** | 2 a 5 (operações, posições, rendimentos, reconciliação): dependem de nova autorização escrita (D2, D5–D8) |
| **Aprovação do Gate** | Só o proprietário; passar testes não o aprova |
| **Testes** | Unitários, integração PostgreSQL, HTTP com dois households, verificação em browser |
| **Rollback** | Reverter o PR; migrations aditivas |

## Gate 6 — Agenda e notificações

Eventos, tarefas, lembretes e recorrências. Não-objetivo: integração externa
bidirecional. Aprovação exige timezone e recorrências testadas. O módulo tem de ser
desligável sem afetar o financeiro.

## Extensões limitadas de 26/11/2026

Autorização escrita do proprietário (26/11/2026, 2.ª sessão). Cada extensão vale
**só para o que está escrito**, em desenvolvimento e com dados fictícios. Não
abre nem aprova Gates, não autoriza produção, dados reais ou publicação.

| Extensão | Incluído | Fica de fora |
| --- | --- | --- |
| **E1 — Pessoas, perfis, titularidade e convites** (sobre os Gates 2 e 3; [ADR-0018](../decisions/ADR-0018-people-holders-and-invites.md)) | Perfil, preferências, pessoas sem login, titularidade e responsabilidade, convites, migração dos vínculos | Alterar a política de visibilidade; papéis de acesso novos; utilizadores em vários households |
| **E2 — Calendário financeiro no módulo financeiro** ([desenho](11-calendario-financeiro-desenho.md)) | Vencimentos derivados e eventos manuais, incluindo obrigações fiscais registadas pelo utilizador | **O Gate 6 não está aberto:** sem tarefas, lembretes, notificações ou integrações externas; sem datas fiscais pré-preenchidas |
| **E3 — Biblioteca de componentes** ([proposta](13-design-system-proposta.md)) | Componentes no monorepo com as dependências existentes; migração incremental | Storybook e dependências estruturais; redesenho da aplicação |

Os incrementos 2–5 de Investimentos (Gate 5B) continuam **não autorizados**.

**Decisões de 26/11/2026 (S1-B, R1-B, R2-A, R3-A+B, C2-A, C3-B, C4-A, C5-A,
C6-A, C7-C).** O proprietário autorizou a implementação: acessos
([ADR-0020](../decisions/ADR-0020-access-control.md), que substitui, só para o
nível de leitura, a exclusão de «papéis de acesso novos» da E1), cartões de
crédito e faturas de serviços. A autenticação de dois fatores continua futura.

**Reembolsos (Gate 3).** Autorizados a 26/11/2026 com as decisões 1B, 2A, 3A com
repartição e 4A ([desenho](10-reembolsos-desenho.md),
[ADR-0019](../decisions/ADR-0019-refund-links.md)).

## Gate 7 — Gestão médica

**Bloqueado até o proprietário aprovar a política de dados médicos, retenção e
permissões.**

Objetivo: organizar informação médica por pessoa. Não-objetivo explícito:
diagnóstico ou aconselhamento clínico automatizado. Aprovação exige acesso restrito,
exportação e eliminação controlada testados.

## Gate 8 — Treino e fitness

Planos, progressão, medidas e histórico. Não-objetivo: prescrição médica ou
integração obrigatória com wearables. Entrada: modelo de pessoa estabilizado.

## Gate 9 — Património e documentos

Bens, garantias, veículos, contratos e seguros. Não-objetivo: avaliação automática
de mercado. Entrada: pipeline de ficheiros maduro.

## Gate 10 — IA e automações

> **Abertura parcial (13/12/2026, proprietário).** Autorizado só o servidor MCP de
> leitura, em desenvolvimento, com dados sintéticos: [ADR-0034](../decisions/ADR-0034-acesso-mcp-somente-leitura.md)
> e [docs/mcp](../mcp/README.md). O restante Gate 10 continua fechado, e a fase de
> escrita do MCP também. Não aprova o Gate nem autoriza exposição externa.

| Campo | Conteúdo |
| --- | --- |
| **Objetivo** | Sugestões explicáveis sobre dados aprovados |
| **Escopo** | Anomalias, previsões, pesquisa semântica controlada |
| **Não-objetivos** | **Alterações autónomas sem autorização** |
| **Entrada** | Qualidade de dados, auditoria e segurança aprovadas |
| **Aprovação** | Avaliação de precisão, privacidade, custo e explicabilidade |
| **Testes** | Regressão de prompts e modelos, falsos positivos, isolamento |
| **Rollback** | Desativar modelos preservando os dados originais |

---

## Planeamento de releases — atualização de 22/11/2026

> **Nota:** as versões abaixo são metas de desenvolvimento, não equivalem à aprovação formal dos Gates. Os critérios de entrada/saída de cada Gate acima mantêm-se vinculativos. O estado de implementação é documentado em `docs/operations/01-current-state.md` e nos respetivos PRs.

| Versão / período | Estado | Objetivo | Referência |
| --- | --- | --- | --- |
| **0.2.0** | Código integrado na `main` e tag `v0.2.0`; sem instalação operacional no servidor definitivo | Parcelamentos, backup/restauro e ecrãs de recorrências, serviços e CSV; correções de segurança | [PR #6](https://github.com/guiazca/home-erp/pull/6), [#3](https://github.com/guiazca/home-erp/issues/3) |
| **0.3.0** | Publicada a 24/11/2026 (tag `v0.3.0`) | Contas/cartões, orçamentos, correções de integridade e testes básicos do frontend; o restante da #7 (dashboard, fornecedores, convites, reembolsos) passa à 0.4.0, como consta do [CHANGELOG](../../CHANGELOG.md) | [#7](https://github.com/guiazca/home-erp/issues/7) |
| **0.4.0 — em desenvolvimento** | `0.4.0-alpha.0`; trabalho de 25–26/11 integrado em `origin/main`, sem tag nem publicação | Conteúdo já integrado e ainda não publicado (ver «Não lançado» no [CHANGELOG](../../CHANGELOG.md)): cartões alimentação, contratos e auditoria, pessoas e convites, reembolsos e calendário financeiro. Publicar só depois de uma decisão de release | [#24](https://github.com/guiazca/home-erp/issues/24), [15](../operations/15-cartoes-alimentacao.md), [16](../operations/16-contratos-e-auditoria.md) |
| **Investimentos Brasil — Gate 5B** | Incremento 1 (cadastro) integrado ([PR #20](https://github.com/guiazca/home-erp/pull/20)); incrementos 2–5 não autorizados; só dados fictícios | Operações e ligação ao ledger em incrementos posteriores, condicionados a D2 e D4–D8; não equivale a aprovação de produção | [#14](https://github.com/guiazca/home-erp/issues/14), [PR #15](https://github.com/guiazca/home-erp/pull/15) |
| **1.0.0 Stable (meta: 31/12/2026)** | [Congelamento funcional](14-congelamento-funcional-1.0.0.md) desde 26/11; critérios de saída em **proposta, por aprovar** pelo proprietário ([proposta QA-001](../reports/qa/criterios-1.0.0-proposta.md), observada a 27/11 em `71db752`) | Estabilidade, segurança, integridade financeira e qualidade; **não autoriza release nem deployment** | [14](14-congelamento-funcional-1.0.0.md) |
| **Janeiro de 2027 (meta)** | Planeado; dependente de autorização | Validação operacional e preparação para uso real no OnPromise, incluindo recuperação demonstrada num ambiente limpo | Gate 5, [#7](https://github.com/guiazca/home-erp/issues/7) |
| **Release Management & Distribution** | Implementado e integrado na `main`; ciclos Development, Beta (`0.3.0-beta.1`) e Stable (`0.3.0`) executados a 24/11/2026 | Versão semântica, canais Development/Beta/Stable, `GET /api/v1/system/version`, manifesto JSON, GitHub Releases + changelog, imagens com digest. Iniciativa transversal ordenada pelo proprietário (fora da sequência de Gates; não altera critérios de nenhum). Só consulta: sem atualização automática | [ADR-0016](../decisions/ADR-0016-release-management.md), [contrato](../operations/14-contrato-releases.md) |
| **Design System / Storybook** | Planeado; posterior à prioridade financeira | Auditoria e ADR primeiro; implementação apenas com aprovação explícita de dependências estruturais | [#5](https://github.com/guiazca/home-erp/issues/5) |
| **Central de E-mails (múltiplas contas)** | Planeada; sem urgência | Microetapas com OAuth individual, consentimento e isolamento; UI futura alinhada com Design System | [#4](https://github.com/guiazca/home-erp/issues/4) |

**Dependências e limites:** o [PR #6](https://github.com/guiazca/home-erp/pull/6) já foi integrado, a tag `v0.2.0` criada e a [issue #3](https://github.com/guiazca/home-erp/issues/3) encerrada. O [PR #15](https://github.com/guiazca/home-erp/pull/15) formaliza o Gate 5B aprovado; o [PR #20](https://github.com/guiazca/home-erp/pull/20) de investimentos foi integrado depois dessa documentação. Dados de desenvolvimento são descartáveis, mantendo-se a produção completamente fora de alcance (ver `AGENTS.md`). A meta de janeiro não autoriza instalação, publicação, dados reais nem dispensa o restauro validado exigido pelo Gate 5. Os PRs abertos não são funcionalidades integradas; a ordem de releases não altera as aprovações dos Gates.
