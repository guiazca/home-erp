# Datas, moedas e precisão decimal

Regras: [AGENTS.md](../../../../AGENTS.md) e
[ADR-0013](../../../../docs/decisions/ADR-0013-decimal-money.md). Utilitários em
`apps/api/src/shared/` (`money.ts`, `dates.ts`, `household-today.ts`).

## Datas: validar estritamente, não deixar o motor «corrigir»
QA-001: FIN-006, IMP-019, UI-017, UI-026.
`new Date('2025-02-30')` vira 2 de março; uma hora com fuso mudou o mês.
- **Prevenir:** data civil `AAAA-MM-DD` validada e reconstruída (se não der o mesmo texto, 400); recusar hora onde se espera um dia; «hoje» é o do agregado; rótulo diz o fuso que mostra.
- **Detetar:** 30/02, 29/02 fora de bissexto, ano 0202, hora perto da meia-noite com fuso, mudança de hora, fim de mês e de ano.
- **Rever:** `new Date(textoDoCliente)`; `@IsDateString()` como única validação; `toISOString().slice(0, 10)` sobre hora local; campo numérico que não deixa escrever o ano.

## Montantes: um só modo de ler, guardar e mostrar
QA-001: UI-002, UI-027, UI-028, FIN-008, DOM-011, FIN-011, UI-015, UI-020, UI-030, UI-031.
(FIN-011 é uma suspeita por leitura.)
«1.234» foi gravado como 1,234; um parcelamento mudou o total; o ecrã perdeu um cêntimo.
- **Prevenir:** decimal ou texto de ponta a ponta; uma função de leitura no ecrã que nunca reinterpreta uma entrada ambígua; a soma das partes é o total; **por decidir (D8):** se se recusam casas abaixo da unidade mínima, e onde. Hoje a API aceita até 6 casas: não mudar sem decisão; apresentar com o formato do país sem passar por `number`; nunca somar moedas diferentes sem uma taxa explícita, nem compará-las numa mesma escala; respeitar a moeda preferida; o valor que o ecrã preenche é aceite pelo próprio campo.
- **Detetar:** «1.234», «1,234», «1 234,5», casas a mais, zero, mínimos, valores enormes, JPY e KWD; editar sem tocar no campo preenchido; gráficos com duas moedas.
- **Rever:** `Number(`, `parseFloat`, `toFixed` em dinheiro; escala comum a moedas; formato montado à mão.

## Para módulos não financeiros
Quantidades, medidas e preços seguem a mesma disciplina: unidade explícita,
precisão definida e leitura estrita. Dados clínicos e doses pedem decisão do
proprietário sobre precisão e unidades.
