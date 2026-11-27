# QA-001 — Passagem para uma sessão nova

**Atualizado:** 27/11/2026, encerramento. Este documento basta para começar uma
sessão nova **sem a conversa anterior**. O histórico do checkpoint intermédio
está no git (`git log -p -- docs/reports/qa/CONTINUACAO.md`).

> **Está na branch `docs/qa-001-deep-audit`, não na `main`.** Para o ler a partir
> de outra branch:
> `git fetch origin && git show origin/docs/qa-001-deep-audit:docs/reports/qa/CONTINUACAO.md`

## Em que ponto está

- **QA-001, fases 1 e 2: concluídas.** Auditado o commit `71db752` (0.4.0 Alpha).
- **NO-GO**, aceite pelo proprietário em 27/11, tal como as limitações.
- **126 defeitos de produto confirmados, 125 abertos** (P0: 5 abertos mais a
  SEC-001, corrigida só em branch; P1: 22). O **P0 de login em produção**,
  anterior à auditoria, continua aberto e não está nesta contagem.
- **A fase de correções (3 a 5) não começou nem está autorizada.** O proprietário
  inicia-a à parte, depois de analisar o catálogo.
- A sessão QA-001 está **encerrada**: não retomar nem repetir os seus blocos.

## Ordem de leitura

1. [`AGENTS.md`](../../../AGENTS.md), que é vinculativo, e o
   [mandato](00-mandato.md) da QA-001 (as referências §N).
2. [Relatório executivo](relatorio-executivo.md) e
   [decisões pendentes](decisoes-pendentes.md).
3. [Catálogo de defeitos](catalogo-de-defeitos.md); o detalhe está em
   [`achados/`](achados/).
4. [Limitações](limitacoes.md), [matriz](matriz-de-cobertura.md),
   [bloqueadores da RC](bloqueadores-rc.md) e
   [critérios propostos](criterios-1.0.0-proposta.md).
5. [Registo de execuções](02-registo-de-execucoes.md), com os incidentes.

## Branches

| Branch | Ponta | No `origin` | Na `main` |
| --- | --- | --- | --- |
| `main` | `334040b` à data deste documento (a rotina pode acrescentar commits) | sim | — |
| `docs/qa-001-deep-audit` | ver `git ls-remote`; só `docs/` face à `main` | sim | não |
| `fix/sec-001-body-parser` | `70e8d92` | sim | **não** |
| `fix/sec-001-throttle-persistence` | `0756596` (tem as mesmas alterações da anterior, sem descender dela; ADR-0025 **Proposto**) | sim | **não** |
| `fix/tst-001-recurring-day-change` | `1ba68df` | **não: só no Mac do proprietário** | não |

CI: não corre em *pushes* destas branches. Estado e verificações locais no
[relatório](relatorio-executivo.md#publicacao).

## Regras em vigor

**Autorizações até 27/11/2026.** Cada autorização de **push** valeu só para a ronda
em que foi dada: **para qualquer push novo é preciso pedir.** A ronda de 27/11
incluiu o push das três branches e o push seguinte da branch da auditoria com a
atualização final do relatório; terminou com o encerramento da sessão.

**Não autorizado:** **qualquer merge**, incluindo as branches da SEC-001, a da
TST-001 e a da auditoria (a exceção é a autorização de 03/11, que vale **só para a
rotina diária** e as branches dela); push novo; aprovação definitiva do ADR-0025; retirar a reserva do registo diário; fase geral de correções; novas
funcionalidades; releases; deployment; acesso à produção; dados reais.

O **congelamento funcional**
([decisão](../../plans/14-congelamento-funcional-1.0.0.md)) mantém-se. A data-alvo
da 1.0.0 é 31/12/2026, mas **a qualidade e a segurança prevalecem**.

Regras que o proprietário fixou durante a auditoria:

1. Ninguém contorna uma restrição de ferramentas, permissões ou escrita com outro
   nome, caminho ou mecanismo. Um bloqueio documenta-se. **Não se repete nem se
   delega uma operação bloqueada.**
2. BKP-005: o segundo resultado é **evidência complementar de reprodução
   orientada**, **não** uma reprodução independente às cegas. Manter a distinção.
3. Importação, critérios **obrigatórios**: rastreabilidade de cada linha; nenhuma
   perda silenciosa de movimentos legítimos; sem duplicações; pré-visualização e
   confirmação coerentes.
4. CON-001, CON-008 e CON-015 bloqueiam a Release Candidate. Nas correções,
   atenção especial a atomicidade, idempotência e recuperação segura quando a
   resposta HTTP se perde.
5. Mac: vigiar disco, memória, processos, contentores e volumes; confirmar o alvo
   antes de limpar e **verificar** depois; nunca `prune`; nunca tocar em
   `home-erp-postgres` nem no volume `home-erp-postgres-data`. Esta proteção foi
   fixada para a QA-001 e é mais restritiva do que a autorização sobre dados de
   desenvolvimento do `AGENTS.md`: na remediação, **perguntar** antes de a
   afrouxar.
6. Resultados fiáveis acima de velocidade; desempenho medido sem outra carga.

## Rotina diária (alterada em 27/11 por ordem do proprietário)

- `trig_01D7oELh4ZrpzNu63KAXKz4V`, diária às 03:00 de Lisboa, **horário
  inalterado**. O *prompt* completo está em
  [04-rotina-diaria.md](../../operations/04-rotina-diaria.md) **desta branch**; a
  cópia na `main` ainda descreve a missão antiga.
- A missão fala numa «sessão principal» para os problemas críticos: é a
  remediação que o proprietário há de iniciar à parte. **A rotina não a
  autoriza.**
- **Regra por conciliar:** o `AGENTS.md` diz para nunca fazer commit direto na
  `main`, mas a prática existente (e o *prompt*) publica na `main` o registo
  diário e a reserva. Está na [D17](decisoes-pendentes.md#d17).
- **Missão:** só remediação de defeitos QA-001 simples (P3, P2 simples, TST
  simples, documentação), um por execução; nunca P0/P1 nem as áreas excluídas.
- **Execução de 27/11 (antes da alteração):** parou no primeiro passo, sem mudar
  nada, por uma divergência que **não existe**: os commits que julgou só locais
  estão todos no `origin/main`. A causa mais provável é um clone parcial; uma
  [simulação](evidence/coord/evidence/publication/rotina-clone-parcial-simulacao.txt)
  reproduz a falha e mostra que o passo novo a resolve. **A *sandbox* não foi
  inspecionada.**
- **Por confirmar:** a primeira execução com a missão nova (28/11, ~03:06). Ver o
  registo dela antes de a dar como boa.
- **Em tensão:** enquanto a [reserva](decisoes-pendentes.md#d16) existir, quase não
  pode corrigir. Ver também [D17](decisoes-pendentes.md#d17),
  [D18](decisoes-pendentes.md#d18) e [D19](decisoes-pendentes.md#d19).
- **A sessão de remediação tem de combinar com a rotina:** reservar as suas áreas
  no registo diário (exige autorização de push) e fazer `git fetch` antes de
  começar.

## Antes de começar a remediação

1. `git fetch origin`; confirmar a ponta da `main` e o que a rotina tiver feito.
2. Confirmar a autorização e as decisões; **não deduzir** uma autorização de uma
   recomendação.
3. Verificar a [TST-001](evidence/tst-001-fix/README.md): se ainda não estiver na
   `main`, a integração falha entre os dias 6 e 25 a partir de 6/12/2026, também
   nas branches da SEC-001.
4. Os defeitos foram observados em `71db752`: reconfirmar cada um na base atual.
5. Seguir a [ordem proposta](relatorio-executivo.md#ordem-proposta-para-a-fase-de-correções),
   se for aprovada: teste a falhar, menor correção segura, documentação, commit e
   **reauditoria por outro agente**.

## Ambientes e instrumentos

- Docker no Mac. Ambiente do proprietário: contentor `home-erp-postgres`
  (`127.0.0.1:5434`) e volume `home-erp-postgres-data`. **Não usar nos testes.**
- PostgreSQL descartável:
  [`qa-pg.sh`](evidence/coord/harness/qa-pg.sh) (`up <área> <porta>`,
  `down <área>`), nomes `home-erp-qa-*`, só em *loopback*.
- Integração: `TEST_DATABASE_URL` tem de acabar em `_it`; base nova e
  `prisma migrate deploy`.
- Relógio deslocado: [`run-date.sh`](evidence/tst-001-fix/run-date.sh). **Atenção:**
  só desloca o relógio do JavaScript; o Prisma grava a data real, e mais de 7 dias
  no futuro fazem falhar 4 testes de acesso por artefacto.
- API construída para verificações:
  [`with-api.mjs`](evidence/coord/harness/with-api.mjs) (espera pelo evento de
  arranque); interface: [`with-web.mjs`](evidence/coord/harness/with-web.mjs).
  Exemplo de verificação:
  [`closing-security.mjs`](evidence/coord/harness/closing-security.mjs).
- **Antes de usar o `run-date.sh`:** copiar `run-date.sh`, `shift-clock.cjs` e
  `shift-db.sql` para uma pasta temporária (o guião escreve os registos ao lado
  dele) e seguir a preparação no
  [README da TST-001](evidence/tst-001-fix/README.md#como-repetir).
- **Antes de usar o `closing-security.mjs`:** `pnpm install --frozen-lockfile`,
  `pnpm db:generate` e `pnpm build`; limpar `CORS_ORIGINS` do ambiente (a
  verificação conta com o valor por omissão); base **nova**; e dar como endereço
  **só** `http://127.0.0.1:<porta>` da API que o `with-api.mjs` arranca: o guião
  confirma o nome do contentor, **não** o endereço, e regista um administrador no
  alvo. Chamada: `node with-api.mjs <repo> <porta pg> <base> <porta api> <pasta>
  node closing-security.mjs http://127.0.0.1:<porta api> <contentor> <base> <repo>`.
- Chrome: **só** [`browser-offline.mjs`](evidence/coord/harness/browser-offline.mjs);
  o controlador do repositório não desativa a rede de fundo (I-22).
- Compose de testes: **indicar sempre `-p`**; o projeto por omissão de
  `deploy/compose.prod.yaml` é `home-erp`.
- Contenção da SEC-001: só o documento 24 das branches de correção
  ([aviso](P0-SEC-001.md)).
- Os guiões em `evidence/` podem ter `<repo>`, `<home>` ou `$SP` no lugar de
  caminhos; `$SP` é uma pasta temporária à escolha.
- Localmente há Node 24; o CI usa Node 22. A ligação SSH ao GitHub (porta 22)
  falha por vezes; `gh api`, por HTTPS, serve para confirmar referências.

## Evidências: onde estão

| O quê | Onde | Cópia fora do Mac |
| --- | --- | --- |
| Relatórios, achados, catálogo, matriz, instrumentos limpos e saídas selecionadas | `docs/reports/qa/` | **Sim** (`origin`) |
| Arquivo bruto: relatórios e registos dos auditores, incluindo os do fecho, linha de base, *builds* e TST-001 | `data/qa-001-raw/` (ignorado pelo git, ~280 MB) | **Não** |
| Guiões excluídos pelo secret scan; parte das reproduções depende deles | arquivo bruto; [lista](evidence/README.md#ficheiros-deliberadamente-não-versionados) | **Não** |
| Imagens Docker `home-erp-local-qa*` | Docker local | **Não** (reconstruíveis) |
| Capturas e outros ficheiros não versionados | arquivo bruto | **Não** |

[`raw-manifest-latest-sha256.txt`](evidence/raw-manifest-latest-sha256.txt) fixa o
conteúdo do arquivo no encerramento, **exceto os ficheiros `.log`**.
[`raw-manifest-sha256.txt`](evidence/raw-manifest-sha256.txt) fixa o que existia
antes de qualquer alteração de código. Nem tudo o que os auditores viram ficou
guardado ([limitações](limitacoes.md)). As cópias das transcrições das sessões não
fazem parte do repositório e **não são necessárias** para continuar.

## Testes já feitos

Não repetir sem razão registada: ver o [registo](02-registo-de-execucoes.md) e o
[catálogo de cenários](catalogo-de-cenarios.md). **Por fazer:** o que está nas
[limitações](limitacoes.md), com destaque para hardware amd64 real, extratos
reais, todas as fases da recuperação, leitor de ecrã e outros browsers.

## Como começar uma sessão nova

> Lê o AGENTS.md e, depois de `git fetch origin`,
> `docs/reports/qa/CONTINUACAO.md` na branch `origin/docs/qa-001-deep-audit`.
> Não alteres nada antes de me dizeres o que entendeste estar autorizado.
