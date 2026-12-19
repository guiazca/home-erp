# ADR-0039 — Validade do saldo dos cartões alimentação

| Campo | Valor |
| --- | --- |
| **Estado** | **Proposta.** Implementada na branch `feat/rot-issue-287-validade-saldos-cartoes`; à espera de aprovação do proprietário |
| **Data** | 2026-12-19 |
| **Issue** | [#287](https://github.com/guiazca/home-erp/issues/287), saído do [#24](https://github.com/guiazca/home-erp/issues/24) |
| **Aprovador** | Proprietário (pendente) |
| **Substitui** | — |
| **Substituído por** | — |

## Contexto

O [ADR-0017](ADR-0017-meal-benefit-cards.md) trata o saldo do cartão como valor
armazenado. O #24 deixou a validade e os alertas de expiração para depois do MVP.
Os emissores indicam prazos e restrições que variam; o sistema não deve presumir
regras universais.

## Decisão

1. **A validade é dada pelo utilizador, nunca inferida.** Cada carregamento pode
   ter um último dia válido (`benefitValidUntil`). Sem data, o saldo fica como
   «sem validade registada» e o comportamento não muda.
2. **O dia de validade é inclusivo.** O saldo vale nesse dia e expira no dia
   seguinte. É a leitura habitual dos prazos de benefícios.
3. **Consumo primeiro do que expira mais cedo.** Ao calcular o que resta, gasta-se
   primeiro a parcela com validade mais próxima; as parcelas sem validade gastam-se
   por último. Assim o alerta vê o saldo realmente exposto.
4. **Janela de aviso por cartão**, em dias inteiros entre 0 e 365. Por omissão, 30
   dias. Um saldo entra em alerta quando expira dentro da janela.
5. **O alerta vai para «Precisa de atenção»** como item `BENEFIT_VALIDITY`, de
   prioridade MÉDIA, um por cartão e dia de validade. Não se repete enquanto o
   item estiver por resolver ou adiado.
6. **Estornos nunca carregam validade.** A validade pertence aos carregamentos.

## Alternativas consideradas

- **Consumo primeiro do mais recente.** Esconde o saldo que está prestes a
  expirar, o oposto do que o alerta deve mostrar.
- **Janela global, sem configuração por cartão.** Cartões de emissores diferentes
  têm prazos de aviso diferentes.
- **Validade do cartão e não do carregamento.** Não distingue carregamentos
  feitos em datas diferentes.

## Consequências

- Migração aditiva: uma coluna opcional em `transactions`.
- A regra de consumo é um pressuposto. Se o emissor usar outra ordem, o saldo
  mostrado pode diferir do real até ao fim do ciclo. Convém confirmar com um
  cartão real antes de confiar no alerta.
- Sem notificações fora da área de atenção.

## Estado de verificação

- Testes unitários da regra de validade e da janela (`benefit-expiry.spec.ts`).
- Testes de integração contra PostgreSQL com dados sintéticos
  (`benefit-card-validity.itest.ts`), incluindo isolamento entre households.
- Testes de componente do ecrã de cartões. Não houve verificação no browser.
