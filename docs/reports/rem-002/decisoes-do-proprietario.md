# REM-002 — Decisões do proprietário (28/11/2026)

Dadas em conversa, depois do [relatório](relatorio.md).

## Decisões

1. **ADR-0027 aprovado**, incluindo DE-5 e DE-8, sem *migration*.
2. **Aprovadas as regras funcionais** implementadas e descritas no relatório,
   incluindo as alterações de frequência.
3. **Alterações de valor** preservam as cobranças já vencidas. Aceite o
   comportamento atual para a cobrança que vence hoje.
4. **Cobrança vencida e por pagar continua comprometida no orçamento.** O código
   atual não cumpre isto quando passa a «em falta»: corrige-se num **PR próprio**
   ([BL-REM002-05](../../plans/15-plano-de-remediacao-1.0.0.md#backlog-rem-002)).

## Aceitações provisórias

| O que se aceita | Condição ou prazo |
| --- | --- |
| Cenários em que o período corrente fica sem cobrança ([BL-REM002-01 a 04](../../plans/15-plano-de-remediacao-1.0.0.md#backlog-rem-002)) | **Desde que não se eliminem cobranças vencidas nem pagamentos realizados** |
| Restantes limitações do [relatório](relatorio.md#limitações) | Avaliação posterior, incluindo pela utilização real do ERP |

**Antes da 1.0.0 reavaliam-se os riscos de integridade financeira**, pelo menos:
dados já afetados que não são reparados; cadeias de faturas que podem esconder a
falta de uma fatura; as respostas 500 (`P2028`) sem causa provada; uma receita que
liquida a cobrança de uma despesa; o R2.1 aberto; e CON-001 (P1), CON-005, 006, 007
e 014 do R2.2.

Aceitar uma limitação **não a corrige nem fecha** nenhum defeito.

## Processo: comandos recusados

Critério: dividir em comandos simples só é aceitável se a ferramenta o tiver
indicado expressamente e não tiver proibido a operação. **O processo da 1.ª ronda
não é declarado conforme:** ver as [mensagens originais](recusas-do-isolamento.md).

## Integração

Autorizada a integração dos PR #57, #58 e #59, por esta ordem, **desde que
cumpridos os critérios do
[Engineering Standard](../../engineering/01-engineering-standard.md)**, com cada
branch atualizada com a `main` e o CI confirmado antes de cada *merge*. Uma
regressão bloqueante interrompe a integração desse PR. Sem releases, deployment nem
outra funcionalidade. A autorização não se estende a outros PR.
