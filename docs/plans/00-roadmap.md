# Roadmap de módulos

**Estado:** planeamento. Este documento não impõe ordem nem bloqueia trabalho.
Cada módulo tem estado real, dependências técnicas e pendências. Vários módulos
podem avançar em paralelo, em branches separadas.

O que está implementado descreve-se em
[operations/01-current-state.md](../operations/01-current-state.md). Os
relatórios antigos de «Gate» (0 a 5) são histórico: não são normas nem
pendências de aprovação.

**Regras que se mantêm, independentemente do roadmap:**

- Dados pessoais reais só entram depois de um restauro demonstrado num ambiente
  limpo e de autorização expressa do proprietário
  ([04-data-policy](../constitution/04-data-policy.md)).
- Produção e desenvolvimento são separados
  ([AGENTS.md](../../AGENTS.md)).
- Uma tarefa atribuída ou mandato vigente autoriza o desenvolvimento integral, incluindo as decisões técnicas e de produto reversíveis. Merge, produção e dados reais seguem o AGENTS.md.
- Só escalar decisões materialmente sensíveis ou reservadas; não exigir ADR ou nova autorização por etapa. A orientação atual prevalece sobre restrições antigas de processo.

---

## Data da versão final

**1 de janeiro de 2027, às 00:00** (decisão do proprietário, 26/12/2026). Antes disso: integrar as
correções da [auditoria financeira](../audit/financial/15-ISSUES-BACKLOG.md) e fazer o teste completo
no browser ([roteiro](../reports/qa/roteiro-browser-20261226.md)).

A data não autoriza, por si, a *release*, a *tag* nem a instalação em produção: cada uma continua a
precisar de ordem própria ([AGENTS.md](../../AGENTS.md)).

## Estado dos módulos

| Módulo | Estado | Pendências e bloqueios reais |
| --- | --- | --- |
| **Fundação** (monorepo, Compose, saúde, CI) | Implementado | — |
| **Identidade e household** (sessões, Argon2id, isolamento, acessos [ADR-0020](../decisions/ADR-0020-access-control.md), limites de login) | Implementado | Falta o threat model de identidade. Política de recuperação, papéis e MFA são decisões do proprietário |
| **Financeiro** (ledger, cartões, faturas, recorrências, reembolsos, contratos, calendário financeiro) | Implementado | Mandato F1-FIN (pesquisa e desenho do módulo) em curso |
| **Importação, ficheiros e auditoria** (CSV, deduplicação, ligação manual, confirmação por movimento [ADR-0029](../decisions/ADR-0029-import-atomicity-per-movement.md)) | Implementado | Falta o threat model de ficheiros e importação. OCR e classificação por IA ficam fora |
| **Backup, restauro e operação** (Docker, ensaios de backup e atualização, pacote de produção) | Implementado e ensaiado em Docker | **Restauro num ambiente limpo real ainda não demonstrado.** Obrigatório antes de dados reais. RPO/RTO, destino e chave dos backups são decisões do proprietário |
| **Investimentos Brasil** ([proposta](08-proposta-gate-investimentos-br.md), [especificação](09-investimentos-brasil-especificacao.md), [issue #14](https://github.com/guiazca/home-erp/issues/14)) | Incremento 1 (cadastro de carteiras e ativos, [PR #20](https://github.com/guiazca/home-erp/pull/20)) | Incrementos 2 a 5 (operações, posições, rendimentos, reconciliação) **exigem nova autorização escrita** (D2, D5–D8). Só dados fictícios; sem tocar no ledger, nos enums financeiros nem em migrations existentes |
| **Agenda e notificações** | Não iniciado | Depende de [pessoas e perfis](12-perfis-e-estrutura-familiar-proposta.md) estabilizados |
| **Gestão médica** | **Bloqueado** | Aguarda a política do proprietário para dados médicos, retenção e permissões |
| **Treino e fitness** | Não iniciado | Depende do modelo de pessoa estabilizado |
| **Património e documentos** | Não iniciado | Depende do pipeline de ficheiros maduro |
| **IA e automações** | Parcial | Autorização do proprietário (13/12/2026) só para o servidor MCP de leitura, em desenvolvimento e com dados sintéticos ([ADR-0034](../decisions/ADR-0034-acesso-mcp-somente-leitura.md), ainda «Proposto»; [docs/mcp](../mcp/README.md)). A fase de escrita e o restante continuam por autorizar |
| **Design system e biblioteca de componentes** | Em curso: plano por fases ([PR #230](https://github.com/guiazca/home-erp/pull/230)) | Execução pela rotina das 03:00; [proposta](13-design-system-proposta.md), [plano](16-biblioteca-componentes-storybook.md). Storybook e dependências estruturais exigem aprovação |
| **Central de e-mails (várias contas)** | Planeado, sem urgência | OAuth individual, consentimento e isolamento antes de implementar |

---

## Dependências técnicas

```
Identidade e household ──► Financeiro ──► Importação e ficheiros
        │                       │                 │
        ▼                       ▼                 ▼
  Pessoas e perfis ──► Agenda        Património e documentos
        │
        ▼
  Treino e fitness

Backup e restauro: obrigatório antes de dados reais, independente dos módulos.
IA e automações: depende de qualidade de dados, auditoria e segurança estáveis.
```

Cada módulo deve poder ser desligado sem afetar os restantes. A agenda não pode
introduzir dependências no financeiro, e vice-versa.

---

## Descrição por módulo

### Agenda e notificações

Eventos, tarefas, lembretes e recorrências. Não-objetivo: integração externa
bidirecional. Critérios de conclusão: timezone e recorrências testadas; módulo
desligável sem afetar o financeiro.

### Gestão médica

**Bloqueado até o proprietário aprovar a política de dados médicos, retenção e
permissões.**

Objetivo: organizar informação médica por pessoa. Não-objetivo explícito:
diagnóstico ou aconselhamento clínico automatizado. Critérios de conclusão: acesso
restrito, exportação e eliminação controlada testados.

### Treino e fitness

Planos, progressão, medidas e histórico. Não-objetivo: prescrição médica ou
integração obrigatória com wearables.

### Património e documentos

Bens, garantias, veículos, contratos e seguros. Não-objetivo: avaliação automática
de mercado.

### IA e automações

Objetivo: sugestões explicáveis sobre dados aprovados (anomalias, previsões,
pesquisa semântica controlada).

Não-objetivos: **alterações autónomas sem autorização** e escrita da IA em dados
financeiros, médicos ou pessoais. Critérios de conclusão: avaliação de precisão,
privacidade, custo e explicabilidade; regressão de prompts e modelos; testes de
isolamento; desativação dos modelos sem perda dos dados originais.

---

## Investimentos Brasil — autorizações

- **Incremento 1 (cadastro):** autorizado e implementado. Carteiras e ativos
  brasileiros, edição, arquivo, auditoria e isolamento por household.
- **Incrementos 2 a 5:** não autorizados. Dependem de nova autorização escrita do
  proprietário.
- **Dados:** só fictícios, em desenvolvimento e testes. Não autoriza produção nem
  dados reais.
- **Não-objetivos:** cotações automáticas, importação de corretoras/B3, apuração
  fiscal, rentabilidade percentual, benchmarks, simuladores, execução de ordens,
  moeda estrangeira, cripto, IA que escreva em dados.
- **Reversão:** reverter o PR; migrations aditivas.

---

## Extensões limitadas de 26/11/2026

Autorização escrita do proprietário (26/11/2026, 2.ª sessão). Cada extensão vale
**só para o que está escrito**, em desenvolvimento e com dados fictícios. Não
autoriza produção, dados reais ou publicação.

| Extensão | Incluído | Fica de fora |
| --- | --- | --- |
| **E1 — Pessoas, perfis, titularidade e convites** ([ADR-0018](../decisions/ADR-0018-people-holders-and-invites.md)) | Perfil, preferências, pessoas sem login, titularidade e responsabilidade, convites, migração dos vínculos | Alterar a política de visibilidade; utilizadores em vários households |
| **E2 — Calendário financeiro** ([desenho](11-calendario-financeiro-desenho.md)) | Vencimentos derivados e eventos manuais, incluindo obrigações fiscais registadas pelo utilizador | Tarefas, lembretes, notificações ou integrações externas (pertencem à agenda); datas fiscais pré-preenchidas |
| **E3 — Biblioteca de componentes** ([proposta](13-design-system-proposta.md)) | Componentes no monorepo com as dependências existentes; migração incremental | Storybook e dependências estruturais; redesenho da aplicação |

**Decisões de 26/11/2026 (S1-B, R1-B, R2-A, R3-A+B, C2-A, C3-B, C4-A, C5-A,
C6-A, C7-C).** O proprietário autorizou a implementação de acessos
([ADR-0020](../decisions/ADR-0020-access-control.md), que substitui, só para o
nível de leitura, a exclusão de «papéis de acesso novos» da E1), cartões de
crédito e faturas de serviços. A autenticação de dois fatores continua futura.

**Reembolsos.** Autorizados a 26/11/2026 com as decisões 1B, 2A, 3A com repartição
e 4A ([desenho](10-reembolsos-desenho.md), [ADR-0019](../decisions/ADR-0019-refund-links.md)).

---

## Planeamento de releases

> **Nota:** as versões são metas de desenvolvimento. O estado de implementação
> está em [operations/01-current-state.md](../operations/01-current-state.md) e nos
> respetivos PRs.

| Versão / período | Estado | Objetivo | Referência |
| --- | --- | --- | --- |
| **0.2.0** | Código integrado na `main` e tag `v0.2.0`; sem instalação operacional no servidor definitivo | Parcelamentos, backup/restauro e ecrãs de recorrências, serviços e CSV; correções de segurança | [PR #6](https://github.com/guiazca/home-erp/pull/6), [#3](https://github.com/guiazca/home-erp/issues/3) |
| **0.3.0** | Publicada a 24/11/2026 (tag `v0.3.0`) | Contas/cartões, orçamentos, correções de integridade e testes básicos do frontend | [#7](https://github.com/guiazca/home-erp/issues/7), [CHANGELOG](../../CHANGELOG.md) |
| **0.4.0** | Sem tag própria: o conteúdo foi publicado dentro da 1.0.0 (14/12/2026) | Cartões alimentação, contratos e auditoria, pessoas e convites, reembolsos e calendário financeiro | [#24](https://github.com/guiazca/home-erp/issues/24), [15](../operations/15-cartoes-alimentacao.md), [16](../operations/16-contratos-e-auditoria.md) |
| **1.0.0 Stable** | Publicada a 14/12/2026 (tag `v1.0.0`, marcada como Latest). A instalação em produção não foi atualizada | Estabilidade, segurança, integridade financeira e qualidade. Critérios de saída: [proposta QA-001](../reports/qa/criterios-1.0.0-proposta.md) | [CHANGELOG](../../CHANGELOG.md), [estado atual](../operations/01-current-state.md) |
| **Janeiro de 2027 (meta)** | Planeado; dependente de autorização | Validação operacional e preparação para uso real no OnPromise, incluindo restauro demonstrado num ambiente limpo | Backup e restauro; [#7](https://github.com/guiazca/home-erp/issues/7) |
| **Release Management & Distribution** | Implementado; canais Development, Beta e Stable usados (`0.3.0-beta.1`, `0.3.0`, `1.0.0`) | Versão semântica, canais, `GET /api/v1/system/version`, manifesto JSON, GitHub Releases, imagens com digest. Só consulta: sem atualização automática | [ADR-0016](../decisions/ADR-0016-release-management.md), [contrato](../operations/14-contrato-releases.md) |

**Limites:** a meta de janeiro não autoriza instalação, publicação ou dados reais.
Os PRs abertos não são funcionalidades integradas.
