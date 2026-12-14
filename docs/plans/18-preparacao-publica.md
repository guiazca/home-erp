# Plano: abertura pública do repositório existente

**Estado:** em execução · **Última atualização:** 2026-12-14
**Decisão de método (proprietário, 2026-12-14):** tornar **este** repositório público, preservando
histórico, commits, issues, PRs, tags e releases. Não criar outro repositório nem reescrever o
histórico sem uma necessidade concreta e demonstrada.
**Referência:** issue [#209](https://github.com/guiazca/home-erp/issues/209).
**Relatório que sustenta este plano:** [docs/reports/open-source-audit-2026-12-14.md](../reports/open-source-audit-2026-12-14.md).

Fica fora deste plano a própria mudança de visibilidade. Só será feita com autorização expressa do
proprietário, após revisão deste plano.

---

## 1. Critério de classificação

- **Risco real:** informação que, publicada, permite um dano concreto (acesso a um sistema,
  identificação de uma pessoa, uso de uma credencial). Tem de ser tratada antes da visibilidade, ou
  aceite por decisão escrita do proprietário.
- **Recomendação:** boa prática sem dano concreto demonstrado. Não bloqueia a visibilidade.
- **Decisão do proprietário:** escolha de produto, política ou aparência. Não é requisito para publicar.

Referências a OnPromise, Proxmox ou Infisical, IPs privados e e-mails de autoria **não são, por si,
bloqueantes**. O que conta é o dano concreto que cada um permite (ver relatório, §9).

## 2. Riscos reais: estado

| # | Risco | Gravidade | Estado | Tratamento |
| --- | --- | --- | --- | --- |
| RR-1 | Credenciais ou segredos reais no código ou no histórico | — | **Não encontrados** (gitleaks, padrões, 314 commits, artefactos, issues, comentários) | Nenhum |
| RR-2 | Passwords literais nos harnesses de `docs/reports/qa/evidence/` | Baixa, se forem de teste | **Por confirmar pelo proprietário**: são literais de teste ou credenciais reutilizadas | Confirmar. Se alguma for credencial real, rodá-la antes de publicar |
| RR-3 | Dados pessoais ou financeiros reais em fixtures e evidências | Média | **Não encontrados**: nenhum IBAN, NIF, CPF ou número de cartão válido (o único número de cartão é o de teste público `4111…1111`) | Concluído |
| RR-4 | Registo de novas contas aberto por omissão na rede local | Média, para quem instala | Documentado no guia; o comportamento do produto não muda | Guia corrigido (#221). Mudança de produto: D-PUB-09 |
| RR-5 | Publicação de imagens Docker por qualquer tag `v*` | Baixa, enquanto só o mantenedor tiver permissão de escrita | Sem proteção de tags (requer GitHub Pro ou repositório público) | Recomendação: proteger tags quando disponível |
| RR-6 | Imagens `guiazca/home-erp` no Docker Hub: o repositório parece privado (pull anónimo negado; API pública 404) | Nenhuma exposição nas camadas (0 segredos, 0 `.env`). O problema é de disponibilidade para terceiros, não de confidencialidade | Corrigido no guia (volta a pedir `docker login`) | Decisão D-PUB-08: tornar o repositório de imagens público no Docker Hub, ou manter privado e documentar |
| RR-7 | E-mails pessoais (Gmail) nos metadados dos commits | Baixa: exposição de contacto, sem acesso a sistemas | Aceite por decisão do proprietário (ver §4) | Decisão D-PUB-07 |
| RR-8 | IP privado do servidor no histórico (`e366ed9`) e nomes de host/caminhos em `docs/operations/` | Baixa: informação de reconhecimento, sem acesso; o IP é RFC1918 e não é alcançável da Internet | Saneado no ficheiro atual; permanece no histórico | Aceite. Não reescrever |

**Conclusão:** não há riscos reais de gravidade alta por tratar. RR-2 é a única verificação que
depende do proprietário, e só se tornaria um risco se houver uma credencial real.

## 3. Trabalhos concluídos

| Trabalho | PR |
| --- | --- |
| Auditoria de segredos, dados e infraestrutura (histórico, artefactos, issues, comentários, imagens) | #217 |
| Plano e relatório | #217 |
| Saneamento do IP no ficheiro atual | #217 |
| Comunidade: CONTRIBUTING, CODE_OF_CONDUCT, SECURITY, templates, Dependabot | #218 |
| README em inglês e português | #219 |
| Correções ao guia de instalação após validação por terceiros | #221 |
| Ações do CI fixadas por SHA | #222 |
| Validação de instalação (arranque, registo, backup, restauro isolado) | #221, relatório `install-validation-2026-12-14.md` |
| Reclassificação de riscos e verificação das evidências | este PR |

## 4. Decisões do proprietário

Decisões tomadas pelo proprietário em 2026-12-14 estão marcadas como tal. Nenhuma bloqueia a visibilidade, exceto a confirmação de RR-2.

| ID | Decisão | Tipo | Recomendação |
| --- | --- | --- | --- |
| D-PUB-01 | Licença | **Decidida pelo proprietário: AGPL-3.0-only.** `LICENSE` adicionado; campo `license` nos manifestos; dependências verificadas (ver relatório §2.2) | — |
| D-PUB-07 | E-mails pessoais nos commits históricos | **Risco residual aceite pelo proprietário** (RR-7). Os commits novos usam `noreply` | — |
| D-PUB-05 | Contacto para o código de conduta | Texto em falta | Definir um contacto, ou remover a frase do placeholder. Não é um bloqueante técnico |
| D-PUB-08 | Visibilidade das imagens Docker | **Decidida: manter públicas.** Não remover imagens publicadas | — |
| D-PUB-09 | Registo aberto por omissão | **Melhoria futura de produto**, não requisito de abertura. O guia já manda fechar o registo | — |
| D-PUB-03 | Manter ou mover `docs/operations/` e `docs/reports/` | Preferência de organização | Manter. O conteúdo não contém segredos nem dados pessoais verificados |
| D-PUB-04 | Eliminar os 14 caches de build do Actions | Limpeza | Opcional. Não contêm segredos |
| D-PUB-06 | Plano GitHub Pro | Custo | Opcional. A proteção de `main` e de tags fica disponível em repositório público sem Pro |

## 5. Melhorias recomendadas (não bloqueantes)

- Ativar private vulnerability reporting logo após a visibilidade pública (o SECURITY.md já o indica).
- Aprovação manual no `environment` do workflow de release, com o secret do Docker Hub nesse ambiente. Requer GitHub Pro ou repositório público.
- Proteção de tags `v*` e de `main`, quando disponível.
- Confirmar a autenticação em dois fatores na conta `guiazca`, porque ela pode publicar imagens e tags.
- Excluir `*.spec.js` da imagem de produção (F7 do relatório de validação).
- ~~Verificação de licenças das dependências~~ — concluída (relatório §2.2).
- Screenshots com dados fictícios.
- Validação de atualização entre versões, quando existir uma versão posterior a 1.0.0.

## 6. Checklist de abertura pública

Só os itens da lista que ficam marcados são necessários. O resto é recomendação.

- [ ] RR-2 confirmado pelo proprietário (passwords de harness são de teste) — ver relatório §3.1
- [x] D-PUB-01 licença AGPL-3.0-only decidida e `LICENSE` adicionado
- [ ] D-PUB-05 contacto definido, ou frase removida do código de conduta
- [x] Gitleaks e padrões de segredos sem achados reais (histórico completo, artefactos, issues)
- [x] Dados pessoais e financeiros verificados em fixtures e evidências
- [x] CI verde em `main`
- [x] Guia de instalação corrigido
- [ ] Autorização expressa do proprietário para mudar a visibilidade, após revisão deste plano
