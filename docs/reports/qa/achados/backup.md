# Achados — backup, restauro e rollback (BKP)

Fonte: auditor independente de backups. Consolidado pela coordenação a partir da
resposta final do auditor. **Revisão cruzada concluída para os dez P0/P1**
(tabela abaixo; BKP-005 **bloqueada**). Os blocos de cada achado descrevem o
trabalho do **primeiro** auditor. Campos comuns salvo indicação: commit `71db752`;
Docker local arm64; dados sintéticos; sem semente; reproduções em
[`evidence/backup/repro/`](../evidence/backup/repro/) (recriam e **destroem os
volumes** de um projeto isolado; precisam de imagens locais; BKP-007, 008, 010,
011 e 013 precisam de uma imagem com pausas). Rever os scripts antes de correr.

**Linha de base:** `test-backup-restore.mjs` 161/161 e `test-upgrade.mjs` 86/86
(uma execução cada). Os achados abaixo não são cobertos por essas suites.

**0.3.0 (observação da coordenação, por leitura):** `backup.sh` é igual ao da tag
`v0.3.0` (dump antes das contagens); o agendador e o `rollback()`/limpeza de
`restore-live.sh` têm a mesma estrutura. **Não reproduzido em imagens 0.3.0**
(pedido à revisão cruzada).

A revisão cruzada (abaixo) mostra quais destes se reproduzem na 0.3.0.

## Revisão cruzada (XBKP, 26/11, ~21:50) — veredictos

Revisor independente, com reproduções próprias, em stacks isoladas, com imagens
`0.4.0-alpha.0` e `0.3.0` (scripts conferidos contra `git archive`). Sementes
20261126 (BKP-001) e 77 (BKP-002). A coordenação **repetiu os P0** (secção
seguinte). Instrumentos: [`evidence/xbackup/`](../evidence/xbackup/).

| ID | G | Veredicto | Frequência | Na 0.3.0 | Causa (revisor) |
| --- | --- | --- | --- | --- | --- |
| BKP-001 | P0 | **CONFIRMADO** | 5/5 forçado; 19/20 e 11/20 com atraso aleatório | **Também** | `backup.sh`: dump e contagens em dois momentos. Prova contrafactual: o mesmo snapshot (`pg_export_snapshot`) resolve 3/3 |
| BKP-002 | P1 | **CONFIRMADO** | 5/5 com barreira; **1/20 natural** | **Também** | Mesmo ficheiro e **mesma causa** que a BKP-001 |
| BKP-003 | P0 | **CONFIRMADO** | 3/3 (determinístico) | **Também** | Nada volta a conferir o SHA-256 dos originais; a retenção só olha para a antiguidade |
| BKP-004 | P1 | **CONFIRMADO** | 16/16 horas perdidas; apagou os 14 backups anteriores | **Também** (código idêntico) | `main.ts`: uma hora perdida por ciclo, sem as juntar |
| BKP-005 | P0 | **BLOQUEADO** | — | — | Sem veredicto (I-16) |
| BKP-006 | P1 | **CONFIRMADO** | 2/2 variantes | **Também** | `planRetention` ordena por nome sem validar datas |
| BKP-007 | P0 | **CONFIRMADO na 0.4.0-alpha.0**; **o mecanismo não se reproduz na 0.3.0** | 3/3; na 0.3.0 0/2 (e 1 falha do instrumento) | Diferente: fica **bloqueada em segurança** | `restore-live.sh` ~166–167 e ~196–200: a limpeza só protege a `pre_restore` **desta** execução e apaga com `FORCE` a de uma tentativa anterior |
| BKP-008 | P1 | **CONFIRMADO** | 3/4 ensaios (27 de 448 escritas) | **Não executado**; código idêntico (inferência) | `startRestore`: o bloqueio de escritas entra depois de verificar e ensaiar, com uma janela antes de a API o ver |
| BKP-010 | P0 | **CONFIRMADO nas duas versões** | 1/1 em cada, por disparo direto | **Também** | `api-entrypoint.sh` corre `migrate deploy` sempre: se a base `homeerp` faltar, **é criada vazia, com registo aberto e sem administrador**, com os dados reais intactos noutra base |
| BKP-011 | P1 | **CONFIRMADO na 0.4.0-alpha.0** | 2/3 volta a palavra-passe antiga; 1/3 **nenhuma serve** | Por mecanismo mais amplo: na 0.3.0 **qualquer** restauro repõe a palavra-passe do backup (não há reconciliação) | `reconcile-access.sql`: sem a base atual para ler, não preserva nada |

**Alcance do disparo da BKP-010 no revisor:** provocou diretamente o estado «a
base `homeerp` não existe». A cadeia a partir de uma falha real a meio da troca
está reproduzida pela coordenação (secção anterior).

### Reprodução pela coordenação (27/11, 00:15–00:22)

Stacks próprias (`home-erp-testqaxb5`), uma de cada vez, desmontadas e
verificadas. Para BKP-001, 003, 006 e 007 a coordenação **correu os guiões do
revisor** (lidos antes; fontes conferidas com `git archive`): é uma repetição,
**não** uma terceira implementação independente. Para a BKP-010 usou
**instrumento próprio**.

| ID | 0.3.0 | 0.4.0-alpha.0 | Notas |
| --- | --- | --- | --- |
| BKP-001 | **Presente:** 5/5 forçado; 7/10 aleatório (semente 20261126, base de 100 000 movimentos) | **Presente:** 5/5; 7/10 | Controlo sem escritas: backup, verificação e ensaio passam |
| BKP-003 | **Presente** (original apagado): 0 backups restauráveis dos 3 que ficam | **Presente** | A variante «corrompido» não foi repetida pela coordenação |
| BKP-006 | **Presente** | **Presente** | |
| BKP-007 | **Não ocorre** (0/2): fica bloqueada; a cópia anterior sobrevive | **Presente:** 3/3 | |
| BKP-010, 2.ª metade (base vazia, registo aberto, estranho administrador) | **Presente** | **Presente** | Registo estava **fechado** antes (403); depois: base nova com 0 utilizadores e registo aberto, o estranho regista-se (201) e tem a administração dos backups (200); o dono recebe 401; os dados reais continuam na base renomeada. **Nota:** a stack não tinha backups anteriores, por isso a lista veio vazia: não se verificou aqui que ele **veja** backups existentes |
| BKP-011 | Não ocorre por esta via | **Presente:** 2/3 (no outro, nenhuma das duas palavras-passe serve) | |

| **BKP-010, 1.ª metade (rollback falso)** | **Presente: 2/2** | **Presente: 2/2** | **Instrumento próprio**, com o `restore-live.sh` **da imagem, sem alterações** (só um invólucro do `psql` no `PATH` para pausar entre os dois `RENAME`). Parado o PostgreSQL: sai com **2**, anuncia **«falhou; estado anterior reposto»**, o **bloqueio de escritas desaparece** e **não existe base `homeerp`**. Reiniciada a API: base nova com 0 utilizadores, 0 contas e 0 movimentos; o dono recebe 401. Os dados ficam em `…_pre_restore_…` (fechada) e `…_restore_…` |

Com as duas metades, a **cadeia completa da BKP-010 está reproduzida pela
coordenação nas duas versões**. Alcance: **uma** das quatro fases de troca que o
primeiro auditor diz ter testado (entre os `RENAME`); o script foi chamado
diretamente com `--maintenance`, **não** pelo serviço da interface (o tratamento
do código 2 pelo serviço não foi exercitado aqui). A «base ilegível ou mista» do
relatório original **não** foi reproduzida.

**Causa, lida no código e coerente com o observado:** `db_exists` trata uma
consulta **falhada** como «a base não existe»
([restore-live.sh](../../../../deploy/scripts/restore-live.sh), linha 50); o
`rollback()` salta então todos os passos da base e devolve êxito. A 0.3.0 tem a
mesma função.

Saídas: [`evidence/coord/evidence/verify-bkp/`](../evidence/coord/evidence/verify-bkp/).

### Mapa de duplicados (preliminar, do revisor)

- **BKP-001 e BKP-002: uma só causa** (arquivo, dump e contagens sem
  sincronização). Uma correção fecha as duas; o revisor testou-a numa cópia.
- **BKP-007, BKP-010 e BKP-011: uma cadeia causal**, a partir do mesmo estado («a
  base `homeerp` não existe»). 007: repetir o restauro apaga a última cópia.
  010: reiniciar a API cria uma base vazia e aberta. 011: a repetição não
  preserva a palavra-passe atual. Impedir que o restauro deixe a base ausente
  fecharia 007 e o disparo de 011, **mas não a 010**, que precisa de correção no
  arranque da API e é alcançável por outras causas (por exemplo, `DATABASE_URL`
  a apontar para um PostgreSQL novo).
- **Independentes:** BKP-003, 004, 006 e 008.
- **Contagem:** continuam **10 achados**; em **causas** do revisor são 7 grupos
  com veredicto (001+002, 003, 004, 006, 007+010+011 — com **duas** correções
  necessárias —, 008) mais a 005.
- A **BKP-010** toca no invariante **I13** (migrations por job explícito).
  **Verificado pela coordenação (27/11, por leitura):** a
  [constituição](../../../constitution/03-security-invariants.md) é normativa
  («uma violação é um defeito crítico») e o I13 diz que as migrations correm «por
  job explícito, não por cada réplica da aplicação ao arrancar»;
  [`api-entrypoint.sh`](../../../../deploy/api-entrypoint.sh) corre
  `prisma migrate deploy` em cada arranque, e o doc 06 descreve-o. A pesquisa em
  `docs/decisions/` **não encontrou ADR** que substitua o I13. É uma
  **contradição entre regra e produto**, que se regista sem somar um achado à
  contagem: o dano observável é a BKP-010. **Decisão do proprietário:** cumprir o
  I13 ou substituí-lo por ADR.

Por fazer (opcionais, só depois dos dez): BKP-009, 012, 013 e 015 **não
executadas**. A BKP-017 foi revista (abaixo).

## P0

### BKP-001 — Uma escrita durante o backup torna-o irrecuperável
- **Estado:** confirmado e reproduzido. **Pré-condições:** uma escrita nas 7 tabelas contadas enquanto o backup corre.
- **Passos:** iniciar backup; registar uma despesa; «Verificar»; ensaiar.
- **Esperado:** contagens coerentes com o dump, ou backup falhado.
- **Observado:** `succeeded` e «Verificar» OK; o ensaio falha (`-transactions 11 / +transactions 7`). `db_counts` corre depois de `db_dump`, noutro snapshot.
- **Frequência:** 18/20 com uma escrita (100 001 transações, semente 20261126); 20/20 com escritas a cada 20 ms; 0/8 a cada 300 ms (base mínima).
- **Impacto:** restauro pela interface e `recover.sh` recusam, sem opção de aceitar; a retenção trata o conjunto como bom; afeta também o backup de segurança. O auditor **infere**, sem ter testado, que o dump se recupera à mão.
- **Regra:** doc 09. **Recomendação:** contar no mesmo snapshot (`pg_export_snapshot`) ou a partir do dump restaurado; só declarar sucesso após ensaio. **Regressão:** backups sob escrita contínua, cada um com ensaio.

### BKP-003 — Um original danificado leva a retenção a apagar todos os backups restauráveis
- **Estado:** confirmado e reproduzido (apagado 1/1, corrompido 1/1, repro 1/1). **Pré-condições:** um ficheiro importado apagado ou alterado no volume.
- **Passos:** retenção 2; 2 backups bons; danificar o original; 2 backups.
- **Esperado:** o backup falha; o último bom nunca é apagado.
- **Observado:** os novos dizem `succeeded` e passam «Verificar»; os bons são apagados; **0 restauráveis**.
- **Impacto:** perda de todos os pontos de regresso sem alerta (com retenção diária de 14, em 14 dias, por extrapolação).
- **Recomendação:** conferir SHA-256 no backup; nunca apagar o último comprovadamente restaurável; permitir restaurar a base com aceitação explícita de ficheiros em falta. **Regressão:** backup `failed` e bons intactos.

### BKP-005 — A mitigação do login da 0.3.0 contorna-se
- **Estado:** confirmado e reproduzido por **duas execuções** (auditor; coordenação 3/3 com contentores próprios; controlo no caminho normal 1/40). **Decisão do proprietário (26/11):** a execução seguinte conta como **evidência complementar de reprodução orientada**, não como reprodução independente às cegas. Há ainda uma **terceira**, do reauditor de segurança, com outra escrita do caminho e **com o mecanismo indicado pela coordenação** ([XSEC-002](seguranca.md), I-19). **A segunda não é uma descoberta independente:** a coordenação repetiu a variante comunicada pelo auditor. A **reprodução independente está BLOQUEADA** (I-16): um classificador de segurança interrompeu o revisor quando este ia construir a procura de variantes. Não se repetiu, reformulou nem entregou a outro agente. Para a fechar é preciso uma revisão humana com os passos abaixo.
- **Passos:** mitigação aplicada como no doc 20; 40 `POST /api/v1/auth\login#a` em simultâneo.
- **Esperado:** 1 tentativa avaliada. **Observado:** 36–40 de 40 avaliadas; a palavra-passe certa na posição 31 deu **200 e sessão**; `verify.sh` diz `PROTEGIDO`. A linha da contenção da SEC-001 não muda o resultado.
- **Causa:** o nginx não faz corresponder `\` ao `location` com `limit_conn` e reencaminha o URI original; o `parseurl` converte `\` em `/` quando há `#`.
- **Impacto:** o P0 de login em produção **não** fica mitigado. A correção do `X-Forwarded-For` continua eficaz; a `main` avaliou 8 com o mesmo truque.
- **Recomendação (candidata, não aplicada; testada pelo auditor numa cópia):** `if ($request_uri ~ "[#\\\\]") { return 400; }`; não prova que não haja outras variantes. **Regressão:** variantes de caminho contra nginx real, também no `verify.sh`. **Correção não autorizada.**

### BKP-007 — A recuperação de um restauro interrompido apaga o estado anterior
- **Estado:** confirmado e reproduzido (cenário A 2/2; B 1/1). **Pré-condições:** corte entre os dois `ALTER DATABASE … RENAME`.
- **Passos:** (A) `recover.sh --skip-safety-backup`, cortar, repetir até ter êxito. (B) restauro pela interface, reinício da stack, `recover.sh` simples.
- **Esperado:** o estado anterior preservado; o doc 09 diz que repetir converge.
- **Observado:** (A) uma despesa de controlo, presente em `…_pre_restore_…`, deixa de existir em qualquer base ou backup. (B) surge uma `homeerp` vazia; o `recover.sh` termina com 0 **sem avisos**, apaga a `pre_restore` com os dados e guarda a vazia; o estado fica só no `prerestore` da 1.ª execução; volta a palavra-passe antiga.
- **Impacto:** perda irreversível do que não esteja noutro backup.
- **Recomendação:** nunca apagar `pre_restore`/`failed` que a execução não criou; retomar a partir da existente; parar perante base vazia ao lado de `pre_restore`; não migrar com o bloqueio ativo. **Regressão:** cortar e repetir em cada fase.

### BKP-010 — Rollback falso com o PostgreSQL em baixo; instância tomável
- **Estado:** confirmado e reproduzido: 4/4 fases de troca; cadeia completa 2/2. **Pré-condições:** PostgreSQL indisponível durante a troca.
- **Esperado:** saída 3, «Requer atenção», escritas bloqueadas.
- **Observado:** «estado anterior reposto» e **bloqueio retirado**; base fechada, inexistente, ou **estado misto** (base restaurada + ficheiros anteriores; a parte dos ficheiros é inferida). Após reinício, base **vazia** com registo **aberto**: um desconhecido regista-se, é administrador da instância e vê os backups; o verdadeiro recebe 401.
- **Causa:** `db_exists` lê uma consulta falhada como «não existe».
- **Recomendação:** distinguir erro de inexistência; validar base e ficheiros antes de sair 2; não migrar sob bloqueio; recusar «primeiro utilizador» havendo bases `pre_restore`. **Regressão:** matar o PostgreSQL em cada fase.

## P1

- **BKP-002 — Os ficheiros são arquivados antes do dump.** Uma importação entre os dois passos deixa uma linha sem ficheiro: backup `succeeded`, irrecuperável (2/2 com a janela alargada à força; sem forçar, não medida). O doc 09 promete o contrário. *Rec.:* dump antes do arquivo e conferir todos os `file_objects`. *Regressão:* importar entre os passos.
- **BKP-004 — Um backup por cada hora perdida.** Com retenção 4 e 12 horas perdidas (paragem **simulada** no estado do agente): 12 backups em 362 s, 0/4 anteriores sobrevivem. O doc 09 diz «corre uma vez». *Rec.:* consumir todas as vencidas e correr uma. *Regressão:* relógio falso com N vencidas → 1.
- **BKP-006 — Pastas com data futura destroem a retenção**, incluindo o backup acabado de criar (2/2). *Rec.:* só conjuntos completos e verificados; nunca o atual.
- **BKP-008 — Escritas confirmadas (201) ficam fora do backup de segurança e da base restaurada** (4/5 rondas: 72, 61, 12, 8; em 4/5 o `prerestore` fica irrecuperável; cenário dirigido 2/2). O serviço não espera pelo bloqueio nem pelos pedidos em curso. *Rec.:* só iniciar depois de a API confirmar bloqueio sem pedidos em curso.
- **BKP-011 — A recuperação documentada não converge** nas fases com a base fechada ou entre os `RENAME`: só com `--skip-safety-backup --allow-empty-target`, e depois **a palavra-passe atual dá 401 e a antiga 200** (4/4 + repro). Contraria a D12 e «converge sempre». *Rec.:* detetar o caso e reabrir/renomear a base anterior primeiro.

## P2 e P3

- **BKP-012 (P2, limitação conhecida, documentação incompleta)** — O rollback para a 0.3.0 repõe palavra-passe antiga, acesso retirado, registo aberto e **reativa uma sessão terminada**; a 0.3.0 não tem rotas para o desfazer. *Rec.:* passos concretos pós-rollback.
- **BKP-014 (P2)** — Sem `HOME_ERP_VERSION`, o `compose.prod.yaml` resolve para **0.2.0** (2/2, só resolução de configuração). *Rec.:* `${HOME_ERP_VERSION:?}`.
- **BKP-015 (P2, suspeita por revisão de código, não executada)** — `recover.sh` em paralelo com a interface pode retirar o bloqueio do outro.
- **BKP-009 (P3, exige SQL)** — Troca de administrador entre backup e restauro: o atual herda o estado do backup (bloqueado ou sem gerir backups); no caso inverso o antigo volta como `OWNER`. Parte é **decisão de negócio pendente** (recomendação do auditor: designar o administrador no servidor).
- **BKP-013 (P3)** — Bases `homeerp_restore_*` e pastas de preparação órfãs nunca são apagadas (cópias de dados sensíveis).
- **BKP-016 (P3)** — Doc 09 contradiz o comportamento («nunca o contrário», «corre uma vez», «converge sempre», bloqueio quando o rollback falha; fala em 136 verificações, são 161).

### BKP-017 (P2) — O aviso de «backup de versão mais recente» desliga-se em silêncio
- **Estado:** confirmado e reproduzido pela coordenação. **Origem:** investigação da única falha (160/161) da suite de backup na segunda branch da SEC-001. **Revisão independente feita (XCR-002, 27/11).** O código de compatibilidade é o do commit auditado (as branches não o alteram).
- **Regra:** doc 09, «esquema igual, versão da aplicação mais recente que a instalada → exige reconhecimento `newer-version`».
- **Passos:** (isolado) [matriz](../evidence/coord/harness/versions/matrix.mjs) com esquemas iguais; (ponta a ponta) [e2e](../evidence/coord/harness/versions/e2e.mjs): backup, cópia que declara `9.9.9` com somas recalculadas, ensaio e restauro sem reconhecimento. Mesmas imagens em todos os casos; só muda a etiqueta.
- **Observado:** com `0.4.0-alpha.0` instalada, recusado («Nada foi alterado»), 2/2. Com `stable` instalada, ensaio aprovado e **restauro executado** (a conta criada depois do backup desapareceu), 2/2; o backup feito por essa instalação grava `app_version=stable`.
- **Matriz:** sem aviso quando um dos lados é `stable`, `development`, um SHA, `latest`, `v0.3.0`, `fix2-arm64`, vazio, `unknown` ou texto livre. A **pré-release é ignorada**: 0.4.0 numa 0.4.0-alpha.0, 1.0.0 numa 1.0.0-beta.1 e beta.2 numa beta.1 não avisam. `9.9.9lixo` e `1.2.3abc` são aceites como versões.
- **Causa:** `compareVersions` ([compat.ts](../../../../apps/backup-agent/src/compat.ts), linhas 50–66 e 92–97) usa uma expressão sem âncora no fim, ignora a pré-release e devolve `null` quando não reconhece; `null` é tratado como «sem diferença». O serviço de backup lê a versão de `HOME_ERP_VERSION`, que no `compose.prod.yaml` é o **seletor da etiqueta** (omissão `0.2.0`, ver BKP-014); só o `Dockerfile.api` grava a versão real da build na imagem.
- **Alcance:** a release publica `<serviço>-stable`, `-beta`, `-development` e `-<commit>`. O [doc 14](../../../operations/14-contrato-releases.md) diz que a etiqueta de canal é «só informativa; instalar pelo `pinnedReference`», mas nada impede usá-la.
- **Revisão independente (XCR-002):** a guarda falha mesmo quando a versão instalada **ou a do backup** não é comparável, e entre pré-lançamentos. Confirmado com o `backup.sh` e o `restore-full.sh` reais: 4 casos restaurados sem pedir `newer-version`. Refutou em parte o enunciado: um valor que **comece** por `X.Y.Z` (`0.4.0-alpha.0`, `0.3.0abc`) continua a ser comparado. **As proteções por migrations funcionaram** (esquema mais recente, históricos divergentes, esquema antigo, metadados adulterados e migration por concluir: bloqueados mesmo com todos os reconhecimentos). Pela leitura do código, a interface mostra uma nota quando os textos diferem, sem confirmação obrigatória; com textos iguais não mostra nada. Observações não contadas: a comparação de migrations usa só os nomes (um esquema alterado à mão passa) e o `INFO.txt` não está no `SHA256SUMS`.
- **Gravidade:** **P2** (era P3). A coordenação adota a do revisor: um controlo documentado **falha em aberto**.
- **Porque não mais grave:** a compatibilidade do **esquema** continua provada a partir do dump e é obrigatória; o restauro continua a pedir confirmação escrita e palavra-passe. Perde-se só o reconhecimento adicional, e a instalação por `X.Y.Z` (a documentada) avisa, exceto entre pré-releases. Subiria de gravidade se uma versão futura mudar o significado dos dados sem mudar o esquema.
- **Recomendação (não aplicada):** gravar a versão real da build na imagem do serviço de backup e usá-la; comparar pela precedência semver já usada nas releases (`scripts/release/lib.mjs`). **Decisão de negócio pendente:** uma versão não reconhecida deve exigir reconhecimento explícito (recomendado) ou continuar a passar?
- **Regressão:** a matriz acima, mais um restauro de ponta a ponta com uma etiqueta não semver. A suite atual só passa porque quem a corre usa uma versão `X.Y.Z`; não testa versões não reconhecidas.

## Passou (segundo o auditor)

D12 com o administrador inalterado: matriz 8×8 = 64 combinações (nível final = mínimo; palavra-passe atual; sessões, convites e ligações recusados; registo fechado). Comparação independente de 50 tabelas, esquema e SHA-256 dos ficheiros antes e depois de um restauro parado e sem falhas: só diferem `sessions` e `instance_settings`. 12/12 variantes de componente corrompido ou em falta recusadas. Destino só de leitura, ausente, não montado ou cheio: falha segura. 155 rotas bloqueadas em manutenção. Adulteração com somas recalculadas **passa** «Verificar» e ensaio (limitação: não há assinatura).

## Não testado (declarado)

Hardware amd64 real e Debian; atualização em amd64 (backup/restauro em amd64 **emulado**: 161/161); todas as fases de interrupção e a interrupção do próprio rollback; disco cheio fora do destino; interface no browser; 19 de 50 tabelas vazias no oráculo; BKP-015; mitigação com proxy à frente, IPv6, 0.2.0.

## Incidente do auditor

Na primeira tentativa de «destino cheio», o `tmpfs` não teve efeito e um `dd` sem limite escreveu cerca de **3,66 GB no disco do Mac**, dentro da pasta do auditor; terminou o processo e apagou o ficheiro (violação não intencional da regra «sem bombas de disco»).
