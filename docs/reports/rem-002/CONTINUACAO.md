# REM-002 — Recorrências, Calendário e Orçamento: ponto de retoma

**Iniciado:** 28/11/2026, base `df4d12e`. Basta para continuar sem a conversa.

## Autorizações (proprietário, 28/11/2026, só para esta sessão)

Implementar; commits, *push* e PR nas branches de trabalho. **Integrar exige a
aprovação do proprietário.** Sem tocar no #51, importações, produção, OnPromise,
Proxmox, dados reais, releases, deployment, dependências ou funcionalidades novas.
Sem *migrations* sem aprovação. A sessão termina com este pacote.

**D10 (decidida):** uma cobrança vencida é um registo a preservar. Pausar não apaga
obrigações vencidas; mudar o dia não duplica nem elimina a cobrança do período
corrente; pagas e descartadas não reaparecem; o histórico fica.

## Âmbito e blocos (um PR por bloco, empilhados)

| Bloco | Branch | Defeitos |
| --- | --- | --- |
| 1 Atomicidade e liquidação | `fix/rem-002-charge-settlement` | CON-015, CON-004, CON-003 |
| 2 Ciclo de vida e período | `fix/rem-002-charge-lifecycle` | CON-002, CON-009, DOM-001, DOM-002, DOM-003, DOM-005 |
| 3 Calendário, orçamento, alertas | `fix/rem-002-commitment-coherence` | DOM-004 |

**Reserva RL-5:** não é preciso nenhum ficheiro do lote (`RecurringPage`,
`BudgetPage`, `UtilitiesPage`). O texto do ecrã sobre a pausa continua verdadeiro.
A lista fica como está.

**R2.1 aplicável:** só a mutação M43 (falta assinalada um dia antes). M01, M03,
M07, M08, M09, M21 e M24 não tocam em código alterado aqui: nenhuma correção
escreve lançamentos (os testes novos verificam que o livro não muda). **O R2.1
continua aberto.**
**R2.2 aplicável:** a DE-5 (ADR-0027, proposto) e o CON-015. CON-001, 005, 006,
007 e 014 ficam fora.

## Decisões técnicas propostas (aprovam-se com o *merge*)

- **DE-5:** [ADR-0027](../../decisions/ADR-0027-recurring-lock-order.md).
- **DE-8:** unicidade por período garantida por **bloqueio da regra**, sem
  *migration*. A unicidade `(ruleId, dueDate)` existente fica.

## Critérios de aceitação (escritos antes de implementar)

Em todos: o livro não muda; outro *household* não lê nem altera.

1. **CON-015** — dado um movimento e duas cobranças, quando se ligam em paralelo,
   então há um êxito e uma recusa, e uma só cobrança paga. Dado «ligar» contra
   «anular» (ou contra emparelhar), nunca sobra cobrança paga por movimento
   anulado ou sem movimento.
2. **CON-004** — verificações em paralelo com ligar ou descartar nunca repõem como
   em falta uma cobrança paga ou descartada.
3. **CON-003** — N verificações em paralelo produzem um alerta por cobrança.
4. **M43** — no último dia da tolerância não há alerta; no dia seguinte há.
5. **CON-002** — N criações (ou renomeações/reativações) iguais em paralelo deixam
   uma recorrência ativa; as outras recebem 409.
6. **CON-009** — gerar contra editar, e duas edições em paralelo, deixam no máximo
   uma cobrança por período, e nenhuma futura numa regra pausada.
7. **DOM-001** — paga ou descartada a de um período, mudar o dia não cria outra no
   mesmo período, nem na base nem no calendário. Uma vencida por pagar também não
   ganha segunda linha.
8. **DOM-002** — pausar e reativar preservam as cobranças com vencimento até hoje
   inclusive (vence hoje conta como devida); as futuras saem; os meses em pausa não
   são inventados ao reativar.
9. **DOM-003** — mudar para um dia já passado mantém a cobrança do período corrente
   na data antiga (o dia novo vale do período seguinte); para um dia por vir, move-a.
10. **DOM-005** — depois de uma paragem longa geram-se os períodos em falta desde a
    última cobrança, uma vez, com limite e registo se for atingido.
11. **DOM-004** — a cobrança substituída por uma fatura do contrato (a regra do
    calendário) não gera «não chegou»; no orçamento conta o que falta pagar da
    fatura (zero se paga) em vez do valor esperado.

**Fora do âmbito:** DOM-007, DOM-013, listas cortadas, validação de datas, reparar
dados já corrompidos pelos defeitos.

## Integração concluída (28/11/2026)

| PR | Commit na `main` | Árvore | CI da `main` |
| --- | --- | --- | --- |
| #57 | `af536d3` | igual à de `eda8952`, testado pela QA | verde |
| #58 | `cdcb319` | igual à de `5bf79d0`, testado pela QA | verde |
| #59 | `8d0f327` | igual à de `002bf16`, confirmado pela QA (código de `70f3546`) | verde, com integração PostgreSQL |

Sem release nem deployment. **A sessão terminou.** A autorização de integração
valia só para estes três PR: **uma sessão nova não a herda.**

**Por fazer, noutra sessão e com ordem própria:** BL-REM002-05 em PR próprio
([backlog](../../plans/15-plano-de-remediacao-1.0.0.md#backlog-rem-002)); a
auditoria incremental da onda e a repetição das mutações de concorrência
([Standard](../../engineering/01-engineering-standard.md), secção 11), que **não
se fizeram**; reavaliar antes da 1.0.0 os riscos de integridade
([decisões](decisoes-do-proprietario.md)).

## Estado antes da autorização (28/11/2026)

**Trabalho do agente terminado; os três PR esperam a aprovação do proprietário.**
Resultados, decisões, limitações e achados: [relatório](relatorio.md).

| Passo | Estado |
| --- | --- |
| Código | `af41d0e` (#57), `9c5d0a2` (#58), `63e72a8` (#59); depois só documentação |
| Revisão e QA nesses commits | favoráveis, nos comentários dos PR; sem bloqueantes |
| Catálogo | os 10 em «em branch», pelo gerador, em cada PR |
| Integração | **por fazer, só pelo proprietário**, pela ordem #57, #58, #59 |

Depois de cada *merge* (*squash*): o GitHub passa o PR seguinte para a `main`;
juntar a `main` na branch dele (sem *force push*), esperar o CI e só então integrar.
Passar a «integrado» no catálogo é um passo posterior ao *merge*.

## Ambientes

Contentores descartáveis desta sessão (`home-erp-test-recur`, `-rev2`, `-qa2`) e
o *worktree* da QA: removidos no fecho. Para repetir, criar um PostgreSQL novo
segundo o [procedimento seguro](../../../skills/home-erp-testing/references/ambientes.md),
com base terminada em `_it`, e correr `pnpm --filter @home-erp/api test:integration`
com `DATABASE_URL` e `TEST_DATABASE_URL` definidos no mesmo comando.
