# REM-004 — Sprint de importações (29/11/2026)

> **Atualização de 29/11, depois da sprint.** O texto abaixo é o registo do fecho da
> sprint. As importações **continuam por integrar**: #70, #71, #72, #79, #80, #81, #85
> e #88. O #85 contém o trabalho dos #70, #71, #72, #79 e #80, que não se integram em
> separado. Entretanto foram integrados PRs da outra sprint, incluindo o #69
> (DOM-012) e alterações a `transactions.service.ts`.
>
> **O #85 está bloqueado pelo TRC-013.** Numa árvore local que combinava as duas
> sprints (`c73ec76`, sem push; CI do GitHub não corrida nela), reproduziu-se na API:
> depois de um movimento manual, voltar a carregar o ficheiro importa a linha sem
> declaração e sem auditoria de duplicado. Com um pagamento de fatura manual anterior
> a recusa manteve-se. Nessa árvore passaram a integração (534/534) e os cenários de
> concorrência testados, incluindo o carregamento de benefícios com o #69. Isso não
> substitui a CI e a QA no SHA a integrar. Falta a decisão do proprietário sobre a
> correção; uma leitura de código sugere que é possível sem migration (não testado).

**Estado:** trabalho em PR, **nada integrado**, sem release nem deployment. Nenhum
defeito está «concluído» (Standard, secção 10, ponto 10). O ponto de retoma está
em [CONTINUACAO.md](CONTINUACAO.md) e as decisões em [decisoes.md](decisoes.md).

## Pull requests e ordem de integração

| Ordem | PR | Conteúdo | Branch |
| --- | --- | --- | --- |
| 1 | #70 | R2.1, parte de importações (M21, M24) | `test/rem-004-import-safety-net` |
| 2 | #71 | XIMP-001, TRC-022 | `fix/rem-004-web-mapping` |
| 3 | #72 | IMP-021 (sobre o #71; o CI não corre com esta base; o conteúdo está no #85) | `fix/rem-004-web-encoding` |
| 4 | #79 | R2.6, leitor estrito | `fix/rem-004-reader` |
| 5 e 6 | #80 e #85 | R2.7 e depois R2.8 com as correções da revisão. **Não integrar o #80 sem o #85** | `fix/rem-004-dedup`, `fix/rem-004-outcomes` |
| à parte | #81 | IMP-020, API | `fix/rem-004-pairing-limit` |
| depois do #86 | #88 | IMP-020, ecrã (assente numa branch de outra sessão) | `fix/rem-004-pairing-warning` |

Os PRs #79 a #85 estão empilhados. Com *squash merge*, depois de cada integração é
preciso juntar a `main` à branch seguinte e voltar a correr o CI.

## Estado dos 36 defeitos

Legenda: **I** implementado com teste; **R** revisão favorável sobre o código
final (com ou sem notas); **Q** QA favorável. «leitura» = revisão sem execução.
Nenhuma coluna significa integrado.

| ID | PR | I | R | Q | Estado e pendente |
| --- | --- | --- | --- | --- | --- |
| **R2.6** | | | | | |
| IMP-003 | #79 | sim | sim¹ | sim² | Corrigido em PR; risco de atualização 1 |
| IMP-005 | #79 | sim | sim¹ | sim | Em PR; `1,234` continua a seguir o separador declarado |
| TRC-003 | #79 | sim | sim¹ | sim | Em PR |
| IMP-004 | #79 | sim | sim¹ | sim | Em PR; formatos reais não validados (D14) |
| IMP-006 | #79 | sim | sim¹ | sim | Em PR |
| IMP-007 | #79 | sim | sim¹ | sim | Em PR; D14 |
| IMP-015 | #79 | sim | sim¹ | sim | Em PR |
| IMP-021 | #72 | sim | sim | com notas | Em PR; bytes originais não preservados |
| TRC-010 | #79 | sim | sim¹ | sim | Em PR |
| TRC-018 | #79 | sim | sim¹ | sim | Em PR |
| IMP-016 | #79 (web no #72) | sim | sim¹ | sim | Em PR |
| IMP-017 | #79 | sim | sim¹ | sim | Em PR; lotes antigos não mudam |
| IMP-019 | #79 | sim | sim¹ | sim | Em PR |
| TRC-020 | #79 e #80 | sim | sim¹ | em parte | Colunas: QA feita. Contador corrigido no #80, sem verificação dedicada da QA |
| XIMP-003 | #79 | sim | sim¹ | sim | Em PR |
| **R2.7** (correções finais no #85) | | | | | |
| IMP-001 | #80, #85 | sim | com notas | com notas | Em PR; limites 2 a 4 |
| IMP-002 | #80 | sim | sim | sim | Em PR; regra nova do identificador |
| IMP-008 | #80 | sim | sim | sim | Em PR |
| TRC-004 | #80 | sim | sim | sim | Em PR |
| IMP-009 | #80 | sim | sim | sim | Em PR |
| IMP-011 | #80, #85 | sim | com notas | com notas | Em PR |
| IMP-012 | #80 | sim | sim | com notas | Em PR; `й`/`и` e `A+`/`A-` contam como iguais (já na base) |
| IMP-014 | #80 | sim | sim | sim | Em PR |
| TRC-013 | #85 | sim | com notas | com notas | Em PR (D9). **Só protege enquanto o ecrã se lembra da recusa**; limites 2 e 3 |
| TRC-014 | #80 | sim | sim | sim | Em PR |
| TRC-019 | #80, #85 | sim | sim | sim | Em PR |
| TRC-021 | #85 | sim | sim (leitura) | sim | Em PR |
| **R2.8** | | | | | |
| XIMP-001 | #71, #85 | sim | com notas | sim | Em PR; o `a1b9c32` (só no #85) não tem teste próprio determinístico |
| IMP-010 | #85 | **parcial** | com notas | sim | Só aviso; a web não liga a um movimento manual |
| IMP-018 | #85 | sim | com notas | com notas | Em PR; após recarregar, alguns motivos ficam genéricos |
| IMP-022 | #85 | sim | com notas | sim | Em PR |
| TRC-008 | #85 | **parcial** | com notas | sim (parcial) | **Aberto:** motivos não guardados nem descarga (DE-10) |
| XIMP-002 | #85 | sim | com notas | com notas | Em PR |
| IMP-020 | #81, #88 | sim | com notas / ver nota | com notas | Em PR; a última correção do ecrã (`a7cc305`) teve QA mas não nova revisão; depende do #86 |
| TRC-022 | #71 | sim | com notas | sim | Em PR |
| UI-025 | #85 | sim | com notas | sim | Em PR; foco do ecrã de benefícios não mudou |

¹ Houve dois «REQUEST CHANGES»; o último commit (`0a0fb57`) foi aprovado só por
leitura. ² A QA passou o defeito e **falhou o caso de atualização** (risco 1).

**Contagem:** 36 com código em PR; 34 sem parte funcional em falta, com os limites
da tabela; 2 parciais (IMP-010, TRC-008). **0 integrados, 0 concluídos.**

## Evidências

- **Topo final `1d7ad5b`:** CI verde. Depois da correção: web 224/224,
  `src/imports` 179/179, integração dirigida de importação, benefícios e faturas
  verde; typecheck e lint limpos. Revisão de confirmação: sem bloqueadores. QA de
  confirmação (Chrome real): PASS WITH NOTES.
- **Local, `79a01ee` (topo da pilha antes das duas últimas rondas):** unitários da
  API 658/658; web 219/219; lint, typecheck, build, `release:check`,
  `test:release` 88/88 e secret scan limpos. Integração 459/461 com
  `connection_limit=3`, em 1047 s e com a máquina carregada: falharam
  `charge-settlement` (CON-015) e `maintenance-reconnect`, fora das importações.
  **Não foram comparadas com a base.** O CI do `a1b9c32` passou a suite completa.
- **CI:** os veredictos e os resultados por commit estão nos comentários dos PRs.
- **Desempenho (execuções únicas, ficheiro sintético):** confirmar 1500 linhas
  35,4 s antes do F4 e 16,0 s no fim; a revisão tinha medido 43,2 s na versão do
  R2.7 e 20,8 s na base, noutra execução. Os números não são comparáveis entre si
  com rigor.
- Instrumentos de revisão e QA ficaram só na pasta temporária da sessão: **não
  estão versionados.**

## O que as validações apanharam

| Quem | Achado | Correção |
| --- | --- | --- |
| QA R2.6 | Reimportar após atualizar duplicava linhas com aspas | `ee73d82` |
| Revisão R2.6 | Movimentos ainda engolidos; custo quadrático | `62d6e26` |
| Confirmação R2.6 | Cabeçalho brasileiro largo bloqueava a API | `0a0fb57` |
| CI | O teste do M24 esgotava o pool de três ligações | `948e0e3` |
| Revisão R2.7 | Uma declaração desligava todas as verificações; ecrã sem saída; desempenho | `2d901b6`, `0c7cdc5`, `ea3f9de`, `4cbf295` |
| CI | Falha intermitente no teste do XIMP-001 (causa inferida) | `a1b9c32` |
| Revisão do #88 | O ecrã afirmava não haver nada a emparelhar com a lista cortada | `a7cc305` |
| QA de confirmação | Depois de recarregar, a linha recusada importava sem declaração, e a declaração não era auditada | `920ce90`, `1d7ad5b` |

## Riscos e limites em aberto

1. **Atualização com dados antigos já errados (decisão do proprietário):** linhas
   que a versão anterior fundiu por causa de aspas soltas podem ficar em dobro ao
   reimportar. Um sufixo `D` do Banco do Brasil lido como positivo mantém o
   movimento errado e a reimportação lança o certo ao lado. Pede nota de
   atualização e conferência manual.
2. A D9 não cobre o mesmo dinheiro vindo de outro ficheiro, com outra descrição e
   sem identificador.
3. **A proteção da D9 dura só enquanto o ecrã se lembra da recusa.** Depois de
   sair e voltar, o mesmo ficheiro mostra a linha como «talvez», por marcar; se a
   pessoa a marcar sem declarar, é importada e nada é auditado (QA: 2 movimentos,
   -16,80, no ecrã de benefícios). Fechar isto pede guardar a recusa (migration).
4. A caixa «movimento registado» num pagamento novo cobre três verificações.
5. Os bytes originais do ficheiro não são preservados (a API recebe texto).
   Codificações de um byte que não sejam Windows-1252 são lidas sem aviso.
6. `1,500` e `1.234` continuam a ser lidos segundo o separador declarado.
7. Confirmações grandes podem dar 500 (`P2028`, IMP-013, fora deste pacote); o que
   já foi gravado fica contado e auditado.
8. Falhas de rede na confirmação não mostram mensagem (R2.4).
9. Nenhum extrato real foi usado nem testado (D14).

## Processo

- **Dependências:** o R2.7 começou empilhado sobre o R2.6 antes de este estar
  validado. Do R2.2 aplicou-se só «validar e escrever na mesma transação», dentro
  de `imports/`. Os bloqueios novos pedem um aditamento ao ADR-0027, **por
  escrever**. As importações bloqueiam a linha de uma conta (tabela de outro
  módulo) por SQL.
- **Push:** o SSH para o GitHub falhou por tempo esgotado, de forma intermitente e
  depois contínua. A partir das 16h38 (aproximadamente) vários pushes foram por HTTPS com a sessão do
  `gh`, pontualmente, sem alterar o remoto nem a configuração.
- **Coordenação:** reservas confirmadas por mensagem com a outra sessão
  (`imports/**`, os dois ecrãs de importação, `payCardStatementInTx`,
  `transfers/**`; o ecrã de emparelhamento sobre a branch dela).
- O coordenador fez ele próprio correções pequenas (`948e0e3`, `0a0fb57`,
  TRC-021, o pedido de análise e o IMP-020 web).
- **Não feito:** atualização do catálogo pelo gerador, do `01-current-state.md`
  (a «confirmação atómica» já não é verdade com o #80) e do `CHANGELOG.md`
  (ficam para o PR de fecho da onda); reauditoria; auditoria incremental da onda.

## Eficiência

Valores devolvidos pela ferramenta por agente (`subagent_tokens`); a definição
exata (acumulado ou contexto final) não é conhecida. Todos em Sonnet, esforço
médio. **O consumo do coordenador não está disponível.**

| Etapa | Agente | Tokens |
| --- | --- | --- |
| R2.6 | implementação | 227 792 |
| R2.6 | correção dos bloqueadores | 87 756 |
| R2.6 | revisão / confirmação / QA | 150 550 / 108 535 / 147 826 |
| R2.1 e desenho do R2.7 | Backend Senior | 185 762 |
| R2.1 | revisão | 75 181 |
| R2.7 | implementação | 218 946 |
| R2.7 | revisão / QA | 135 125 / 195 020 |
| R2.7 | F1, F4 e decisões | 164 637 |
| Web (XIMP-001, IMP-021) | implementação / revisão / QA | 127 338 / 101 437 / 151 687 |
| R2.8 | implementação | 182 065 |
| IMP-020 | API / revisão do ecrã / QA | 67 905 / 55 712 / 95 574 |
| Final | revisão / QA | 144 229 / 170 182 |
| Últimas rondas | três notas / revisão / QA | 100 269 / 82 904 / 163 945 |
| Últimas rondas | declaração / revisão / QA | 102 736 / 82 295 / 97 789 |

**Total dos 26 agentes: 3 423 197.**

**Comparação com a REM-003:** não é possível comparar números. O relatório de
eficiência dessa ronda não está no repositório nem na pasta temporária dessa
sessão. Foram aplicadas as conclusões listadas no pedido:

- Agentes novos para cada confirmação; as de revisão ficaram em 75 a 108 mil
  tokens. As de QA continuaram caras (98 a 195 mil).
- Dois agentes receberam mensagens a meio (o do R2.7 e o das correções); nenhum
  foi retomado depois de terminar.
- Testes dirigidos durante a implementação; **uma** suite completa local (17 min,
  com a máquina partilhada).
- O desperdício evitável: a QA e a revisão do R2.7 correram antes das correções
  que a revisão pediu, e o topo da pilha precisou de mais três rondas de
  confirmação.

## Recursos

Os agentes de revisão e QA registaram a remoção das suas bases, servidores,
browsers e worktrees. No fecho, o coordenador remove o contentor `rem004-pg` e os
worktrees `rem004-*`, e verifica; o resultado fica no comentário do PR deste
relatório. `home-erp-postgres` e os recursos da outra sessão não foram usados nem
alterados (um pedido HTTP de um agente dela chegou por engano à porta do
`rem004-pg` e foi recusado). Os instrumentos ficam na pasta temporária da sessão.
