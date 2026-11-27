# QA-001 — Catálogo de cenários

> Redigido por um agente que **não participou** na auditoria, a partir do mandato e dos relatórios originais; a coordenação conferiu contagens e caminhos.

Só cenários executados segundo os relatórios. «OK» vale apenas para o que correu. Os caminhos são relativos a `docs/reports/qa/evidence/`; confirmei com `ls` que os citados existem, sem os executar. Alguns precisam de repor `<repo>` ou `$SP`. As reproduções de `import/`, `domain/`, `xfd/` e `ximport/` dependem de módulos auxiliares não versionados. «—» significa sem semente indicada.

## Linha de base

| Cenário | Resultado | Instrumento | Semente |
| --- | --- | --- | --- |
| Unitários 3×; release; lint; typecheck; build; secret scan | OK | `../02-registo-de-execucoes.md` | — |
| Integração em 3 bases novas e 1 reutilizada; migrations sem desvio | OK, 325/325 | `../02-registo-de-execucoes.md` | — |
| `pnpm audit` produção e completo | 15 e 50 avisos | `../02-registo-de-execucoes.md` | — |
| 17 smokes do repositório em `71db752`, uma base nova cada (coordenação, no fecho) | OK, 685/0 | `coord/evidence/closing/smokes-71db752.txt`; guiões em `scripts/` | — |
| e2e de browser em `71db752`, controlador sem rede (coordenação, no fecho) | OK, 66/66 | `coord/evidence/closing/e2e-71db752.txt` | — |
| Reposição de palavra-passe, convite expirado, outras origens (coordenação, no fecho) | OK, 22/22 | `coord/harness/closing-security.mjs`; `coord/evidence/closing/closing-security.txt` | — |
| XIMP-001 repetido em base nova (coordenação, no fecho) | Presente | `coord/evidence/closing/ximp001.txt` | — |
| Suites de backup e de atualização desde 0.3.0 | OK, 161/161 e 86/86 | relatório do bloco backups; guiões em `scripts/` | — |

## Segurança

| Cenário | Resultado | Instrumento | Semente |
| --- | --- | --- | --- |
| Matriz de 155 rotas por ator e substituição de IDs | Sem violação real | `security/harness/matrix.mjs`; `security/evidence/matrix-summary.json`, `matrix-nested.json` | — |
| Oráculo SQL de pertença | 0 violações | `security/harness/oracle.mjs` | — |
| Sessões expiradas, revogadas, mudança de palavra-passe | OK; reposição sem resultado | `security/harness/session-lifecycle.mjs` | — |
| Convite e reposição em 15 pedidos paralelos | 1 êxito | `security/harness/invite-reset-race.mjs` | — |
| CSRF, SQL, atribuição em massa, valores exóticos, NUL | SEC-002 | `security/evidence/csrf-headers-injection.txt`; `security/repro/SEC-002.mjs` | — |
| Limite de login via nginx e outros pontos com palavra-passe | OK sem reinício | `security/evidence/rate-limit-adversarial.txt` (guião só local); `security/harness/rate-limit-other-endpoints.mjs` | — |
| `proxy-addr` com a configuração real | Não alcançável | `security/harness/proxy-addr-check.mjs` | 20261126 |
| Queda por corpo comprimido e reposição do limite | SEC-001 | `SEC-001/repro.mjs`, `SEC-001/chain-limiter-reset.mjs` | — |
| Correção: variantes deterministas e aleatórias | OK, 0 mortes em 2647 | `xsec/harness/crash-run.mjs`; `xsec/evidence/crash-fix2-prod.json` | 20261126, 777 |
| Contenção na 0.3.0, rotas no browser | OK, 17/17 | `coord/evidence/xsec007/reval-030.txt`, `reval-030-browser.txt` | — |
| Smokes, suites e atualização na 2.ª branch (não é o commit auditado) | OK | `coord/evidence/sec001-fix2/` | — |
| Regra `Content-Encoding` e atualização do proxy | Regra OK; procedimento falhou (fora da contagem, corrigido em branch) | `xcr/harness/nginx-behaviour.mjs`; `xcr/repro/XCR-001.sh` | — |
| Contorno da mitigação do login 0.3.0 | BKP-005; reprodução às cegas bloqueada | `backup/harness/s9-xff.mjs`; saídas em `backup/evidence/` | — |

## Finanças e testes aleatórios

| Cenário | Resultado | Instrumento | Semente |
| --- | --- | --- | --- |
| Conjunto calculado à mão | OK, 15/15 | `finance/harness/tiny.mjs` | — |
| Cinco anos: 1 205, 8 991, 55 790 movimentos e reconciliação | FIN-001, 002, 003, 005 | `finance/harness/generate.mjs`, `reconcile.mjs` | 7, 20261126 |
| Erros injetados no oráculo | 4/4 detetados | `finance/harness/mutation-check.mjs` | — |
| S1–S8: arquivo, devolução, preços, recorrências, fuso, variação, corridas | OK salvo C8 em S2 | `finance/harness/scenarios.mjs` | — |
| Política cambial; entradas-limite | Câmbio OK; FIN-006 a 009 | `finance/harness/scenarios-fx.mjs`, `edge.mjs` | — |
| 18 sequências aleatórias, três falhas conhecidas silenciadas | OK | `finance/harness/fuzz.mjs` | 1–18 |
| Reduções a 1 operação | FIN-002, FIN-001, FIN-006 | `finance/evidence/fuzz-shrink-known.json`, `fuzz-shrink-strict.json` | 7, 14, 32 |
| Revisão cruzada de finanças e compromissos | Nenhuma refutada | `xfd/repro/` | — |

## Cartões, benefícios, contratos, recorrências e tempo

| Cenário | Resultado | Instrumento | Semente |
| --- | --- | --- | --- |
| Ciclos e parcelas | OK; DOM-011 | `domain/harness/01-card-cycles.mjs` | — |
| Formatos de data | FIN-006 | `domain/harness/02-date-inputs.mjs` | — |
| Pagamentos, crédito, devoluções | OK | `domain/harness/03-card-payments.mjs` | — |
| C2–C11 | OK com limites | `domain/harness/04-transfers-c-decisions.mjs`, `14-c7-c9-extra.mjs` | — |
| 6×110 operações em cartões e permutações | Valores OK; DOM-014 | `domain/harness/05-card-random.mjs` | 1101–6606; 77–79 |
| Cartões alimentação | DOM-012, DOM-013 | `domain/harness/06-meal-cards.mjs` | — |
| Contratos, preços, faturas | OK salvo comparação | `domain/harness/07-contracts-bills.mjs` | — |
| Recorrências longas, edição, pausa, descarte | DOM-001 a 005 | `domain/harness/08-recurrence-long.mjs`, `09-recurrence-commitments.mjs` | — |
| Variação de faturas | FIN-004, DOM-007, DOM-008 | `domain/harness/10-utility-variance.mjs` | 9091 |
| Lisboa e São Paulo, 10 instantes, 2 fusos de servidor | OK | `domain/harness/11-time-localisation.mjs`, `fake-clock.cjs` | — |
| Estado de fatura; alerta de cobrança em falta | DOM-014; tolerância OK | `domain/harness/12-statement-status.mjs` | — |
| Browser: preço retroativo, descarte, 390 px | OK; DOM-015 | `domain/harness/13-browser.mjs` | — |

## Importação

| Cenário | Resultado | Instrumento | Semente |
| --- | --- | --- | --- |
| A: mês diário (API, e réplica das escolhas web) | API OK; réplica falha | `import/harness/scenarioA.mjs`; `import/evidence/scenarioA-summary-20261126.txt`, `scenarioA-extra-seeds.txt` | 20261126, 4242, 99 |
| B e D: repetição, paralelo, sobreposição | IMP-001, IMP-008 | `import/harness/scenarioB.mjs`; `import/evidence/scenarioB-D.txt` | 777 |
| C e E: iguais e alterações do banco | IMP-001, 002, 012 | `import/harness/scenarioCE.mjs` | — |
| F: ficheiros problemáticos e limites | IMP-003 a 007, 016, 019 | `import/harness/scenarioF.mjs` | — |
| G e H: manuais, falhas, conciliação | IMP-010, 011, 014 | `import/harness/scenarioGH.mjs` | — |
| Linha de cartão e banco, ordens e corridas | IMP-008, IMP-009 | `import/harness/scenarioCard.mjs` | — |
| Isolamento na importação | OK nos casos testados | `import/harness/scenarioIso.mjs` | — |
| Dois membros, duas sessões, 6 households, reinício | OK | `ximport/harness/s101.mjs`, `s102.mjs`, `s014.mjs` | — |
| Mapeamento herdado no ecrã | XIMP-001 | `ximport/repro/XIMP-001.mjs` | — |
| Rastreabilidade: linhas físicas e reconciliação aleatória | TRC-004, TRC-010 | `imptrace/harness/s1-lines.mjs`, `s4-random.mjs` | 20261126, 424242 |
| Ordem, ligação, reinício; `SIGKILL` | IMP-014; retoma sem duplicar | `imptrace/harness/s5-order-link-restart.mjs`, `s11-sigkill.sh` | — |
| Importação no ecrã | Critérios C1–C4 não cumpridos | `imptrace/harness/s9-web.mjs` | — |
| Reproduções TRC | 22/22 | guiões só no arquivo local; saídas em `imptrace/evidence/` | — |
| Revisão cruzada T1–T7 | Nenhuma refutada | `xci/repro/` | — |

## Concorrência e resiliência

| Cenário | Resultado | Instrumento | Semente |
| --- | --- | --- | --- |
| Duplo envio nas rotas de criação | CON-008 | `concurrency/harness/dblclick.mjs` | — |
| 47 corridas | CON-001 a 015 conforme o par | `concurrency/harness/races.mjs` | 20261126 |
| Autenticação e revogação em corrida | OK; CON-010 | `concurrency/harness/auth-races.mjs` | 777001 |
| Recorrências em 2 processos | CON-003, CON-009 | `concurrency/harness/recurring2.mjs` | — |
| `kill -9` por operação | Importação parcial; resto como no relatório | `concurrency/harness/kill9.mjs` | 424242 |
| Falhas da base, base cheia, armazenamento | Sem parciais; CON-016 | `concurrency/harness/dbfail.mjs`, `dbfull.mjs`, `storagefail.mjs` | 99001 |
| Pedidos abortados; reinício de API e nginx | CON-008; sem corrupção observada | `concurrency/harness/abort.mjs`, `webrestart.mjs` | — |
| Carga até 20 em paralelo | Sem 5xx | `concurrency/harness/load.mjs` | 5150 |
| Resposta perdida e 504 no browser | CON-008, CON-018 | `concurrency/harness/ui-lost-response.mjs` | — |
| Repetição pela coordenação (CON-001, 008, 015, 018) | Confirmados | `coord/evidence/verify-con/` | — |

## Backup, restauro, versões

| Cenário | Resultado | Instrumento | Semente |
| --- | --- | --- | --- |
| Escrita e importação durante o backup | BKP-001, BKP-002 | `backup/harness/s1-write-during-backup.mjs`; `xbackup/repro/` (o guião original da importação isolada só no arquivo local) | 20261126, 77 |
| Retenção: original danificado, datas futuras, cópia única | BKP-003, BKP-006 | `backup/harness/s4-retention-keeps-only-bad.mjs`, `s15-retention-future.mjs` | — |
| Horas perdidas, agendamento, DST | BKP-004; DST OK | `backup/harness/s5-missed-schedule.mjs`, `s17-schedule-concurrency.mjs`, `s13-dst.mjs` | — |
| D12 (64 combinações) e administrador | Matriz OK; BKP-009 | `backup/harness/s6-d12-matrix.mjs`, `s7-admin-edges.mjs` | — |
| Interrupções por fase e queda do PostgreSQL | BKP-007, 010, 011 | `backup/harness/s8-interrupt.mjs`, `s18-pg-dies-during-swap.mjs` | — |
| Escritas durante o restauro; rotas em manutenção | BKP-008; rotas OK | `backup/harness/s11-writes-during-restore.mjs` | — |
| Oráculo de dados; corrupção e armazenamento | OK com as limitações declaradas | `backup/harness/s12-data-oracle.mjs`, `s14-corruption-storage.mjs` | — |
| Versões e rollback 0.3.0 | BKP-012 | `backup/harness/s10-versions.mjs` | — |
| Suite de backup em amd64 emulado | OK 161/161 | `backup/harness/amd64-suite.sh` | — |
| Rollback falso, coordenação | BKP-010 nas duas versões | `coord/harness/verify-bkp/coord-bkp010-rollback.mjs`; `coord/evidence/verify-bkp/` | — |
| Guarda de versão | BKP-017 | `coord/harness/versions/matrix.mjs`, `e2e.mjs`; `xcr/repro/XCR-002.mjs` | — |

## Browser, UX, acessibilidade

| Cenário | Resultado | Instrumento | Semente |
| --- | --- | --- | --- |
| 28 reproduções em base vazia | UI-001 a UI-028; UI-026 com respostas simuladas | `browser/repro/` | 20261126 |
| Inventário, controlos, autenticação | Faltas declaradas | `browser/evidence/inventory.json`, `controls.json`, `auth.json` | 20261126 |
| 69 falhas de envio; duplo envio; matriz decimal | UI-002, UI-003 | `browser/evidence/submit-failures.jsonl`, `submit-double.json`, `money-matrix.json` | — |
| Lentidão, indisponibilidade, só leitura, emparelhamento | UI-004, 009, 019, 021 | `browser/evidence/slow-empty.json`, `unavailable-500.json`, `readonly.json`, `s23-pairing.json` | — |
| Larguras, diálogos, zoom, teclado, contraste | UI-010 a 013, 016, 024 | `browser/evidence/light-320-390-430.json`, `light-768-1024-1440-1920.json`, `dialogs.json`, `spacing-zoom.json`, `keyboard-prod.json`, `a11y-auto-light.json`, `a11y-auto-dark.json` | — |
| Exportação, formatos, importação, backup simulado | UI-020, 025, 026 | `browser/evidence/exports.json`, `locale.json`, `import-ux.json`, `backup-ui-mocked.json` | — |
| Revisão cruzada U1–U9 | Nenhuma refutada | `xui/repro/` | — |

## Desempenho, testes e CI

| Cenário | Resultado | Instrumento | Semente |
| --- | --- | --- | --- |
| Geração e prova do livro, 4 volumes | OK | `perf/harness/gen.mjs` | 20261127 |
| Leituras, escritas, importação | PRF-002, PRF-004 | `perf/harness/bench-reads.mjs`, `bench-writes.mjs`, `bench-import.mjs`; `perf/evidence/table-reads.md` | importação 910000 |
| Expiração de 5 s | PRF-003 | `perf/harness/p2028.mjs` | conforme relatório |
| Leitores, memória, ecrãs, nginx, `EXPLAIN` | PRF-001, 004, 007 | `perf/harness/concurrency.mjs`, `web.mjs`, `nginx-import.mjs`, `explain.mjs` | 5150, 6160 |
| Reproduções PRF | executadas | só no arquivo local | — |
| 48 mutações | 38 apanhadas, 10 sobreviventes (1 não executada) | `tests/harness/mutate.mjs`, `mutations.mjs` | lista fixa |
| Integração 42× e ordem baralhada | 0 intermitentes; TST-007 | `tests/harness/it-repeat.sh`, `shuffle.sh` | 11–55; 101–105 |
| Relógio deslocado | TST-001 | `tests/harness/clock-run.sh`; `coord/evidence/verify-tst/results.txt` | — |
| Relógio deslocado, suite de integração completa, antes e depois da correção | TST-001; em datas futuras, 4 falhas de acesso do próprio método | `tst-001-fix/` | OK nas datas passadas e real (328/328) |
| Secret scan, âmbito do CI, histórico | TST-010, TST-012 | `tests/harness/secret-scan-cases.mjs`, `ci-scope-cases.mjs`; `tests/evidence/gh-runs.json` | — |
