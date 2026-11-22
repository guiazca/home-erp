# Roadmap por Gates

**Estado:** aprovado no Gate 0

A estrutura obrigatória de um Gate e as regras de aprovação estão em
[Definição dos Gates](../constitution/06-gates-definition.md).

---

## Sequência

```
Gate 0  Fundação e decisões              ← concluído do lado documental
Gate 1  Skeleton executável
Gate 2  Identidade e household
Gate 3  Financeiro core
Gate 4  Importação, ficheiros e auditoria
Gate 5  MVP operacional e recuperação    ← fronteira para dados reais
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

## Gate 6 — Agenda e notificações

Eventos, tarefas, lembretes e recorrências. Não-objetivo: integração externa
bidirecional. Aprovação exige timezone e recorrências testadas. O módulo tem de ser
desligável sem afetar o financeiro.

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
| **0.3.0 — até dezembro de 2026 (meta)** | Em desenvolvimento; contas/cartões e orçamentos integrados (#9, #13), correções de integridade (#16–#18) e testes básicos do frontend (#19) integrados; desenho de reembolsos (#21) integrado sem funcionalidade; testes consolidados pós-merge pendentes | Gestão financeira completa: edição/arquivo e orçamentos já integrados; relatórios avançados, convites e restantes melhorias ainda pendentes | [#7](https://github.com/guiazca/home-erp/issues/7), [PR #9](https://github.com/guiazca/home-erp/pull/9), [PR #13](https://github.com/guiazca/home-erp/pull/13) |
| **Investimentos Brasil — Gate 5B** | Desenvolvimento local com dados fictícios autorizado pelo proprietário; formalização documental no PR #15 e cadastro de carteiras/ativos no PR #20, ambos ainda por integrar | Começar por carteiras e ativos; operações e integração com ledger em incrementos posteriores, condicionados às respetivas aprovações; não equivale à aprovação de produção | [#14](https://github.com/guiazca/home-erp/issues/14), [PR #15](https://github.com/guiazca/home-erp/pull/15), [PR #20](https://github.com/guiazca/home-erp/pull/20) |
| **Janeiro de 2027 (meta)** | Planeado; dependente de autorização | Validação operacional e preparação para uso real no OnPromise, incluindo recuperação demonstrada num ambiente limpo | Gate 5, [#7](https://github.com/guiazca/home-erp/issues/7) |
| **Design System / Storybook** | Planeado; posterior à prioridade financeira | Auditoria e ADR primeiro; implementação apenas com aprovação explícita de dependências estruturais | [#5](https://github.com/guiazca/home-erp/issues/5) |
| **Central de E-mails (múltiplas contas)** | Planeada; sem urgência | Microetapas com OAuth individual, consentimento e isolamento; UI futura alinhada com Design System | [#4](https://github.com/guiazca/home-erp/issues/4) |

**Dependências e limites:** o [PR #6](https://github.com/guiazca/home-erp/pull/6) já foi integrado, a tag `v0.2.0` criada e a [issue #3](https://github.com/guiazca/home-erp/issues/3) encerrada. O [PR #20](https://github.com/guiazca/home-erp/pull/20) de investimentos está empilhado sobre o documental [PR #15](https://github.com/guiazca/home-erp/pull/15), pelo que a sua integração depende da formalização correspondente. A meta de janeiro não autoriza instalação, publicação, dados reais nem dispensa o restauro validado exigido pelo Gate 5. Os PRs abertos não são funcionalidades integradas; a ordem de releases não altera as aprovações dos Gates.
