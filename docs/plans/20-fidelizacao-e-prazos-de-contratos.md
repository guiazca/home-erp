# Fidelização de contratos e prazos no calendário — plano

**Estado:** F1 e F2 implementadas em 19/12/2026; F3 e F4 por fazer. Plano de execução para o issue
[#276](https://github.com/guiazca/home-erp/issues/276), em faseamento. Relaciona-se
com o [desenho do calendário](11-calendario-financeiro-desenho.md) (issue #28).
Não altera o Gate 6 nem as prioridades do [roadmap](00-roadmap.md).

## 1. Estado verificado (main, 1f8ea1d)

- O modelo `Contract` já tem `lockInUntil`, `promoEndsOn`, `autoRenew` e
  `noticePeriodDays`. A API (`contracts.controller.ts`, `contracts.service.ts`)
  aceita e persiste os quatro campos.
- O calendário ([`calendar.service.ts`](../../apps/api/src/calendar/calendar.service.ts),
  método `contracts`) já mostra três eventos informativos por contrato ativo: fim
  do contrato, fim da fidelização e fim do desconto.
- O ecrã de contratos ([`ContractsPage.tsx`](../../apps/web/src/pages/ContractsPage.tsx))
  **não** permite preencher `lockInUntil`, `noticePeriodDays` nem `autoRenew`.
- Não existe ligação ao documento do contrato nem prazo de pré-aviso no calendário.

## 2. Faseamento

| Fase | Entrega | Módulos | Migration |
| --- | --- | --- | --- |
| F1 | Prazo de pré-aviso no calendário (evento informativo derivado) | calendar | não |
| F2 | Campos de fidelização, pré-aviso e renovação no formulário de contratos | web, contracts (só leitura da API existente) | não |
| F3 | Atalhos de duração de fidelização (6, 12, 24 meses, personalizado) | web | não |
| F4 | Ligação opcional ao documento do contrato | contracts, web, schema | sim, aditiva |

Cada fase é um PR pequeno. F4 mexe em esquema, validação de URLs e permissões de
escrita; antes de a implementar, é preciso confirmar as limitações de abertura de
caminhos locais (`file://`) e decidir se entra como ADR.

## 3. Regras da fase F1

- **Data de referência:** `lockInUntil` quando existe; senão `endDate`. A
  referência usada vem sempre identificada no texto do evento, para não presumir
  que o fim da fidelização é o fim do contrato.
- **Data do evento:** referência menos `noticePeriodDays` dias.
- **Sem inventar prazos:** sem `noticePeriodDays` ou sem data de referência, não
  há evento.
- **Estado:** `INFO`, sem montante, nunca conta no total a pagar.
- **Identidade:** `contract:<id>:notice`, estável; alterar datas move o evento
  sem duplicar.
- **Contratos inativos** não geram eventos.

**Decisão a confirmar pelo proprietário:** a referência «fim da fidelização, senão
fim do contrato» é a escolha por omissão desta fase. Se a renovação automática
depender de outra data, a fase F1 não a inventa.

## 4. Fora do âmbito desta fase

- Notificações push ou por email (C5 e Gate 6 do calendário).
- Prazos legais por jurisdição.
- Qualquer alteração automática do contrato, de pagamentos ou de transações.
