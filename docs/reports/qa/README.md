# QA-001 — Auditoria profunda de qualidade (1.0.0)

**Estado (27/11/2026): Fases 1 e 2 concluídas.** Recomendação:
**[NO-GO](relatorio-executivo.md)**. A cobertura **não é total**
([matriz](matriz-de-cobertura.md), [limitações](limitacoes.md)). As fases 3 a 5
(correções, reauditoria e avaliação da candidata) **não** começaram. As
alterações de código são a exceção SEC-001 e a TST-001 (só no teste), em branches
isoladas, sem merge. **A sessão QA-001 foi encerrada em 27/11/2026**; a
remediação é iniciada à parte. Para começar uma sessão nova:
[CONTINUACAO.md](CONTINUACAO.md).

**Mandato:** proprietário, 26/11/2026. **Commit auditado:** `71db752`
(início do [congelamento](../../plans/14-congelamento-funcional-1.0.0.md); sem
commits posteriores em `origin/main` no arranque). **Branch dos artefactos:**
`docs/qa-001-deep-audit`, publicada em `origin` **sem merge**.

> **P0 ABERTO EM PRODUÇÃO** (0.2.0 e 0.3.0: contorno do limite de login). Esta
> auditoria não acede à produção e não o pode fechar.
>
> **NOVO P0 desta auditoria: [SEC-001](P0-SEC-001.md).** Um pedido sem
> autenticação derruba a API e repõe o limite de login. Reproduzido na 0.3.0
> construída aqui; **a mitigação preparada para a 0.3.0 não protege contra ele.**

## Documentos

| Documento | Conteúdo |
| --- | --- |
| [relatorio-executivo.md](relatorio-executivo.md) | **Começar aqui:** recomendação, cuidados, riscos e plano proposto |
| [00-mandato.md](00-mandato.md) | Mandato original, cópia literal (referências §N) |
| [decisoes-pendentes.md](decisoes-pendentes.md) | Decisões do proprietário, agrupadas |
| [limitacoes.md](limitacoes.md) | O que não foi testado e comparação com a auditoria anterior |
| [matriz-de-cobertura.md](matriz-de-cobertura.md) | Cada exigência do mandato e o seu estado |
| [catalogo-de-cenarios.md](catalogo-de-cenarios.md) | Cenários executados e instrumentos |
| [acessibilidade.md](acessibilidade.md) · [compatibilidade.md](compatibilidade.md) | Relatórios próprios |
| [01-inventario.md](01-inventario.md) | Ecrãs, rotas e fontes de regras |
| [02-registo-de-execucoes.md](02-registo-de-execucoes.md) | O que foi executado, onde e com que resultado |
| [CONTINUACAO.md](CONTINUACAO.md) | **Passagem para uma sessão nova:** estado, regras, rotina diária, instrumentos e evidências |
| [catalogo-de-defeitos.md](catalogo-de-defeitos.md) | **Catálogo único**, sem duplicados, com contagens calculadas  |
| [bloqueadores-rc.md](bloqueadores-rc.md) | Bloqueadores da Release Candidate (rascunho) |
| [criterios-1.0.0-proposta.md](criterios-1.0.0-proposta.md) | Critérios de saída da 1.0.0, **proposta por aprovar** |

## Método e independência

- Auditores independentes (agentes sem o contexto da sessão coordenadora nem uns
  dos outros), instruídos a **não ler** a
  [auditoria anterior](../../operations/23-auditoria-funcional.md).
- Cada um com PostgreSQL descartável e API próprios; escrevem só fora do
  repositório. A coordenação copia para aqui o que for sanitizado e reutilizável.
- Um defeito só é «confirmado» com reprodução autónoma executada.
- Revisão cruzada (segurança, finanças, importação, backups, frontend) por
  verificadores que recebem os passos de reprodução, não a investigação.
- **Limite:** auditores e coordenador são o mesmo modelo de IA. A independência é
  de contexto e de instrumentos, não de modelo; podem partilhar pontos cegos.
  Não substitui uma revisão humana.

## Decisões do proprietário (26/11/2026, 3.ª ronda)

> **Registo histórico** das rondas, tal como foram dadas. As regras em vigor hoje
> estão na [CONTINUACAO.md](CONTINUACAO.md).

1. **XSEC-007:** correção autorizada **dentro da exceção SEC-001**, com teste de
   regressão e documentação, na branch isolada.
2. **BKP-005:** o resultado do reauditor é aceite como **evidência complementar
   de reprodução orientada**, **não** como reprodução independente às cegas. A
   distinção mantém-se explícita; não se repetem nem delegam operações
   bloqueadas.
3. **CON-001, CON-008 e CON-015** são
   [bloqueadores da Release Candidate](bloqueadores-rc.md); a fase de correções
   dará atenção especial a atomicidade, idempotência e recuperação segura quando
   a resposta HTTP se perde.
4. **ADR-0025** continua Proposto.
5. Continuam todas as frentes, sem reduzir a cobertura; poupar recursos do Mac e
   manter um [ponto seguro de continuação](CONTINUACAO.md). Não é preciso
   terminar hoje.
6. **Não autorizados:** outras correções, merges, releases, deployment e acesso à
   produção.

## Blocos (ordem do mandato, §30)

| Bloco | Auditoria | Revisão cruzada |
| --- | --- | --- |
| Preparação e linha de base | Concluído | — |
| Segurança e isolamento | Concluído | **Concluída** (inclui a reauditoria da correção da SEC-001) |
| Integridade financeira e simulação de 5 anos | Concluído | **Concluída** para os 7 principais (nenhum refutado; 2 divergências de gravidade) |
| Importação e conciliação | Concluído | **Concluída** |
| Importação: rastreabilidade linha a linha e pré-visualização vs. confirmação (decisão 4) | **Concluído** (API, base e web). **C1 a C4: não cumpre** | **Concluída** para os 7 principais (nenhum refutado) |
| Backup, restauro e rollback | Concluído | **Concluída para os 10 P0/P1** (BKP-005 bloqueada); P0 repetidos pela coordenação, salvo a BKP-005 |
| Cartões, benefícios, contratos e tempo | Concluído | **Concluída** para DOM-001 a 010 (nenhum refutado) |
| Concorrência e resiliência | **Concluído** (3 P1 repetidos pela coordenação) | **Concluída** para os P2 (nenhum refutado); P3 por rever |
| Browser, UX e acessibilidade | **Concluído** (28 defeitos, todos com reprodução) | **Concluída** para 9 afirmações (nenhuma refutada) |
| Suite de testes e CI | **Concluído** (15 achados; TST-001 com prazo, confirmado) | Só o TST-001 repetido; o resto sem revisão cruzada |
| Desempenho (sem outra carga) | **Concluído** (limites por decidir) | Só a parte de interface (PRF-001 e PRF-004) |
| Consolidação final, critérios e GO/NO-GO | **Concluída (NO-GO)**; critérios por aprovar | Cobertura revista por um agente que não auditou |

Achados consolidados: [segurança](achados/seguranca.md) ·
[backups](achados/backup.md) · [importação](achados/importacao.md) ·
[finanças](achados/financas.md) · [cartões, contratos e tempo](achados/dominio.md) ·
[concorrência](achados/concorrencia.md) ·
[rastreabilidade das importações](achados/importacao-rastreabilidade.md) ·
[browser e acessibilidade](achados/browser.md) ·
[testes e CI](achados/testes-ci.md) ·
[desempenho](achados/desempenho.md).

**SEC-001** (exceção do proprietário de 26/11/2026, só em desenvolvimento): em
`fix/sec-001-body-parser`; a persistência dos limites, proposta no ADR-0025, em
`fix/sec-001-throttle-persistence`. **Sem merge** (não está autorizado).
Publicadas em 27/11 com a XSEC-007 e a XCR-001 (`70e8d92`, `0756596`). Ver o
aviso no [registo do P0](P0-SEC-001.md).

## Decisões do proprietário durante a auditoria (26/11/2026, 2.ª ronda)

> **Registo histórico.** Em particular, o ponto 5 já não descreve o que está em
> vigor: ver a [CONTINUACAO.md](CONTINUACAO.md).

1. **ADR-0025:** favorável à persistência no PostgreSQL, mas fica **Proposto** até
   terminar a revisão cruzada dos backups e se conhecer o impacto da migration e
   do restauro.
2. **Push autorizado:** a reserva da rotina na `main` (commit `334040b`, só o
   registo diário; CI verde; sem código) e as três branches isoladas, depois de
   secret scan em cada commit e revisão do conteúdo. **Merge da correção de
   segurança não autorizado.**
3. **Backups:** os 5 P0 e os 5 P1 têm de ser reproduzidos de forma independente,
   com causa identificada e sem achados duplicados.
4. **Importação, critérios obrigatórios:** rastreabilidade de **cada linha** do
   ficheiro; **nenhuma** perda silenciosa de movimentos legítimos; prevenção de
   duplicações; pré-visualização e confirmação coerentes.
5. **Sem correções adicionais** antes do relatório consolidado, salvo autorização
   expressa para conter um problema crítico.
6. Nenhum agente contorna restrições; um bloqueio documenta-se.
7. **Recursos:** vigiar disco, memória, processos, contentores e volumes;
   confirmar o alvo antes de limpar e verificar que a limpeza aconteceu.
8. Continuam concorrência, browser, acessibilidade, desempenho, testes, CI e as
   revisões cruzadas em falta.
9. A qualidade prevalece sobre a data-alvo; o relatório é completo, seja qual for
   o número de defeitos.

## Como continuar noutra sessão

Começar em [CONTINUACAO.md](CONTINUACAO.md). Os relatórios integrais dos
auditores **não** estão no git: o que importa está consolidado em `achados/`, e as
cópias brutas ficam no arquivo local `data/qa-001-raw/`.
