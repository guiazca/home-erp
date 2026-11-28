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

## Estado

| Passo | Estado |
| --- | --- |
| Blocos 1 a 3 | feitos e publicados: PR #57 (`af41d0e`), #58 (`9c5d0a2`), #59 (`63e72a8` mais documentação) |
| Revisão, 1.ª ronda (`8901222`) | `APPROVE WITH NOTES` nos três, sem bloqueantes |
| QA, 1.ª ronda (`8901222`) | #57 passa; #58 e #59 passam com ressalvas; os 10 presentes na base e ausentes no candidato; browser feito |
| Correções das notas | nome sem espaços, pausa sem gerar futuras, semanais sem «período corrente», atribuição de faturas independente da janela |
| Verificação em `63e72a8` | CI verde em `af41d0e`, `9c5d0a2` e `63e72a8`; local: lint, typecheck, unitários, build, release, integração 378/378, 17 *smokes* |
| Revisão e QA da diferença (`a3aeb34..9c5d0a2`, `8901222..63e72a8`) | **em curso**: sem veredicto |
| Publicar veredictos nos PRs, catálogo (gerador), CHANGELOG, `01-current-state`, calendário, relatório | por fazer |
| Remover ambientes | por fazer |

**Para retomar sem a conversa:** se não houver veredicto da diferença nos PRs, pedir
nova revisão e QA só dessa diferença; depois o fecho acima. Nada está integrado.

Ordem de *merge*: #57, #58, #59 (o ADR-0027 do #57 já descreve o que chega no #58).

## Decisões e achados a levar ao proprietário

- Mudar o dia, pausar e reativar no mesmo dia pode deixar o mês corrente sem cobrança; retomar depois do vencimento também (já na base).
- Cobrança vencida sem fatura sai do comprometido quando passa a em falta; a preservada por uma pausa conta enquanto não for assinalada (a primeira parte já na base).
- Na primeira execução sobre dados antigos, o atraso recuperado gera muitos avisos de uma vez (QA: 46).
- Não se reparam: cobranças órfãs do CON-015, buracos anteriores à última cobrança, cobranças apagadas por pausas antigas.
- Vencida de recorrência pausada não aparece no ecrã de recorrências (aparece no calendário).
- Já na base: fatura fora de `max(tolerância, 10)` dias não substitui; uma receita pode liquidar uma cobrança de despesa; o calendário propõe movimentos já ligados.
- Isolamento do *worktree* recusou 4 comandos do QA por «demasiado complexos»; 3 foram refeitos como comandos simples e 1 não se repetiu.

## Ambientes criados

`home-erp-test-recur` (PostgreSQL 17, `127.0.0.1:5461`, dados em `tmpfs`, base
`homeerp_it`). **Por remover no fim.** Os agentes usam `home-erp-test-rev2` e `home-erp-test-qa2` (removem-nos eles; confirmar) e um *worktree* do QA em `.claude/worktrees/`. `home-erp-postgres` não se usa.

```
export TEST_DATABASE_URL=...   # base homeerp_it em 127.0.0.1:5461; credenciais fictícias definidas na criação do contentor
DATABASE_URL=$TEST_DATABASE_URL pnpm --filter @home-erp/api exec prisma migrate deploy
pnpm --filter @home-erp/api test:integration
```

## Achados novos fora do âmbito

Ver a lista acima.
