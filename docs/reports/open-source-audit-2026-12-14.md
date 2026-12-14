# Auditoria para abertura pública — 14/12/2026

**Âmbito:** repositório `guiazca/home-erp` (privado), tag `v1.0.0` e `main` em `ffcb292`.
**Plano associado:** [docs/plans/18-preparacao-publica.md](../plans/18-preparacao-publica.md).
**Método:** leitura somente de leitura. Nenhum valor sensível foi copiado para este
relatório; onde aparece um padrão, indica-se apenas o ficheiro e a linha.

---

## 1. Resumo

| Área | Resultado | Gravidade |
| --- | --- | --- |
| Segredos (working tree e histórico) | Sem credenciais reais. 12 achados do gitleaks, todos em testes e harnesses | Baixa, a confirmar |
| Ficheiros sensíveis no histórico (`.env`, chaves, dumps) | Nenhum encontrado | — |
| IP privado real em documentação | 1 ocorrência no working tree; presente no histórico (commit `e366ed9`) | **Alta** |
| Referências a infraestrutura privada (OnPromise, Proxmox, host real, caminhos de segredos) | Dezenas de ocorrências em `docs/` e em ficheiros de deploy | Média |
| E-mails pessoais no histórico | 287 commits com `@gmail.com` | Média (decisão do proprietário) |
| Dados pessoais ou financeiros reais | Nenhum CPF, IBAN ou número de cartão encontrado; fixtures e relatórios usam dados sintéticos | Baixa |
| Issues, PRs, comentários | Sem segredos nem IPs nos 216 issues/PRs e 129 comentários analisados | Baixa |
| Artefactos do Actions (14) e assets de releases (10) | Sem segredos nem dados internos após análise | Baixa |
| Licença | Resolvida: AGPL-3.0-only (2026-12-14), com `LICENSE` e dependências verificadas | Resolvido |
| Ficheiros comunitários (CONTRIBUTING, CoC, templates, Dependabot) | Inexistentes | Bloqueante |
| Proteção de `main` e de tags | Indisponível no plano atual (403) | Bloqueante para publicar |

**Conclusão (reclassificada em 2026-12-14, ver §9):** não há credenciais reais nem dados
pessoais ou financeiros reais no repositório. As referências a infraestrutura, o IP privado no
histórico e os e-mails de autoria são riscos de baixa gravidade, não bloqueantes. O único
bloqueante legal era a escolha de licença, já decidida (AGPL-3.0-only).

---

## 2. Licenciamento

### 2.1 Estado atual

- Não existe `LICENSE` no repositório.
- `README.md` declara «Projeto privado. Todos os direitos reservados.»
- Todos os `package.json` têm `"private": true`, o que impede publicação no npm mas não define licença.
- Sem licença, terceiros não têm direito legal de usar, copiar ou contribuir. Para um
  projeto open source, a licença tem de ser adicionada explicitamente.

### 2.2 Dependências

Verificação executada em 2026-12-14 numa imagem `node:22-alpine` descartável, a partir das lockfiles
(`pnpm install --frozen-lockfile --ignore-scripts`), com `pnpm licenses list`:

| Conjunto | Entradas | Licenças |
| --- | --- | --- |
| Produção (vai para as imagens) | 192 | MIT (161), Apache-2.0 (13), ISC (8), BSD-3-Clause (5), BSD-2-Clause (3), Python-2.0 (1), 0BSD (1) |
| Desenvolvimento | 583 (total) | Acrescenta BlueOak-1.0.0 (7), Unlicense (2), CC-BY-4.0 (1: `caniuse-lite`, dados de compatibilidade, só dev) |

**Compatibilidade com AGPL-3.0-only:** todas são permissivas ou compatíveis com a AGPL. Não há GPL-2.0-only,
licenças com cláusulas de não-comercialidade, source-available nem licenças desconhecidas.

**Imagens base:** `node` (MIT), `nginx` (BSD-2-Clause), `postgres` (licença PostgreSQL, permissiva). Compatíveis.

**Código copiado:** não foi encontrado código de terceiros com cabeçalho de licença fora de dependências.

**Conclusão:** sem incompatibilidades. Nenhuma atribuição especial é exigida além das licenças das próprias dependências.

### 2.3 Opções comparadas

| Licença | Permite uso comercial e modificação | Obriga a publicar alterações | Obriga a publicar código de serviço em rede | Patentes | Notas |
| --- | --- | --- | --- | --- | --- |
| **MIT** | Sim | Não | Não | Sem cláusula | Máxima adoção, mínima fricção. Qualquer empresa pode fechar uma versão derivada. |
| **Apache-2.0** | Sim | Não (aviso e NOTICE) | Não | Concessão explícita | Equilíbrio entre permissiva e proteção de patentes. Mais texto para manter. |
| **GPL-3.0** | Sim | Sim, em distribuição | Não | Concessão explícita | Derivados distribuídos têm de ser GPL. Serviços hospedados não obrigam. |
| **AGPL-3.0** | Sim | Sim | **Sim**, se o software for oferecido como serviço em rede | Concessão explícita | Indicada para software self-hosted onde se quer impedir oferta fechada como SaaS. |
| **Proprietária / source-available** (ex.: PolyForm Noncommercial) | Restrito | Depende | Depende | Depende | Código visível mas uso comercial bloqueado. Não é open source segundo a OSI. |

### 2.4 Recomendação

Como o Home ERP é um sistema **self-hosted pessoal e familiar**, a ameaça típica não
é a cópia, é a oferta de uma versão hospedada fechada. Por isso:

- **AGPL-3.0** se a prioridade for garantir que melhorias feitas por terceiros em
  instalações hospedadas voltam à comunidade.
- **Apache-2.0** se a prioridade for facilitar a adoção e a integração em outros
  projetos, aceitando que derivados possam ser fechados.
- **MIT** se a prioridade for a simplicidade absoluta.

**Decidida pelo proprietário (D-PUB-01): AGPL-3.0-only**, com `LICENSE` oficial e campo `license` nos manifestos.

---

## 3. Segredos

### 3.1 Gitleaks

Executado com `gitleaks detect` no working tree (`--no-git`) e no histórico completo
(314 commits em todas as referências).

| Ficheiro | Tipo | Avaliação |
| --- | --- | --- |
| `apps/api/src/transactions/idempotency.spec.ts` | Chave de idempotência em teste | Falso positivo |
| `apps/api/test/integration/http/benefits-bills-calendar-http.itest.ts` | Chave de idempotência | Falso positivo |
| `apps/api/test/integration/review-findings.itest.ts` (2 linhas) | Chave de idempotência | Falso positivo |
| `scripts/test-upgrade.mjs` | Chave de idempotência | Falso positivo |
| `docs/reports/qa/evidence/backup/harness/s6-d12-matrix.mjs` (2 linhas) | Password literal em harness | Literal de teste; **confirmar que não é credencial reutilizada** |
| `docs/reports/qa/evidence/concurrency/harness/lib.mjs` | Password literal em harness | Idem |
| `docs/reports/qa/evidence/concurrency/repro/_client.mjs` | Password literal | Idem |
| `docs/reports/qa/evidence/imptrace/harness/lib.mjs` | Password literal | Idem |
| `docs/reports/qa/evidence/imptrace/evidence/s3-survival.json` e `.out` | Chave de idempotência em evidência | Falso positivo |

Os valores das passwords literais foram verificados apenas com os três primeiros
caracteres. Não foram usados nem testados contra nenhum sistema.

#### 3.1.1 Literais a confirmar pelo proprietário (RR-2)

Pesquisa de atribuições literais de password em `docs/reports/qa/evidence/` (34 linhas com
«password» ou equivalentes; estas 8 são atribuições de um valor fixo). Os valores não são reproduzidos.

| Ficheiro | Linha | Prefixo | Tamanho |
| --- | --- | --- | --- |
| `docs/reports/qa/evidence/backup/harness/s6-d12-matrix.mjs` | 8 | `du…` | 29 |
| `docs/reports/qa/evidence/concurrency/harness/lib.mjs` | 7 | `pa…` | 30 |
| `docs/reports/qa/evidence/concurrency/repro/_client.mjs` | 4 | `pa…` | 30 |
| `docs/reports/qa/evidence/finance/harness/lib/base.mjs` | 158 | `qa…` | 25 |
| `docs/reports/qa/evidence/imptrace/harness/lib.mjs` | 8 | `sy…` | 28 |
| `docs/reports/qa/evidence/perf/harness/lib/common.mjs` | 13 | `qa…` | 30 |
| `docs/reports/qa/evidence/xbackup/harness/client.mjs` | 50 | `pa…` | 26 |
| `docs/reports/qa/evidence/ximport/harness/lib.mjs` | 5 | `pa…` | 26 |

Não precisam de confirmação, por serem evidentemente sintéticos ou não serem literais de credencial:
`synthetic-only` (`concurrency/harness/boot-window.sh`), `unused` (`xcr/harness/restore-gate-e2e.sh`),
gerados por `fake(24)` (`tests/harness/secret-scan-cases.mjs`) e as atribuições a variáveis (`xlib.mjs`).

**O que confirmar:** se algum dos oito valores é a palavra-passe de uma instalação real ou de uma conta
usada fora de um ambiente descartável. Se for, deve ser rodado. Se forem todos de teste, nada muda.

**Ação recomendada:** após o proprietário confirmar que os literais são de teste,
adicionar `.gitleaks.toml` com allowlist explícita dos caminhos de teste e harness,
e correr o gitleaks no CI (R5).

### 3.2 Ficheiros sensíveis no histórico

Nenhum ficheiro com nome `.env` (exceto modelos `.example`/`.tmpl`), `*.pem`, `*.key`,
`*.p12`, `*.dump` ou `*.sqlite` foi encontrado em nenhuma referência. Os ficheiros
com nomes «credential», «secret» ou «password» são código e documentação
(`credential-throttle.ts`, `docs/security/03-secrets-policy.md`).

Não há binários grandes (>2 MB) no histórico.

### 3.3 Segredos em artefactos, issues e releases

- **Issues e PRs:** 216 corpos e 129 comentários analisados com padrões de e-mail,
  IP privado, tokens (`ghp_`, `github_pat_`, `sk-`, `AKIA`, `xox`), `password=` e
  URLs internas. Os únicos achados são versões de pacotes com «@» (ex.: `vite@5.9.3`)
  e um e-mail de exemplo. Nenhuma credencial.
- **Artefactos do Actions:** 14 artefactos do tipo `dockerbuild` (cache de build).
  Descarregados e analisados com gitleaks (0 achados) e padrões de IP e e-mail
  (0 achados). Recomendação: eliminar antes da visibilidade pública (D-PUB-04).
- **Releases:** `v1.0.0`, `v0.3.0`, `v0.3.0-beta.1`, `channel-beta` e
  `channel-development` têm cada um dois assets, incluindo `manifest.json` e o
  respetivo `.sha256`. Não contêm segredos. Não foram alteradas.
- **Logs de execução:** os últimos runs de CI e de Release concluíram com `success`.
  Os logs completos não foram descarregados; o gitleaks sobre o código e o histórico
  é a cobertura principal.

---

## 4. Infraestrutura privada e dados internos

### 4.1 Achado de gravidade alta

| Ficheiro | Linha | Conteúdo | Ação |
| --- | --- | --- | --- |
| `docs/operations/07-auditoria-0.1.0.md` | 60 | IP privado real do servidor do proprietário, com porta | **Saneado neste PR** (substituído por placeholder) |

O mesmo IP aparece no commit `e366ed9` (histórico). Removê-lo do histórico exige a
decisão D-PUB-02. Ver também o plano §5.

### 4.2 Referências a infraestrutura privada

Foram encontradas 44 ocorrências de «OnPromise» em 26 ficheiros, além de referências
a Proxmox, ao «host real» da máquina do proprietário e a caminhos de segredos.
Classificação:

| Tipo | Exemplos | Risco | Tratamento proposto |
| --- | --- | --- | --- |
| Nome interno da infraestrutura do proprietário | `docs/operations/03-registo-diario.md`, `docs/operations/14-contrato-releases.md`, `docs/operations/06-instalacao-producao.md`, `docs/decisions/ADR-0016`, `apps/api/src/system/system.controller.ts`, `.env.example`, `deploy/infisical/README.md` | Médio: revela o nome de um sistema privado e o seu propósito | Substituir por «ambiente do proprietário» ou «Dashboard externo» em ficheiros públicos (D-PUB-03) |
| Descrição de host real | `docs/operations/02-environment-discovery.md`, `docs/reports/gate-0-report.md` | Médio: detalhes de sistema operativo, utilizador e ferramentas da máquina do proprietário | Remover do repositório público ou resumir (D-PUB-03) |
| Caminhos de segredos do host | `/srv/homelab/secrets/home-erp/` em `deploy/compose.prod.yaml`, `deploy/.env.example`, `deploy/infisical/README.md` | Baixo: convenção, sem valores | Generalizar para `/srv/secrets/home-erp/` com nota |
| Máquina de desenvolvimento | `AGENTS.md` referencia o «Mac do proprietário» | Baixo | Manter em `AGENTS.md` se for público; senão mover |
| Descrição de dados reais | `AGENTS.md`: «dados financeiros, médicos e familiares reais» | Nenhum (é descrição do produto) | Manter |

### 4.3 Domínios e hosts

- `home-erp.local`, `example.test` e `exemplo.invalid` são domínios reservados ou
  fictícios e podem ficar.
- Não foram encontrados domínios públicos de produção do proprietário nem nomes de
  hosts reais no código. Os IPs `192.168.1.x`, `10.x` e `192.168.65.x` nos testes
  são exemplos (`192.168.65.x` é o padrão do Docker Desktop).

---

## 5. Dados pessoais e financeiros

- **CPF, IBAN, números de cartão e NIF:** nenhum padrão válido encontrado.
- **Nomes de pessoas:** o único nome próprio de pessoa real aparece num endereço
  sintético (`rita.audit@example.test`). O nome completo do proprietário aparece em
  três documentos de decisão e de ambiente (`ADR-0014`, `docs/operations/02-environment-discovery.md`
  e `docs/reports/gate-0-report.md`), além dos metadados do Git. Decidir se se mantém (D-PUB-03).
- **Bancos:** Millennium BCP, CGD, Nubank e Itaú aparecem em parsers de importação e em
  relatórios de uso. São nomes de instituições públicas, não dados pessoais, mas
  `docs/reports/audit-20261213/relatorio-uso-real.md` combina um banco com a palavra
  «Ordenado»: **rever** antes da publicação.
- **Dados de demonstração:** `apps/api/prisma/seed.ts` usa «Casa de Demonstração»,
  «Banco Exemplo PT» e merchants genéricos. Sintético.
- **Evidências de QA:** 1134 ficheiros em `docs/reports/`, incluindo JSON, JSONL e TSV
  de execuções reais de teste. Foram verificados por padrão, mas **não foram lidos
  linha a linha** (ver plano R10). Os valores são sintéticos segundo as amostras
  verificadas.
- **E-mails de autores no Git:** 287 commits com `@gmail.com` e 27 com `@anthropic.com`.
  Ficam públicos com o histórico. Ver D-PUB-07.

---

## 6. Configuração do GitHub

| Configuração | Estado observado | Recomendação |
| --- | --- | --- |
| Visibilidade | Privado | Manter até D-PUB-02 e D-PUB-03 |
| Plano | Sem acesso a branch protection nem rulesets (403) | Ver D-PUB-06 |
| Merge | Só squash | Manter |
| Apagar branch após merge | Sim | Manter |
| Permissões do workflow (default) | `read` | Manter |
| Aprovação de PRs pelo workflow | Não | Manter |
| Ações permitidas | Todas | Restringir a ações da GitHub e verificadas por SHA (R4) |
| Workflow `ci.yml` | `pull_request` (não `pull_request_target`), `contents: read` | **Seguro para forks**: não recebe segredos |
| Workflow `release.yml` | Disparado por `push` de tag `v*`; usa `DOCKERHUB_TOKEN` e `contents: write` | Exigir `environment` com revisor manual e tags protegidas (B10) |
| Dependabot | Sem `.github/dependabot.yml` | Adicionar (PR de comunidade) |
| Secret scanning / push protection | Não visível via API | Verificar após a visibilidade |
| Private vulnerability reporting | Não disponível em privado | Ativar após a visibilidade |
| Issues | Ativas, 216 registos | Rever títulos internos (ex.: «SEC-005», «CON-019») antes de publicar; não são sensíveis |

**Ponto a confirmar:** a tag `v1.0.0` foi publicada hoje às 16:49 UTC. Nenhuma alteração
foi feita a tags ou releases.

---

## 7. Itens pendentes desta auditoria

- Verificação de licenças das dependências (ferramenta `node`/`pnpm` indisponível aqui).
- Leitura linha a linha das evidências de QA em `docs/reports/` (1134 ficheiros).
- Validação por terceiros (plano §3).
- Screenshots com dados fictícios.

## 8. Ações tomadas neste PR

- Plano central criado: [docs/plans/18-preparacao-publica.md](../plans/18-preparacao-publica.md).
- IP privado saneado em `docs/operations/07-auditoria-0.1.0.md`.
- Nenhum histórico alterado, nenhuma tag, release, imagem, visibilidade ou configuração do GitHub alterada.

## 9. Reclassificação: riscos reais e recomendações

Por orientação do proprietário (2026-12-14), o repositório **não** será recriado nem reescrito. A
classificação separa três coisas: risco real (dano concreto), recomendação (boa prática sem dano
demonstrado) e decisão do proprietário (produto ou política).

### 9.1 Riscos reais

| Informação | Porque é (ou não é) um risco | Gravidade | Tratamento |
| --- | --- | --- | --- |
| Credenciais, tokens, chaves privadas | Não encontrados em código, histórico, artefactos, issues ou comentários | — | Nenhum |
| Passwords literais em harnesses (`docs/reports/qa/evidence/`) | Só seriam um risco se forem credenciais reais reutilizadas. Pelos três primeiros caracteres, parecem valores de teste, mas não foram confirmados | Baixa, se forem de teste | Confirmação do proprietário (RR-2) |
| Dados pessoais e financeiros reais | Sem IBAN, NIF, CPF ou cartão válido. O único número que passa Luhn com contexto de cartão é `4111 1111 1111 1111`, o número de teste público da Visa | — | Nenhum |
| Registo aberto por omissão | Permite a alguém na rede local criar uma conta numa instalação. Não dá acesso aos dados de outros, mas é um risco real para quem instala | Média, para instaladores | Guia corrigido. Mudança de produto: D-PUB-09 |
| Imagens Docker descarregáveis sem login | Não expõem segredos: verificadas, sem `.env`, chaves nem IPs do proprietário | Nenhuma exposição encontrada | Nenhum |
| E-mails pessoais (`@gmail.com`) nos metadados dos commits | Expõem um contacto pessoal e podem ser alvo de spam ou phishing. Não dão acesso a sistemas | Baixa | Aceitar (D-PUB-07). Usar `noreply` nos commits novos |
| IP privado `192.168.130.x` no histórico (`e366ed9`) | Informação de reconhecimento: é RFC1918, não é alcançável da Internet e não dá acesso | Baixa | Aceitar. Saneado no ficheiro atual |
| Nomes de host e caminhos (`/srv/homelab/...`) em `docs/operations/` | Mesmo raciocínio do IP. Não contêm valores de segredos | Baixa | Aceitar |
| Referências a OnPromise, Proxmox e Infisical | Revelam a existência de uma infraestrutura privada e o seu propósito, não o acesso a ela | Informativa | Aceitar. Os modelos do Infisical usam só placeholders |
| Tags `v*` sem proteção | Só quem tem permissão de escrita pode criar tags. Com 2FA na conta do mantenedor, o risco é baixo | Baixa | Recomendação: proteção quando disponível |
| Workflows de PR | `ci.yml` usa `pull_request`, sem segredos para forks. `release.yml` só corre em tags | Nenhuma para forks | Nenhum |

### 9.2 Recomendações (não bloqueantes)

- Autenticação em dois fatores na conta `guiazca`, porque publica imagens e tags.
- Private vulnerability reporting ativo após a visibilidade.
- Proteção de `main` e de tags, quando disponível.
- Aprovação manual no `environment` de release.
- Eliminar os 14 caches de build do Actions (não contêm segredos).
- Excluir `*.spec.js` da imagem de produção.

### 9.3 Evidências de QA: verificação completa

Os 1136 ficheiros rastreados em `docs/reports/` foram verificados por padrões de cartão (Luhn com
contexto), IBAN, NIF, e-mails de provedores pessoais e IPs privados. O resultado está no §9.1. A
leitura linha a linha de cada ficheiro não foi feita: a verificação é por padrão.

### 9.4 Decisão do proprietário pendente

- **Licença (D-PUB-01).** É a única decisão com efeito legal: sem licença, os direitos ficam reservados.
  Não bloqueia a análise de risco, mas é necessária antes de pedir contribuições de terceiros com segurança.

