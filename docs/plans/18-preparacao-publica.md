# Plano central: preparação para abertura pública

**Estado:** em execução · **Última atualização:** 2026-12-14
**Âmbito:** tornar o Home ERP apto a ser público e open source. Não inclui alterar
visibilidade, reescrever histórico, mudar licença nem introduzir funcionalidades.
Critérios de aceitação de referência: issue [#209](https://github.com/guiazca/home-erp/issues/209).

Relatório de auditoria que sustenta este plano:
[docs/reports/open-source-audit-2026-12-14.md](../reports/open-source-audit-2026-12-14.md).

---

## 1. Princípios de execução

- Trabalho em branches curtas e pequenos PRs, com CI verde antes de integrar.
- Nenhuma alteração à tag `v1.0.0` nem às imagens Docker já publicadas.
- Nada é apagado sem decisão do proprietário: o que é sensível é saneado ou
  segregado, e a remoção fica como decisão pendente.
- Decisões de política (licença, estratégia de histórico, visibilidade) pertencem
  ao proprietário. O agente propõe e documenta opções.

## 2. Classificação dos trabalhos

Legenda de estado: ✅ concluído · 🔄 em curso · ⬜ por iniciar · ⛔ bloqueado por decisão

### 2.1 Bloqueantes para abertura pública

| # | Trabalho | Estado | Onde / PR |
| --- | --- | --- | --- |
| B1 | Auditoria de segredos (working tree, histórico completo, branches, tags) | ✅ | Relatório de auditoria |
| B2 | Auditoria de dados pessoais, financeiros e de infraestrutura | ✅ | Relatório de auditoria |
| B3 | Sanear o IP privado real em `docs/operations/07-auditoria-0.1.0.md` | 🔄 | PR `docs/open-source-audit` |
| B4 | Decidir a licença (opções comparadas; decisão do proprietário) | ⛔ | D-PUB-01 |
| B5 | Decidir a estratégia para o histórico com dados de infraestrutura e e-mails pessoais (saneamento, repositório novo limpo ou aceitar) | ⛔ | D-PUB-02 |
| B6 | Decidir o destino de `docs/operations/`, `docs/reports/` e das referências a OnPromise/Proxmox | ⛔ | D-PUB-03 |
| B7 | Documentação de contribuição, código de conduta e política de segurança coerentes com um repositório público | 🔄 | PR `chore/open-source-community` |
| B8 | Canal privado de reporte de vulnerabilidades (GitHub Private Vulnerability Reporting) | ⬜ | Só após a visibilidade pública; ver §4 |
| B9 | Proteção de `main` e de tags de release | ⛔ | Requer GitHub Pro ou repositório público; ver §4 |
| B10 | Proteção do workflow de release (`environment` com revisor, secrets só nesse ambiente) | ⬜ | PR de CI, a seguir |

### 2.2 Recomendados antes da abertura

| # | Trabalho | Estado | Onde / PR |
| --- | --- | --- | --- |
| R1 | README público em inglês, com versão em português | 🔄 | PR `docs/readme-public` |
| R2 | Templates de issues e de pull requests (incluindo regras para contribuições por agentes de IA) | 🔄 | PR `chore/open-source-community` |
| R3 | Dependabot (GitHub Actions e npm) com atualizações agrupadas | 🔄 | PR `chore/open-source-community` |
| R4 | Pin de GitHub Actions por SHA | ⬜ | PR de CI |
| R5 | Scanner de segredos no CI com allowlist explícita (`.gitleaks.toml`) | ⬜ | PR de CI |
| R6 | Remover ou anonimizar os artefactos de build do Docker guardados no Actions (14 ficheiros, sem segredos encontrados) | ⛔ | D-PUB-04 |
| R7 | Screenshots com dados fictícios (requer ambiente com Node/pnpm ou Docker) | ⬜ | A planear |
| R8 | Validação de instalação por terceiros em ambiente descartável, só com documentação pública | 🔄 | Parcial: arranque, registo, backup e restauro isolado validados; upgrade, Infisical, HTTPS e Debian real por validar. Ver `docs/reports/install-validation-2026-12-14.md` |
| R9 | Checklist de backup, restauro e atualização revisto para o leitor externo | ⬜ | Após R8 |
| R10 | Confirmar que nenhum dos 1134 ficheiros de `docs/reports/` contém dados reais ou caminhos privados | ⬜ | Após D-PUB-03 |
| R11 | Verificar licenças das dependências (`pnpm licenses`) e das imagens base dos Dockerfiles; `node`/`pnpm` indisponíveis na máquina de auditoria | ⬜ | A executar com ambiente Node |

### 2.3 Melhorias futuras

- Storybook e biblioteca de componentes (planeamento em `docs/plans/16-…`).
- Dashboard de versões ou canal de atualização para instalações externas.
- Política de suporte com SLA explícito, quando houver mais de um mantenedor.

## 3. Validação por terceiros (R8)

Ainda não executada. Critérios a cumprir, todos com dados fictícios e em ambiente
descartável:

- [ ] Instalação seguindo apenas a documentação pública.
- [ ] Imagens Docker acessíveis ao público, ou preparadas para publicação.
- [ ] Sem dependências obrigatórias de serviços privados (o Infisical é opcional).
- [ ] Configuração inicial e criação do administrador funcionam.
- [ ] Backup, restauro e atualização documentados e testados.

## 4. Limitações da conta no GitHub (repositório privado, plano atual)

Verificado a 2026-12-14 com `gh api`:

| Funcionalidade | Estado | Consequência |
| --- | --- | --- |
| Branch protection de `main` | 403 — requer GitHub Pro ou repositório público | Proteção continua a ser política, não mecanismo (ver [07-commit-and-review-policy](../constitution/07-commit-and-review-policy.md)) |
| Rulesets (incl. proteção de tags) | 403 — idem | Proteção de tags `v*` não é verificável nem configurável; assumir que não existe |
| Private vulnerability reporting | Só disponível em repositório público | SECURITY.md indica o canal, mas o canal só fica ativo após a visibilidade |
| Secret scanning / push protection | Não visível via API | Verificar após a visibilidade |
| Permissões do workflow | `default_workflow_permissions: read`; `can_approve_pull_request_reviews: false` | Boa base |
| Ações permitidas | `allowed_actions: all`, sem pin obrigatório por SHA | Recomendado restringir (R4) |
| Merge | Só squash (já configurado) | Mantém-se |

## 5. Decisões pendentes do proprietário

| ID | Decisão | Opções | Recomendação do agente |
| --- | --- | --- | --- |
| D-PUB-01 | Licença do código | Ver §2 do relatório: MIT, Apache-2.0, AGPL-3.0, GPL-3.0, licença proprietária com código visível | AGPL-3.0 se a prioridade for impedir que terceiros explorem o serviço fechado; Apache-2.0 se a prioridade for adoção ampla e patentes. Decisão sua. |
| D-PUB-02 | Estratégia para o histórico | (a) tornar este repositório público tal como está; (b) reescrever o histórico (`git filter-repo`) para remover o IP e os e-mails pessoais, com force-push e perda de referências de PRs; (c) publicar um repositório novo, limpo (um commit inicial ou histórico saneado), mantendo este privado | (c). Preserva o histórico privado de desenvolvimento e não exige force-push. |
| D-PUB-03 | Destino de `docs/operations/`, `docs/reports/` e `AGENTS.md` | (a) manter tudo no repositório público; (b) mover para fora do repositório público (só no privado); (c) manter só os documentos de produto e de arquitetura | (c), depois de rever o conteúdo de cada pasta. |
| D-PUB-04 | Artefactos de build do Docker no Actions (14) | Manter; eliminar após confirmação | Eliminar antes da visibilidade. Conteúdo verificado: sem segredos nem IPs. |
| D-PUB-05 | Contacto para código de conduta e reporte de vulnerabilidades | Email dedicado; formulário; apenas GitHub | Email dedicado ou apenas o canal privado do GitHub. |
| D-PUB-06 | Plano GitHub para proteção de `main` e tags | Subscrever GitHub Pro; manter privado sem proteção; publicar | Publicar só depois de D-PUB-02 e com GitHub Pro se quiser rulesets em repositório privado. |
| D-PUB-07 | E-mails pessoais nos commits históricos (287 commits com `@gmail.com`) | Aceitar; reescrever (ver D-PUB-02); usar e-mail `noreply` a partir de agora | Usar `noreply` a partir de já; o histórico depende de D-PUB-02. |
| D-PUB-08 | Visibilidade das imagens Docker (`guiazca/home-erp`) e tag `latest`. **Verificado a 2026-12-14: as imagens já são descarregáveis sem login.** | (a) manter públicas, com o guia corrigido; (b) tornar privadas, o que impede a instalação por terceiros com as imagens publicadas; (c) só depois da abertura, com a publicação controlada | (a), com aprovação manual no `environment` de release (B10) para as próximas publicações. Não remover imagens já publicadas. |
| D-PUB-09 | Registo de novos utilizadores aberto por omissão (`instance_settings.registrationOpen`) | (a) manter aberto e documentar o fecho (já feito no guia); (b) fechar por omissão após a primeira conta, com mudança de comportamento do produto | (b). Com o guia atual, quem instala tem de fechar o registo à mão. Requer alteração de produto e decisão sua. |

## 6. Registo de PRs

| Branch | Conteúdo | Estado |
| --- | --- | --- |
| `docs/open-source-audit` (PR #217) | Plano central, relatório de auditoria, saneamento do IP | Integrado (`c0aa174`) |
| `chore/open-source-community` (PR #218) | CONTRIBUTING, CODE_OF_CONDUCT, SECURITY, templates, Dependabot | Integrado (`9c35d1c`) |
| `docs/readme-public` (PR #219) | README em inglês e português | Integrado (`0dc3731`) |
| `docs/install-validation-fixes` | Correções do guia de instalação (F1–F5 e F6 do relatório de validação) e relatório de validação | Em PR |

## 7. Checklist de abertura pública

- [ ] B4 licença decidida e ficheiro `LICENSE` adicionado
- [ ] B5/D-PUB-02 estratégia de histórico executada e verificada
- [ ] B6/D-PUB-03 documentos internos tratados
- [ ] Gitleaks no histórico e no working tree sem achados não justificados
- [ ] Sem IPs privados, domínios internos, nomes de hosts ou caminhos reais
- [ ] Sem dados pessoais nem financeiros reais em fixtures, evidências e screenshots
- [ ] CI verde no `main` e nos PRs
- [ ] Private vulnerability reporting ativo
- [ ] Proteções de `main` e de tags configuradas (ou risco aceite por escrito)
- [ ] Workflow de release com aprovação manual e secrets confinados ao ambiente
- [ ] Validação por terceiros (R8) registada
- [ ] Proprietário autoriza explicitamente a mudança de visibilidade após revisão do relatório final
