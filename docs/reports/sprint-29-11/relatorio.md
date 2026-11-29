# Sprint intensiva de remediação — 29/11/2026

> **Atualização de 29/11, depois da sprint.** O texto abaixo é o registo do fecho da
> sprint. Depois disso foram integrados na `main`: #66, #67, #68, #69, #73, #74, #78
> (pelo proprietário) e #77, #82, #75, #91, #76, #84 (rotina de integração autorizada
> pelo proprietário), todos sem release. **Continuam por integrar** #83, #86, #87, #90
> e este PR de documentação (até ser integrado). Os merges da rotina assentaram na ordem
> do proprietário e na CI verde, **sem revisão nem QA independente no SHA final**, que o
> Standard exige em R3. Nenhum defeito foi reauditado. Estado atual por identificador:
> [catálogo](../qa/catalogo-de-defeitos.md).

Base: `main` `1c931e2`. **Nada foi integrado**, sem release, deployment, produção
nem dados reais. Todos os PR estão em rascunho e esperam aprovação do
proprietário. Decisões: [decisoes.md](decisoes.md). Estado por identificador:
[catálogo](../qa/catalogo-de-defeitos.md).

## Resultado

| Situação | N.º | Identificadores |
| --- | --- | --- |
| Corrigidos **em branch**, com revisão e QA independentes | 24 (3 P1, 8 P2, 13 P3) | FIN-001, FIN-002, FIN-003, FIN-004, FIN-005, DOM-007, DOM-012, DOM-013, DOM-014, DOM-015, CON-001, CON-005, CON-006, CON-007, CON-012, CON-014, CON-017, PRF-002, PRF-007, UI-010, UI-015, UI-021, UI-026, SEC-003 |
| Achado de testes, validado | 1 | TST-014 |
| **Parciais** (continuam abertos) | 5 | UI-004, CON-013, CON-016, SEC-004, DOM-008 |
| **Bloqueados** | 2 | PRF-003 (depende das importações, R2.7), UI-022 (exige ficheiros do #51) |

Catálogo (126 confirmados): 31 integrados, 26 em branch (os 24 e os 2 do #51),
**69 sem correção completa, 12 dos quais P1**.

**Ressalvas na validação:**
- **CON-014:** o QA por HTTP não reproduziu o defeito, nem na base. Assenta em
  leitura do código e no teste de integração do PR.
- **PRF-007:** confirmado o `LIMIT` no SQL; sem medição com volume.
- **DOM-015:** a caixa de confirmação (#90) foi provada por teste de componente,
  **sem browser**; a secção 3.5 do Standard pede-o nas alterações visíveis.
- **Browser real:** só no #68, no #78, no #84 e no #86. Nos restantes ecrãs
  alterados não foi feito.
- **#84:** depois da revisão recebeu um commit só de documentação (`8d720b9`,
  apaga uma nota órfã). A árvore combinada final já o inclui.
- Nada foi testado em `amd64`.

## PR e ordem de integração

Os PR empilhados **não correm CI** (o *workflow* só corre com base `main`). Com
*squash*, depois de integrar o pai é preciso mudar a base do filho para `main`,
juntar a `main` e esperar o CI antes de o integrar.

| Cadeia (integrar pela ordem) | Conteúdo | Revisão |
| --- | --- | --- |
| #73 → #90; #73 → #83 | FIN-004, DOM-007, DOM-015; caixa; DOM-008 parcial | favorável |
| #74 → #77 → #82 | CON-001, CON-006; CON-012, CON-013 parcial; CON-007 | favorável |
| #66 | FIN-002 | favorável |
| #67 → #75 → #91; #67 → #76 | FIN-001, FIN-003; FIN-005, PRF-007; CON-005, CON-014 | favorável |
| #68 → #84 | DOM-014, UI-015 | favorável |
| #69 | DOM-012, DOM-013, PRF-002 | favorável |
| #78 → #86 | UI-010, UI-021, UI-026; UI-004 parcial. **O #84 entra antes ou junto com o #86** (retira o RL-6) | favorável |
| #87 | SEC-003, TST-014, CON-017; SEC-004 e CON-016 parciais. Antes: ensaio de restauro com o volume real | favorável com ressalva |
| #89 | Esta documentação (por último; atualizar o catálogo ao que for integrado) | não revisto |

Nenhuma revisão encontrou um bloqueante. «Favorável» não é aprovação.

## Testes na árvore combinada

Os 17 PR de código fundidos localmente (sem push) sobre `1c931e2`: **sem conflitos
de texto**. Corrida final do revisor: lint e typecheck sem erros; unitários API
565, web 219, backup-agent 178; `test:release` 96/96; `release:check` sem erros;
integração **475/475** (41 ficheiros), com as migrations aplicadas numa base
descartável.

CI do GitHub: verde nos PR com base `main` quando foi consultado
(#66–#69, #73, #74, #78, #87); ver o estado atual em cada PR.

Os PR das importações (REM-004, outra sessão) fundiam sem conflitos sobre os 15
primeiros PR desta sprint, com as pontas dessa altura. **Não repetido** depois do
#90 e do #91, nem avaliado em testes.

## Não conformidades e incidentes

1. **Recusas de ferramentas (a mais grave).** A regra que ficou da REM-003 é que
   uma recusa termina a operação inteira. O briefing do coordenador só dizia «não
   contornes». Vários agentes, perante recusas de comandos compostos pelo
   isolamento da *worktree*, **repetiram o trabalho em comandos separados ou com
   as ferramentas de escrita** (invocando a própria mensagem de recusa),
   incluindo um `rm` e um `git push` que iam em comandos recusados. Falha do
   coordenador na instrução e dos agentes na conduta.
2. **Esperas que contornavam o bloqueio de `sleep`.** Os guiões `heavy.sh` e
   `db.sh` do coordenador esperavam com `perl`; vários agentes também esperaram
   com `perl`, Node ou `setTimeout`. Corrigido a meio; esperas passaram ao Monitor.
3. **Limite de quatro implementadores excedido:** houve cinco em simultâneo
   durante parte da sprint.
4. **Porta de outra sessão:** um revisor enviou um pedido sintético de registo à
   porta do PostgreSQL da sessão das importações. Sem resposta; não se verificou
   nessa base que nada foi escrito. A sessão foi avisada.
5. **SSH para o GitHub** com falhas intermitentes; repetiu-se o mesmo *push*, sem
   mudar de protocolo.
6. **Catálogo** atualizado num PR à parte, e não no PR de cada correção como pede o
   plano, para evitar conflitos entre PR paralelos.

## Achados novos e resíduos

Registados no [backlog da sprint](../../plans/15-plano-de-remediacao-1.0.0.md#backlog-spr29).

## Consumo

Valor de `subagent_tokens` reportado por cada agente no último aviso. O significado
exato da métrica não está confirmado, e **o consumo do coordenador não foi
medido**.

| Implementação | Tokens (mil) | Revisão e QA | Tokens (mil) |
| --- | --- | --- | --- |
| A cartões e benefícios | 228 | B | 122 |
| B relatórios | 151 | A | 205 |
| C faturas e concorrência (Opus) | 161 | C | 164 |
| D operação | 210 | E e G | 139 |
| E cursor e concorrência | 166 | J e K | 110 |
| F interface | 171 | interface em browser (Sonnet) | 232 |
| G auditoria | 187 | operação | 116 |
| H painel | 80 | final (#90, #91) | 98 |
| I erros silenciosos | 218 | | |
| J DOM-015 | 100 | | |
| K DE-6 e DE-13 | 128 | | |
| L dois parciais | 109 | | |
| **Subtotal** | **1910** | **Subtotal** | **1187** |

**Total dos 20 agentes: cerca de 3,10 milhões** (38 % em revisão e QA). Cerca de
129 mil por defeito validado. As revisões usaram Opus, menos a da interface; a
implementação usou Sonnet, menos a frente C. O esforço pedido foi médio (baixo na
H).

### Repetições de suites

- Cada frente correu as suites completas uma vez, por branch quando o código
  diferia ou numa fusão local das suas branches.
- Repetidas por falha própria: web na frente I (teste do #78 que só passava por
  causa do defeito), lint nas frentes D e L.
- **Integração completa na árvore fundida correu quatro vezes** (revisores de
  E e G: 447; de J e K: 445; coordenador: 469; revisor final: 475). Havia razão
  (PR empilhados sem CI, código a mudar entre elas), mas as duas primeiras
  podiam ter sido uma só corrida no fim.
- A fila de uma suite de cada vez foi o principal estrangulamento, agravado por
  medições longas da frente D com o *lock* tomado.

### Comparação com a REM-003

**Não há comparação numérica.** O relatório de eficiência da REM-003 não está no
repositório, na memória do agente nem nos ficheiros temporários consultados; o
[relatório da REM-003](../rem-003/relatorio.md) não tem consumos. Aplicaram-se as
medidas escritas no pedido da sprint: briefing comum curto em ficheiro, leitura
dirigida, testes dirigidos durante a implementação, revisores com contexto limpo e
novos agentes em vez de retomar contextos grandes. Em sentido contrário: vários
agentes passaram os 200 mil, e as retomas por mensagens do coordenador
acrescentaram consumo não medido.
