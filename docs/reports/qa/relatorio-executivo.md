# QA-001 — Relatório executivo e recomendação

**Commit auditado:** `71db752` (0.4.0 Alpha). **Data:** 26 e 27/11/2026.
**[Mandato](00-mandato.md)** (as referências §N são a ele).
**Produção:** não acedida. **Correções:** a SEC-001 e, depois do relatório, a
TST-001 (só no teste), ambas em branches isoladas, sem merge, release ou
instalação. **O proprietário aceitou o NO-GO e as limitações em 27/11/2026.**
Estado das branches: [publicação](#publicacao).

## Recomendação: **NO-GO**

**A 1.0.0 não deve ser publicada no estado auditado**, e o Home ERP **não deve
ainda ser a única cópia** das finanças da família.

| Razão | Estado |
| --- | --- |
| P0 abertos | **5**, além da SEC-001 (corrigida só em branch) e do P0 de login em produção, anterior a esta auditoria |
| P1 abertos | **22** (entre 17 e 27 conforme as divergências de gravidade) |
| Backup e restauro | Um backup declarado com êxito pode não restaurar; a retenção pode apagar todos os restauráveis; há caminhos de restauro que perdem o estado anterior ou deixam uma instância vazia e aberta |
| Importação | **Os quatro critérios obrigatórios não são cumpridos**, também só pelo ecrã |
| Bloqueadores já decididos | CON-001, CON-008, CON-015 |

Em **qualquer** forma de fechar as divergências há P0 e P1 abertos.

**Sobre 31/12/2026:** não tenho base para estimar o esforço de correção, e **não
se deve presumir que cabe** nesse prazo, somando reauditoria e validação em
hardware. O mandato e a tua decisão são claros: a qualidade prevalece.

## Cuidados até haver correção

Os defeitos de backup foram reproduzidos também na 0.3.0 onde se indica; os de
importação e de interface **não foram testados na 0.3.0**: aplica os cuidados por
precaução.

**Acesso e produção**
- Não expor o ERP a redes que não sejam de confiança. A mitigação do login da
  0.3.0 contorna-se (BKP-005).
- Para a SEC-001, usar **só** o documento 24 das branches `fix/sec-001-*`
  (publicadas em 27/11, **sem merge**); ver o [aviso](P0-SEC-001.md).
- Definir sempre `HOME_ERP_VERSION`: sem ela, o Compose assume a 0.2.0 (BKP-014).

**Backups e restauro** (BKP-001, 003, 006 e 010 também na 0.3.0)
- Depois de cada backup importante, usar **«Ensaiar restauro»**; «Verificar» não
  chega.
- **Copiar os backups ensaiados para fora da pasta da retenção.**
- Evitar restauros reais. Se um falhar, **não confiar** em «estado anterior
  reposto», não reiniciar, não repetir o `recover.sh`; cortar o acesso pela rede e
  copiar **todas** as bases primeiro.
- **Se o ERP aparecer vazio, não te registes.**

**Importar**
- Sair do ecrã «Importar» entre ficheiros (XIMP-001).
- Conferir valores e datas na pré-visualização e o **saldo** contra o extrato.
- Linhas iguais: marcar de cima para baixo, sem desmarcar e voltar a marcar.
- Não marcar «Duplicado» sem contar as cópias; **nunca** escolher «Pagamento» numa
  linha de cartão repetida.
- Dividir ficheiros grandes (até 1 000 linhas; medido sem outra carga).

**Registar**
- **Sem separador de milhares** em faturas, recorrências, repartições e
  regularizações: «1.234» fica 1,234.
- Se uma gravação não responder, **confirmar na lista antes de repetir**
  (pesquisar: a lista só mostra 100).
- Não confirmar um par de transferência sem certeza.
- Antes de pausar uma recorrência, correr «Verificar agora».

## Resultado em números

| Conjunto | P0 | P1 | P2 | P3 | Total |
| --- | --- | --- | --- | --- | --- |
| Defeitos de produto confirmados | 6 | 22 | 58 | 40 | 126 |
| dos quais abertos | 5 | 22 | 58 | 40 | 125 |
| Suspeitas por leitura de código | 0 | 0 | 1 | 1 | 2 |
| Verificação e CI (4 deles suspeitas) | 0 | 0 | 9 | 6 | 15 |

Ver o [catálogo único](catalogo-de-defeitos.md), com a prova de cada um, o
intervalo das avaliações e as causas comuns. Cobertura contra o mandato
([matriz](matriz-de-cobertura.md)): 433 linhas — 163 passaram no que foi
executado, 172 falharam, 90 parciais, 7 não testadas, 1 bloqueada. **Não é uma
percentagem de cobertura.**

## Os riscos principais

1. **Recuperação (P0 e P1).** BKP-001/002: uma escrita durante o backup torna-o
   irrecuperável, com «sucesso». BKP-003: um ficheiro danificado leva a retenção a
   apagar os backups bons. BKP-007/010/011: restauro interrompido apaga o estado
   anterior, ou a falha do PostgreSQL leva a uma instância vazia onde um estranho
   se torna administrador.
2. **Autenticação (P0).** SEC-001 e BKP-005. O limite de login da versão
   publicada não protege.
3. **Importação (P1).** Perda silenciosa (identificador repetido, aspas, ordem em
   que se marcam as linhas), duplicação de pagamentos de cartão e valores
   multiplicados por 100.
4. **Dinheiro em concorrência e sem resposta (P1).** Decisões sobre dinheiro
   devolvido sem dinheiro, uma despesa a liquidar duas cobranças, e duplicados
   quando a resposta se perde, muitas vezes **sem qualquer mensagem**.
5. **Ecrãs e relatórios (P1).** «1.234» guardado como 1,234; despesas por pessoa
   negativas com tarifa; histórico de faturas sem as mais recentes; sem *logout*.
6. **A suite verde não protege.** Os 17 smokes (685 verificações) e o e2e (66/66)
   **passam no commit auditado com todos estes defeitos**. Um defeito **plantado
   de propósito** numa cópia, que faz o livro aceitar um desequilíbrio até 0,01,
   não é apanhado por nenhum teste (o código auditado não tem esse defeito). Pela
   leitura dos workflows, a release publica sem correr a integração.

## O que se aguentou, e como se sabe

- **Livro:** nenhum lançamento desequilibrado nos cenários executados; saldos,
  dívidas de cartão e relatórios mensais por moeda iguais a um oráculo próprio em
  55 790 movimentos, **salvo** os defeitos de relatório listados.
- **EUR e BRL** não são somados na API (no ecrã, uma suspeita: FIN-011).
- **Isolamento entre agregados:** sem violação em 155 rotas e 65 relações.
- **No servidor:** sessões, convites (incluindo expirados), o fim das sessões na
  reposição de palavra-passe e a recusa de outras origens passaram nos cenários
  executados, **salvo** duas ligações de recuperação válidas ao mesmo tempo
  (CON-010). A interface não reage a uma sessão revogada (UI-005).
- **Cartões (C2–C11):** passaram, vários com limites ([matriz](matriz-de-cobertura.md)).
- **Restauro normal, sem interrupção:** acessos reconciliados (matriz de 64
  combinações).

Isto **não prova ausência de defeitos**.

## Ordem proposta para a fase de correções

**Não autorizada.** Cada defeito segue o §25: teste que falha, menor correção
segura, áreas relacionadas, documentação, commit; **reauditoria por outro agente**.

| Onda | Conteúdo | Critério de aceitação |
| --- | --- | --- |
| 0 | TST-001 (**feita em branch**, por integrar); decisões de produção | CI verde em qualquer dia do mês, com as mesmas asserções |
| 1 | Cadeia de backup e restauro: BKP-001, 002, 003, 004, 006, 007, 008, 010, 011; BKP-005 e merge da SEC-001 | Todo o backup «com êxito» restaura; interrupção em **qualquer** fase nunca perde o estado anterior nem deixa instância vazia e aberta; reensaio nas duas arquiteturas |
| 2 | Importação: uma só regra de duplicados, leitor estrito, motivo por linha; XIMP-001 | Os quatro critérios, com a reconciliação fechada **pelo produto**, no ecrã |
| 3 | Atomicidade, idempotência e resposta perdida: [bloqueadores](bloqueadores-rc.md), UI-003, CON-018, PRF-004 | Um efeito por pedido, mensagem de resultado incerto; testes «operação contra o que a invalida» |
| 4 | Restantes P1: UI-001, UI-002, UI-019, FIN-002, FIN-004 | Reproduções passam a «ausente» |
| 5 | P2 por [causa comum](catalogo-de-defeitos.md#causas-comuns); P3 aceites ou corrigidos | Cada P2 e P3 fechado ou aceite por escrito |
| Final | Nova avaliação GO/NO-GO sobre a candidata | [Critérios](criterios-1.0.0-proposta.md) aprovados |

## Limites desta auditoria

Os principais: sem hardware amd64; sem extratos reais; recuperação não testada em
todas as fases; sem leitor de ecrã nem outros browsers; funcionamento prolongado
nunca ensaiado; dados de cinco anos nunca abertos no ecrã. **Auditores,
revisores e coordenação são o mesmo modelo de IA**: a independência é de contexto
e instrumentos, não de juízo. Recomenda-se revisão humana dos P0 e P1.
Lista completa e comparação com a auditoria anterior, que várias vezes é
contrariada: [limitações](limitacoes.md).

**Conduta:** houve desvios às regras, de agentes e da coordenação, incluindo uma
escrita de 3,66 GB no disco, uma declaração de limpeza falsa e resultados errados
comunicados e depois corrigidos. Estão todos nos
[incidentes](02-registo-de-execucoes.md#incidentes-e-desvios).

<a id="publicacao"></a>
## Publicação e estado das branches (27/11/2026)

| Branch | Commit publicado | Conteúdo | Merge |
| --- | --- | --- | --- |
| `main` | `334040b` (não alterada nesta ronda) | Código auditado mais a reserva da rotina | — |
| `docs/qa-001-deep-audit` | `fd85212` no 1.º push; a ponta final é o commit que acrescenta esta secção ou um posterior só de documentação | Relatórios, evidências e instrumentos. Face à `main`, **só `docs/`** | Não |
| `fix/sec-001-body-parser` | `70e8d92` | SEC-001: `body-parser` 2.4.0, contenção no nginx, XSEC-007 e XCR-001 | **Não autorizado** |
| `fix/sec-001-throttle-persistence` | `0756596` | As mesmas alterações (não descende dela: as duas últimas são cópias por `cherry-pick`) e os limites no PostgreSQL (ADR-0025, **Proposto**) | **Não autorizado** |
| `fix/tst-001-recurring-day-change` | **não publicado** (`1ba68df`, só no Mac) | TST-001, um ficheiro de teste | Não |

A ponta final confirma-se com `git ls-remote --heads origin`. Um commit não pode
registar o seu próprio identificador.

**Antes do push** ([saídas](evidence/coord/evidence/publication/)):

- secret scan do repositório em **cada um dos 45 commits** por publicar: limpo;
- 827 versões de ficheiros novas, incluindo as intermédias, sem caminhos pessoais,
  nome ou e-mail do proprietário, segredos reais do `.env` (3 valores
  comparados), *cookies* de sessão, *tokens*, *hashes* de palavra-passe, chaves,
  IBAN ou e-mails fora de domínios fictícios;
- sem ficheiros binários; mensagens de commit sem menções com `@`.

Isto procura padrões conhecidos; **não prova** que não exista nenhum segredo.

### Estado do CI

O [CI](../../../.github/workflows/ci.yml) só corre em *pushes* para a `main`, em
PRs para a `main` ou a pedido. **Não correu em nenhuma das três branches** e não
foi aberto PR nem pedida execução (não autorizado; consome minutos). A última
execução vista foi na `main`, `334040b`, com êxito (26/11, 21:03 UTC), só de
documentação; a anterior com código, em `e763db6`, também passou.

Passos do CI **corridos localmente** (Node 24; o CI usa 22):

| Ponta | Resultado |
| --- | --- |
| `70e8d92` | Todos passam: release 19/19, unitários 477 (API), 102 (web) e 91 (agente), integração 325 |
| `0756596` | Todos passam: release 19/19, unitários 488, 102 e 91, integração 329 |
| `1ba68df` | Todos passam: release 15/15, unitários 461, 102 e 91, integração 328 |

As duas branches da SEC-001 **não** têm a correção da TST-001: a integração delas
falha entre os dias 6 e 25 até esta ser integrada.

## O que se pede agora

As [decisões pendentes](decisoes-pendentes.md), a começar por **integrar a TST-001
antes de 6/12/2026**, a proteção da produção e o que a
[rotina diária](decisoes-pendentes.md#d16) pode fazer.

## Entregáveis (§27)

| N.º | Entregável | Onde |
| --- | --- | --- |
| 1 | Plano de auditoria | [README](README.md#método-e-independência): método e blocos. Não houve documento de plano separado, nem matriz de riscos antes da execução |
| 2 | Inventário de funcionalidades | [01-inventario.md](01-inventario.md) |
| 3, 4 | Matriz de cobertura; catálogo de cenários | [matriz](matriz-de-cobertura.md); [cenários](catalogo-de-cenarios.md) |
| 5 | Gerador sintético reproduzível | [`evidence/perf/harness/gen.mjs`](evidence/perf/harness/gen.mjs) e [`evidence/finance/harness/`](evidence/finance/harness/) |
| 6 | Registo das execuções | [registo](02-registo-de-execucoes.md) |
| 7–10 | Finanças, importação, segurança, concorrência | [finanças](achados/financas.md) e [compromissos](achados/dominio.md); [importação](achados/importacao.md) e [rastreabilidade](achados/importacao-rastreabilidade.md); [segurança](achados/seguranca.md); [concorrência](achados/concorrencia.md) |
| 11–14 | Desempenho, acessibilidade, backup, compatibilidade | [desempenho](achados/desempenho.md); [acessibilidade](acessibilidade.md) e [browser](achados/browser.md); [backup](achados/backup.md); [compatibilidade](compatibilidade.md) |
| 15, 16 | Catálogo de defeitos; evidências | [catálogo](catalogo-de-defeitos.md); [`evidence/`](evidence/README.md). Parte das reproduções ficou só no arquivo local |
| 17–20 | Critérios, relatório executivo, GO/NO-GO, limitações | [critérios](criterios-1.0.0-proposta.md); esta página; [limitações](limitacoes.md) |

Falta ainda [testes e CI](achados/testes-ci.md), que o §27 não numera.
