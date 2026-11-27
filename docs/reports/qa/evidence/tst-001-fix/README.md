# TST-001 — Evidência da correção (27/11/2026)

**Autorização do proprietário (27/11/2026):** corrigir a TST-001
**exclusivamente no teste**, com demonstração da falha e validação em datas
diferentes.

**Correção:** commit `1ba68df`, branch `fix/tst-001-recurring-day-change`, criada
a partir da `main` (`334040b`). Altera um ficheiro:
`apps/api/test/integration/recurring-audit.itest.ts`. **Sem merge.** O estado de
publicação está no [relatório executivo](../../relatorio-executivo.md).

## Causa

A regra é criada «hoje», com vencimento ao dia 5, e o teste liquida a primeira
cobrança. Entre os dias 6 e 25 essa cobrança é a do **mês seguinte**. Quando a
regra passa para o dia 25, o serviço cria a cobrança do **mês corrente**, que não
existia e fica **antes** da liquidada. O teste lia `charges()[0]`.

Neste cenário o produto faz o que deve. O defeito em que o período corrente já tem
cobrança é outro (DOM-001, DOM-003, CON-009) e **continua aberto**.

## Correção

O «hoje» é fixado com os temporizadores falsos do Vitest (só `Date`), o teste
corre nas quatro fronteiras da janela (5, 6, 25 e 26) e a cobrança liquidada é
procurada pelo `id`. **As duas asserções não mudaram.** A integração passa de 325
para 328 testes.

## Resultados

| N.º | Verificação | Resultado | Saída |
| --- | --- | --- | --- |
| 1 | Teste **sem alterações**, relógio do processo deslocado | Passa a 05/12 e 26/12; **falha** a 06/12, 15/12, 25/12 e 06/01 | [01](01-red-original.txt) |
| 2 | Suite completa sem alterações | Data real: 325/325. 15/12: 5 falhas (a TST-001 e 4 de acesso) | [02](02-full-suite-before.txt) |
| 3 | Mesma suite com os *defaults* de data do PostgreSQL deslocados | As mesmas 5 falhas: **esta hipótese estava incompleta** | [03](03-db-defaults-shifted-before.txt) |
| 4 | Quem preenche `@default(now())` | O Prisma grava a data **real** (27/11), apesar de o processo estar em 15/12 e de o *default* da coluna estar deslocado | [04](04-clock-probe.txt), [sonda](clock-probe.itest.ts.txt) |
| 5 | Suite completa sem alterações em datas **passadas** da janela | 15/11 e 06/10: **só** a TST-001 falha (324/325) | [05](05-full-suite-before-past-dates.txt) |
| 6 | Suite completa **com** a correção | Data real, 15/11 e 06/10: 328/328. 15/12 e 06/01: só as 4 de acesso | [06](06-full-suite-after.txt) |
| 7 | Controlo: datas fixas com a procura antiga | Falham **exatamente** 06/12 e 25/12 | [06b](06b-controls.txt), B |
| 8 | Asserções corrigidas em cada dia de 01/12/2026 a 28/02/2027 e a 29/02/2028 | 91/91 | [06b](06b-controls.txt), C |
| 9 | Regra partida de propósito (mutação M41, reposta a seguir) | O teste corrigido **falha** nas 4 datas e nos 91 dias | [06b](06b-controls.txt), D e E |
| 10 | Passos do CI corridos localmente | Todos passam: secret scan, consistência e testes de release (15), lint, typecheck, unitários (461 + 102 + 91), build, migrations e *drift*, integração 328 | [07](07-ci-steps-local.txt) |

## As 4 falhas de acesso em datas futuras são do método

`validateSession` compara `lastSeenAt` com `Date.now()`. O deslocamento muda o
relógio do JavaScript, mas o `lastSeenAt` é preenchido pelo Prisma com o relógio
real da máquina (resultado 4). Com o processo mais de **7 dias** à frente, a sessão
parece inativa e é recusada. A previsão que daí resulta confirmou-se: em datas
passadas essas 4 passam (resultado 5).

## Limites

- **A correção não teve reauditoria por outro agente** (o §25 do mandato pede-a
  para a fase de correções). A demonstração e os controlos são de quem corrigiu.
- Os 4 testes de acesso **não** podem ser validados em datas futuras com este
  método.
- Datas passadas e futuras foram **amostras**, não todos os dias, na suite
  completa. Os 91 dias cobrem só o teste corrigido.
- Localmente foi usado Node 24; o CI usa Node 22. **O CI do GitHub não correu esta
  correção.**
- A TST-001 foi o único teste com falha ligada à data **nas datas ensaiadas**.
  Isto não prova que não haja outras dependências da data.

## Como repetir

1. Código com a correção: `git worktree add <pasta> fix/tst-001-recurring-day-change`
   (a branch só existe no Mac do proprietário enquanto não for publicada); para o
   «antes», usar `334040b`.
2. Nessa pasta: `pnpm install --frozen-lockfile && pnpm db:generate`.
3. Base: `qa-pg.sh up tstfix 5471` (porta e nome estão fixos no `run-date.sh`).
4. **Base-modelo**, de que o guião depende: criar `tmpl_it`
   (`docker exec home-erp-qa-tstfix-pg psql -U qa -d qa -c "create database tmpl_it"`)
   e correr em `apps/api`
   `DATABASE_URL="postgresql://qa@127.0.0.1:5471/tmpl_it?schema=public" pnpm exec prisma migrate deploy`.
5. Copiar `run-date.sh`, `shift-clock.cjs` e `shift-db.sql` para uma pasta
   temporária e correr
   `run-date.sh <caminho absoluto de apps/api> <AAAA-MM-DD|real> <etiqueta> [filtro do Vitest]`.
6. No fim, `qa-pg.sh down tstfix` e confirmar que o contentor desapareceu.

Controlos: o de 91 dias é o [`sweep.itest.ts.txt`](sweep.itest.ts.txt) (copiar para
`apps/api/test/integration/` como `.itest.ts` e apagar depois); o da procura antiga
troca a última asserção por `expect(after[0]!.status).toBe('MATCHED')`; a mutação
M41 está definida em
[`mutations.mjs`](../tests/harness/mutations.mjs) (anula a condição `samePeriod`
em `recurring.service.ts`). Os passos do CI são os do
[`ci.yml`](../../../../../.github/workflows/ci.yml).

## Instrumentos

[`run-date.sh`](run-date.sh) (base nova por execução, porta 5471, contentor
`home-erp-qa-tstfix-pg`), [`shift-clock.cjs`](shift-clock.cjs) e
[`shift-db.sql`](shift-db.sql). Os registos brutos estão só no arquivo local,
`data/qa-001-raw/tst-001-fix/`.

Dois erros meus durante o resultado 3: uma edição do guião falhou por causa de
aspas, e essa execução foi descartada por não ter deslocado a base; depois, a
linha de prova não preenchia uma coluna obrigatória. A saída guardada é a da
execução válida, que mostra `db=2026-12-15`.
