# Achados — integridade financeira (FIN)

Fonte: auditor independente. **[Revisão cruzada](#revisão-cruzada-xfd-2711) feita
(27/11) para FIN-001 a 006 e 008.** Commit `71db752`; API real; dados sintéticos; oráculo próprio em micro-unidades.
Reproduções: [`evidence/finance/repro/`](../evidence/finance/repro/).

## Resultado da reconciliação

Volumes: `tiny` (15/15 verificações à mão, 525 asserções), `medium` seed
20261126 (8 991 transações; 75 560 asserções, 5 falhas) e `large` (55 790
transações, 112 202 linhas, 69 MB; 310 009 asserções, 7 falhas; cerca de 208
transações/s). **Todas as falhas correspondem a FIN-001, 002, 003 e 005.** A
reconciliação detetou 4/4 erros injetados no oráculo.

**Iguais ao oráculo:** conservação por moeda na base (0 transações
desequilibradas, 0 linhas entre agregados); saldos, totais, dívida e todas as
faturas de cartão; relatório mensal por moeda e base em todos os meses; vista por
pessoa (totais); relatório e CSV anual; CSV contabilístico e JSON; dashboard e
próximos 30 dias; orçamentos (exceto «comprometido», não verificado); saldos e
património; benefícios; política cambial (31/32 dias, sem inversa, half-even);
EUR e BRL nunca somados na API. **Aleatório:** 18 sequências, 2 046 operações,
473 001 asserções, 0 violações inesperadas, 0 5xx (excluídos achados conhecidos).
Falhas reduzidas: seed 7 passo 30 → FIN-002; seed 14 passo 29 → FIN-001; seed 32
passo 2 (modo estrito) → FIN-006.

**Não verificado:** web em browser; filtros da lista, exportações e calendário;
fronteira de mês por fuso (coberta no bloco de domínio); `NODE_ENV=production`;
determinismo do gerador em `medium`/`large` (só `smoke`, 3 de 3); gerador noutro
dia (datas fixas).

## P1

### FIN-002 — «Despesas por pessoa» fica errado e negativo com tarifa
- **Estado:** confirmado e reproduzido. **Pré-condições:** transferência com tarifa entre contas de titulares diferentes (tarifa só criável pela API; o número aparece no ecrã por leitura do código).
- **Passos:** transferir 500 EUR + tarifa 5 de Um para Dois; relatório mensal.
- **Esperado:** Um = 5. **Observado:** Um = **505**, Dois = **−500**, também na vista filtrada. Total certo, o que disfarça o erro. 8 de 186 meses no `medium`, 9 no `large`.
- **Regra:** D15. **Causa:** as pernas do capital entram como pagamento misto (`consolidated-report.ts`). **Regressão:** verificar cada parcela por titular (o teste atual só soma, e o itest D15 tem o caso exato sem o verificar).

### FIN-004 = DOM-006 — O histórico de faturas devolve as 36 mais **antigas**
- **Estado:** confirmado por **dois auditores independentes**. Gravidade: finanças P1, domínio P2; **a coordenação mantém P1** (a partir da 37.ª, faturas novas deixam de aparecer no ecrã «Contas de serviços», para ver, comparar ou regularizar; os dados e o calendário ficam). O proprietário pode rever.
- **Passos:** 37+ faturas do mesmo fornecedor; `GET /bills/history/:id`. **Observado:** ascendente com `take: 36`. A auditoria de contratos também corta a 36 (descendente; só código).
- **Regressão:** a 37.ª é devolvida.

## P2

| ID | Defeito | Observado | Regressão proposta |
| --- | --- | --- | --- |
| FIN-001 | A lista mostra a **tarifa** como valor da transferência | `amount 2.50`, categoria «Taxas bancárias», para uma transferência de 500; 100% (89/89, 97/97). Saldos e relatórios certos | Item da lista com o valor enviado |
| FIN-003 | CSV simples perde o destino entre contas com o **mesmo nome** | `to_*` vazios; 100% dos pares. O CSV contabilístico está certo | Comparar por id |
| FIN-005 | Paginação por cursor omite e repete (`(date, createdAt)` sem desempate) | Com escritas paralelas: até 87 de 600 nunca mostradas com `limit=1`; 5/5 corridas; no `large` perdeu 1 em 13 249 sem forçar. A web não usa o cursor | `createdAt` igual e `limit=1` |
| FIN-006 | Datas impossíveis aceites e mudam de dia ou **mês** | `2025-02-30`→03-02; `2025-01-31T23:30-03:00`→02-01. Várias rotas (ver DOM-009/010) | Tabela de entradas → 400 |
| FIN-008 | Parcelamento altera o total em silêncio | 100,005→100,00; 10,999999→11,00; 100,5 JPY→100 | Soma = total, ou 400 |
| FIN-010 | O ecrã Transações só mostra as 100 mais recentes | **Confirmado depois** pelo browser e pelo desempenho: no catálogo é o **PRF-001** (= UI-007) | e2e com 101 |

## P3

- **FIN-007** — Entrada inválida dá 500 (13 casos; 24 de 132 sondas); em desenvolvimento expõe caminhos locais.
- **FIN-009** — Aceita entradas contraditórias: `receivedAmount` diferente na mesma moeda, 1.ª fatura em 1900, `financedAmount` incoerente, conta tipo cartão sem cartão, moeda `ZZZ`.
- **FIN-011** — As barras do histórico comparam EUR com BRL numa só escala (suspeita na web; API confirmada).
- **FIN-012** — A web formata com `Number`: cêntimos errados perto de 9e13 (réplica do `Intl`, sem browser).
- **FIN-013** — Documentação errada: o doc 08 diz «resto na última parcela» (é distribuído); o doc 05 diz que o anual não aplica taxas (aplica).

## Decisão pendente e limitação

- **FIN-014** — Casas abaixo da unidade mínima: guardadas com 6, mostradas com 2. Alternativas: recusar nos movimentos manuais (recomendado, mantendo 6 em taxas e preços unitários) ou aceitar e documentar.
- **FIN-015** — C8 observada: após devolver uma compra 12×, a dívida é 0 mas faturas anteriores continuam a pedir 166,66. Decisão aprovada; falta o extrato real.

## Revisão cruzada (XFD, 27/11)

Outro revisor, que recebeu **só as afirmações** e escreveu reproduções próprias
([`evidence/xfd/`](../evidence/xfd/)), com um caso de controlo por afirmação.
**Não refutou nenhuma.** A coordenação não repetiu estas execuções.

| Achado | Veredicto | Gravidade do revisor | Nota |
| --- | --- | --- | --- |
| FIN-001 | Confirmado | P2 (igual) | Mesma raiz que FIN-002 (linha da tarifa) |
| FIN-002 | Confirmado, também EUR→BRL | **P1 (igual)** | Com 1 000 + 2,50: Ana 1 002,50 e Rui −950; o total está certo. A tarifa só se cria pela API |
| FIN-003 | **Âmbito maior** | P2 (igual) | Ficam vazios destino, **valor e moeda de destino** (os 620 BRL desaparecem da linha), com ou sem tarifa |
| FIN-004 = DOM-006 = UI-006 | Confirmado | **P2 (diverge)** | Aponta contornos: `/contracts/:id/bills` (só com contrato) e o calendário |
| FIN-005 | Confirmado **só com empates** em `(date, createdAt)` | P2, no limite inferior | Escrita sequencial e importação de 150 linhas não geraram empates; a web não usa o cursor |
| FIN-006 (com DOM-009 e 010) | Confirmado | P2 (igual) | Dois mecanismos: validação ISO permissiva; hora usada no ciclo do cartão e cortada na base |
| FIN-008 | Confirmado | **P3 (diverge)** | Diferença até meia unidade mínima nos casos testados; EUR, JPY e KWD com as casas certas somam exatamente |

**Divergências por fechar no catálogo único:** FIN-004 está **P1** para finanças e
browser e **P2** para domínio e revisão cruzada; FIN-008 está P2 e P3.

## Transparência do auditor

Antes da regra do proprietário, **contornou** o bloqueio de `sleep` em primeiro plano com esperas em `perl`; usou `caffeinate`. Declarado por ele próprio.
