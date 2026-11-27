# Achados — suite de testes e CI (TST)

Auditor independente, secções 21 e 22 do mandato (27/11, 00:25–02:00). Commit
`71db752`; **cópia descartável** instalada sem rede; PostgreSQL 17 próprio; Node
24 (o CI usa 22). Instrumentos: [`evidence/tests/`](../evidence/tests/).
Linha de base verde antes e depois (API 461, web 102, agente 91, release 15,
integração 325). **15 achados: 0 P0, 0 P1, 9 P2, 6 P3.** Quase todos são falhas
de **verificação**; nas 8 lacunas com oráculo próprio, o **produto** comporta-se
como deve.

## ⏰ Com prazo: TST-001 (P2)

> **Atualização (27/11/2026):** correção **só no teste**, autorizada e validada:
> commit `1ba68df`, branch `fix/tst-001-recurring-day-change`
> ([evidência](../evidence/tst-001-fix/README.md)). **Sem merge: a `main`
> continua exposta a partir de 06/12/2026.** A suite completa foi depois corrida
> com o relógio deslocado; em datas futuras há 4 falhas de acesso que são **do
> método de deslocamento**, não do produto. O texto seguinte é o registo do
> achado, anterior à correção.

Um teste de integração
([recurring-audit.itest.ts](../../../../apps/api/test/integration/recurring-audit.itest.ts),
«changing the day does not create a second charge…») **falha quando o dia do mês
está entre 6 e 25**. A partir de **6 de dezembro de 2026**, uma execução da
integração no CI fica vermelha nesses dias. Um vermelho permanente esconde
falhas reais.

- **Auditor:** passa a 01/12, 05/12, 26/12, 31/12, 28/02 e 01/01/2028; falha a
  06/12, 15/12, 25/12, 06/01 e 11/01 (dois métodos de relógio).
- **Coordenação, confirmado:** com um deslocamento de relógio próprio, teste sem
  alterações, base nova por data e prova da data vista pelo processo: **passa** a
  27/11, 05/12 e 26/12; **falha** a 06/12, 25/12 e 06/01
  ([saída](../evidence/coord/evidence/verify-tst/results.txt)). Os dias 7 a 24
  não foram todos corridos.
- **Causa:** o defeito parece ser do **teste** (assume qual é a primeira
  cobrança); a regra «um período, uma cobrança» mantém-se.
- **Não desativar:** é o **único** teste que apanha a mutação M41 (segunda
  cobrança num período já pago).
- **À data do achado, a correção não estava autorizada** (fora da exceção
  SEC-001). Recomendação, depois seguida: fixar o «hoje» no teste e localizar a
  cobrança pelo id, mantendo as asserções.

## Mutação (48 defeitos plantados, lista fixada antes de começar)

**38 apanhados · 9 sobreviventes executados · 1 sobrevivente não executado.** Um
dos sobreviventes (M06) é equivalente e não conta. **22 dos 38 só são apanhados
pela integração, que a release não corre.** Repetições das mutações de
concorrência: 25/25; extra X01 3/3.

| Sobreviveu | O que ficou sem proteção |
| --- | --- |
| **M01** | O livro **aceita um desequilíbrio até 0,01**: 461 + 325 verdes, linha executada 1 342 vezes |
| M03 | Arredondamento HALF_EVEN → HALF_UP |
| M07 | `/reports/balances` conta movimentos **cancelados** (património 70 em vez de 100) |
| M08, M09 | Livro **sem filtro de household** em contas e em categorias |
| M13 (**nunca executado**) | O `SessionGuard` de só leitura: nenhum teste o executa |
| M21 | A pré-visualização ignora o identificador bancário |
| M24 | O *claim* do registo deixa de ser atómico |
| M43 | Falta assinalada um dia antes |

Apanhados, por exemplo: locks de cartão, reembolsos e atribuições; idempotência;
sessões e *memberships* revogadas; VIEWER; limite de login; rollback, ensaio e
retenção na **orquestração TypeScript** do agente. **Os scripts shell de backup e
restauro não foram mutados nem executados.**

## Falha intermitente de integração

**Não reproduzida: 0 em 42** (baseline 2, base reutilizada 10, bases novas 10,
pool de 10, 5 e 3 ligações 20). Pico de 17 ligações para um máximo de 100; sem
*deadlocks* nem esperas de lock nos registos analisados. **A causa continua por
estabelecer.** Com a ordem **baralhada** há uma falha determinística por semente
(TST-007; 4 em 5 sementes), que é **outro** problema. Hipóteses não testadas:
duas suites na mesma base (`instance_settings` é uma linha única) e transações
interativas sob carga forte.

## Achados

| ID | G | Estado | Defeito |
| --- | --- | --- | --- |
| TST-001 | P2 | **Confirmado (auditor + coordenação)** | Teste que falha entre os dias 6 e 25 |
| TST-002 | P2 | Confirmado | Nenhum teste falha se o livro aceitar desequilíbrio; **o bloco «partida dobrada» testa uma função definida no próprio teste**; a base não impõe soma zero, apesar de um comentário o dizer |
| TST-003 | P2 | Confirmado | `SessionGuard` nunca executado por testes; só o varrimento manual de isolamento o apanha |
| TST-004 | P2 | Confirmado | Filtro de household no livro sem teste; um teste promete mais do que verifica |
| TST-005 | P2 | Confirmado | `/reports/balances` pode contar cancelados sem alarme |
| TST-009 | P2 | Suspeita por revisão | Na `main`, o CI avalia só o último *push* e cancela o anterior: um *push* só de documentação depois de código por validar fica verde só com o secret scan. **Não ocorreu** no histórico (18 *pushes*) |
| TST-011 | P2 | Suspeita por revisão | **A release publica sem integração, sem verificação de desvio e sem consultar o CI** |
| TST-012 | P2 | Confirmado | O secret scan falha 8 de 8 formas comuns testadas (JSON, `.env` fora da raiz, `github_pat_`, `dckr_pat_`, linha com «sample»…) |
| TST-013 | P2 | Limitação conhecida (em parte) | Restauro, rollback, atualização, imagens, smokes e browser **fora do CI** |
| TST-006 | P3 | Confirmado | Fronteiras sem teste (M03, M21, M24, M43) |
| TST-007 | P3 | Confirmado | `people.itest.ts` depende da ordem |
| TST-008 | P3 | Confirmado | A guarda de diálogos nativos não vê `confirm()` |
| TST-010 | P3 | Confirmado | `ci-scope.sh` **salta tudo** quando o `git diff` falha |
| TST-014 | P3 | Suspeita por revisão | `\|\| true` no `Dockerfile.api` abrange também a build |
| TST-015 | P3 | Suspeita por revisão | A documentação promete verificações de CI que não existem (auditoria de dependências, axe-core, testes negativos por *endpoint*) |

**Ligação a este registo:** a revisão da coordenação da cobertura do teste de
release «the 0.3.0 mitigation lets one login at a time through, whatever the path
spelling» — passa apesar da BKP-005. O nome promete mais do que verifica.

## Matriz de CI (resumo)

| Verificação | PR | *Push* `main` | Release | Nunca no CI |
| --- | --- | --- | --- | --- |
| Secret scan | sempre | sempre | sim | |
| Lint, typecheck, unitários | condicional | condicional | sim | |
| Integração, migrations e desvio | condicional | condicional | **não** | |
| Smokes (incluindo isolamento), e2e | não | não | não | sim |
| Backup, restauro, rollback e atualização em stack | não | não | não | sim |
| Imagens | não | não | só amd64, ao publicar | arm64 |
| Auditoria de dependências; axe-core | não | não | não | sim |

Histórico: 21 execuções do CI, todas com êxito à primeira; em 7 só correu o
secret scan; **não se encontrou** nenhuma alteração de risco saltada até
`334040b`. A matriz completa e a tabela das 48 mutações estão no relatório do
auditor (transcrição) e em `evidence/tests/evidence/`.

## Não testado

Scripts shell de backup/restauro; smokes exceto isolamento; browser e2e; lint,
typecheck, imagens e auditoria de dependências neste bloco; proteção de branch;
asserções, nomes e *mocks* só por amostragem; percentagem de cobertura não
medida.

## Conduta do auditor

Sem recusas. Declarou um `sleep 0` sem efeito num comando de Monitor. Limpeza
**verificada pela coordenação** (sem contentores, volumes, portas, processos nem
`node_modules` dele; os do repositório intactos).
