# Fidelização de contratos e prazos no calendário — plano

**Estado:** F1 a F4 implementadas em 19/12/2026 (ver secção 5 para limites). Plano de execução para o issue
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
| F4 | Ligação opcional ao documento do contrato | contracts, web, schema | sim, aditiva (`20261219120000`) |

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

**Decisão tomada:** a referência é «fim da fidelização, senão fim do contrato», com
a referência escrita no detalhe do evento. Se a renovação automática depender de
outra data, a fase F1 não a inventa.

## 4. Fora do âmbito desta fase

- Notificações push ou por email (C5 e Gate 6 do calendário).
- Prazos legais por jurisdição.
- Qualquer alteração automática do contrato, de pagamentos ou de transações.

## 5. Estado da implementação (19/12/2026)

- **F3:** atalhos de 6, 12 e 24 meses a partir do início do contrato. A data é
  calculada pelo dia anterior ao mesmo dia n meses depois, com fim de mês
  respeitado. «Data personalizada» permite escrever a data. A duração não é
  guardada: só a data final.
- **F4:** `documentUrl` (até 2048 caracteres), só http/https, sem credenciais no
  URL. Quem pode ver o contrato vê a ligação; só quem pode escrever a altera. O
  destino decide o acesso. Caminhos locais e `file://` não são aceites: os browsers
  bloqueiam-nos ou não os abrem de forma fiável. Sem ADR: é um campo aditivo, sem
  nova fronteira de módulo nem mudança de autenticação.
- **Alertas antes do prazo (issue #28, C5):** feitos na branch `feat/g3-calendario-alertas`
  (PR #329), em forma de leitura na Inbox.

## 6. Decisões fechadas (19/12/2026)

- **Referência do pré-aviso:** fim da fidelização, senão fim do contrato (secção 3).
- **Rota de alertas fora da credencial só-leitura (ADR-0034):** fica fora. Acrescentá-la é uma decisão de segurança, a tomar pelo proprietário.
- **Antecedência dos alertas de prazo:** 7 dias por omissão, parametrizável até 60 dias (issue #28, C5).
- **Ordem de integração:** primeiro o PR #319 (contratos e calendário), depois o #329 (alertas). Nenhum merge foi feito.
