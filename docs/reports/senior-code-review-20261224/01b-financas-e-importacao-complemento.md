# Dia 1b — Finanças e importação: complemento de cobertura

**Data:** 24/12/2026
**Commit revisto:** `origin/main` em `8c52a2562464823aa13803e32012f82124831105` (o mesmo do dia 1; a `main` não avançou entre as duas execuções)
**Natureza:** relatório de revisão. Nenhum código, teste ou configuração foi alterado.
**Complementa:** [01-financas-e-importacao.md](01-financas-e-importacao.md). A numeração continua a do dia 1.

## Como ler este documento

- **Objetivo.** O dia 1 deixou por ler uma parte grande da área (secção 6 desse documento). Esta
  execução fecha essa lista: 352 ficheiros (código, schema, migrations, testes e ADR), divididos em
  13 lotes, cada um lido **por inteiro** por um subagente. Correram no máximo dois subagentes em
  paralelo. Cada subagente recebeu as regras do projeto e a lista de identificadores do dia 1 com
  uma linha cada, não as conclusões.
- **Nada foi executado.** Nem a suite de testes, nem migrations, nem a aplicação, nem o seed.
  «Confirmado» significa caminho seguido por leitura, **não** defeito reproduzido.
- **Quem confirmou o quê.** Os dois achados de severidade alta (FIN-29 e FIN-30) e três médios
  (FIN-31, FIN-32 e FIN-41) foram relidos no código pela sessão principal; cada um traz uma linha
  «Verificação da sessão principal». **Todos os outros** são «confirmado» ou «plausível» pelo
  subagente que os encontrou: a sessão principal não os releu um a um. Os blocos de cada achado
  são o texto do subagente, com os identificadores provisórios trocados pelos definitivos; o
  comentário HTML por baixo de cada título indica o lote de origem.
- **Severidade e estado** estão na primeira linha de cada achado.
- **Caminhos.** `fin/` abrevia `apps/api/src/modules/finance/`; `it/` e `test/integration/`
  referem `apps/api/test/integration/`. Os restantes são relativos à raiz do repositório ou a
  `apps/api/`.
- **Investimentos.** Os dados do módulo são fictícios por decisão do proprietário; isso não foi
  contado como defeito.

## Resumo

Não foi encontrado nenhum defeito crítico. Dois achados novos de severidade alta:

- **FIN-29** — a projeção a doze meses do calendário nunca mostra o que foi pago: `realized` é
  sempre zero, e as linhas pagas desaparecem de `planned`, `incoming` e `outgoing`. O saldo
  previsto do mês muda a cada pagamento.
- **FIN-30** — aprovar um documento da pilha (QR fiscal) não é atómico: a despesa é lançada antes
  de o documento mudar de estado, pelo que uma rejeição concorrente, ou feita depois de uma falha
  a meio, deixa a despesa no livro com o documento rejeitado.

Contagem dos achados novos (212):

| Grupo | Identificadores | Total | Alto | Médio (inclui médio/baixo) | Baixo |
| --- | --- | --- | --- | --- | --- |
| Finanças (código) | FIN-29 a FIN-118 | 90 | 2 | 20 | 68 |
| Finanças (schema e migrations) | FIN-119 a FIN-130 | 12 | 0 | 6 | 6 |
| Investimentos | INV-01 | 1 | 0 | 0 | 1 |
| Importação, armazenamento e trabalhos | IMP-R19 a IMP-R30 | 12 | 0 | 4 | 8 |
| Testes de finanças | FIN-T08 a FIN-T85 | 78 | 0 | 32 | 46 |
| Testes de investimentos | INV-T01 | 1 | 0 | 0 | 1 |
| Testes de importação | IMP-T09 a IMP-T26 | 18 | 0 | 10 | 8 |

A investimentos coube um só achado porque o módulo é só cadastro (carteiras e ativos); os
pormenores estão agrupados em INV-01.

### Achados de produção de severidade alta e média

| # | Achado | Severidade |
| --- | --- | --- |
| FIN-29 | A projeção nunca mostra o que foi pago: `realized` é sempre zero e as linhas pagas saem de `planned`, `incoming` e `outgoing` | Alto |
| FIN-30 | Aprovar um documento da pilha não é atómico: fica despesa lançada com o documento rejeitado ou pendente | Alto |
| FIN-31 | Cancelar uma transferência emparelhada deixa os dois originais cancelados e sem forma de os repor | Médio |
| FIN-32 | `unpair` não repõe a ligação à cobrança prevista; o guarda de `expectedChargeId` é código morto | Médio |
| FIN-33 | Uma ocorrência movida sobrevive ao fim da série; uma ocorrência paga depois do novo fim desaparece | Médio |
| FIN-34 | Repor uma ocorrência «em aberto» deixa uma exceção vazia que bloqueia para sempre a alteração da série | Médio |
| FIN-35 | A exportação de movimentos escreve montantes com formatos diferentes na mesma coluna, e os testes unitários escondem-no | Médio |
| FIN-36 | `yearTotals` soma montantes de moedas diferentes | Médio |
| FIN-37 | Montantes do contrato aceitam mais casas do que a moeda (decisão D8 não aplicada) | Médio |
| FIN-38 | Ligar/desligar pagamento: a reauditoria depois do commit não é apanhada | Médio |
| FIN-39 | Alertas «Por categorizar» nunca fecham sozinhos e renascem depois de dispensados | Médio |
| FIN-40 | Validade do saldo: dinheiro que não vem de carregamentos é gasto primeiro, ao contrário do ADR-0039 §3 | Médio |
| FIN-41 | O seed apaga todos os households de que a conta de demonstração é membro, e a única guarda é `NODE_ENV` | Médio |
| FIN-42 | QR com campo D, E, G ou H demasiado longo passa a validação e dá 500 | Médio |
| FIN-43 | Qualquer documento aprovado vira despesa: notas de crédito, documentos anulados e totais negativos incluídos | Médio |
| FIN-44 | Erros do QR e das regras de ativo saem sem `messageCode`; os do QR são agrupados pela primeira palavra; avisos guardados já traduzidos | Médio |
| FIN-45 | Regras de categorização com a mesma prioridade são aplicadas por ordem indefinida | Médio |
| FIN-46 | `logFailure` regista `error.message`, que nos erros do Prisma pode conter valores | Médio |
| FIN-47 | As três leituras de saldo usam três regras para `openingBalanceDate`, cada uma cimentada pelo seu teste | Médio |
| FIN-48 | Leitura de anexos sem filtro de household próprio e fora do serviço dono da tabela | Baixo a médio (defesa em profundidade) |
| FIN-49 | «Carregar mais» na pilha devolve página vazia quando o item-cursor foi revisto | Baixo a médio |
| FIN-106 | `matchCharge` não compara o tipo do movimento com o da recorrência, e usa a primeira linha de categoria | Baixo/médio |
| FIN-119 | A auditoria da plataforma depende de um enum do esquema `finance`; `core.attachments` tem FKs para tabelas de `finance` | Médio |
| FIN-120 | 28 restrições CHECK e 2 índices únicos parciais existem só em SQL; o schema Prisma não os conhece e nenhum teste os lista | Médio |
| FIN-121 | O equilíbrio do livro (soma zero por transação) não é imposto pela base de dados | Médio |
| FIN-122 | Onze tabelas privadas sem `householdId` e nenhuma FK garante que pai e filho são do mesmo agregado | Médio (defesa em profundidade; não encontrei fuga) |
| FIN-123 | Únicos com coluna nula não protegem: categorias de topo e ativos sem código podem repetir-se | Médio |
| FIN-124 | Cascatas que apagam história financeira e proveniência; regra contraditória entre tabelas irmãs | Médio (latente) |
| IMP-R19 | ADR-0011 (outbox) está aceite mas não existe em código: tabela morta e efeitos duráveis em promises/timers do processo | Médio |
| IMP-R20 | Reauditoria de faturas após importação de estornos é uma promise solta no controller | Médio |
| IMP-R21 | `put` não é durável nem atómico, e a verificação de integridade na releitura falha em silêncio | Médio |
| IMP-R22 | Metadados do ficheiro errados para OFX e PDF (desvio ao ADR-0010) | Baixo a médio |

### Padrões que se repetem nos testes

Os 97 achados de testes reduzem-se a poucos padrões, quase todos já vistos por amostragem no dia 1
e agora confirmados com leitura integral:

1. **Negativos de isolamento que não conseguem falhar** porque usam um id que não existe em
   nenhum agregado: FIN-T20, FIN-T49, FIN-T77, FIN-T13, IMP-T20. Retirar o filtro de
   `householdId` deixava estes testes verdes.
2. **Mocks que decidem o resultado** (o `where` é reimplementado ou ignorado pelo mock): FIN-T47,
   FIN-T53, IMP-T11, e os já registados FIN-T02 e IMP-T03.
3. **Corridas que não provam nada**: uma só ronda, resultados descartados, asserções sob `if`,
   `allSettled` que passa se ambas as operações falharem (FIN-T22, FIN-T42, FIN-T60, FIN-T64, IMP-T19).
4. **Testes sem código de produção ou com asserção inalcançável**: IMP-T15, IMP-T09, IMP-T10, FIN-T40.
5. **Dinheiro afirmado com `Number` e `toBeCloseTo`** (FIN-T08 e vários baixos), contra a regra do
   projeto para cálculo monetário.
6. **Relógio real** em testes de datas (FIN-T21, FIN-T52, FIN-T62).
7. **Testes que fixam como esperado um comportamento reportado como defeito**: FIN-09, FIN-15,
   FIN-04, IMP-R05 e IMP-R07 têm testes que terão de mudar com a correção (ver secção 6).
8. **Quase toda a integração chama os serviços diretamente** (FIN-T65, IMP-T08 do dia 1): DTO,
   guards e papéis só têm cobertura HTTP parcial, e várias rotas não têm nenhuma (FIN-T23).

### Testes: achados de severidade média

| # | Achado | Severidade |
| --- | --- | --- |
| FIN-T08 | Dinheiro afirmado com `Number` e `toBeCloseTo` nos specs de relatórios | Médio |
| FIN-T09 | Os testes da projeção não conseguem apanhar o FIN-29 | Médio |
| FIN-T13 | `document-inbox-http.itest.ts`: asserções que não distinguem o guard do «não encontrado» | Médio |
| FIN-T14 | Sem testes de corrida nem de falha parcial na aprovação | Médio |
| FIN-T16 | Categorização sem teste negativo de isolamento em PostgreSQL ou HTTP | Médio |
| FIN-T20 | «Isolamento (I1)» por HTTP provado com ids que não existem em casa nenhuma | Médio |
| FIN-T21 | Testes ARREARS de `recurring-end-date` usam datas fixas no passado sem fixar o relógio | Médio |
| FIN-T22 | Corridas que deitam fora os resultados e só afirmam sob condição | Médio |
| FIN-T23 | Rotas de faturas, auditoria e cobranças sem caminho feliz por HTTP | Médio |
| FIN-T24 | Pares «operação contra o que a invalida» em falta nesta área | Médio |
| FIN-T25 | Três das sete frequências sem nenhum teste; dias 29 a 31 quase sem cobertura | Médio |
| FIN-T33 | Nenhum teste cobre o ciclo de vida dos alertas criados por `runChecks` | Médio |
| FIN-T39 | Teste de «movimentos ocultos» passa pela janela de datas, não pela visibilidade, e afirma o contrário do ADR-0050 | Médio |
| FIN-T40 | Reconciliação do relatório de benefícios é uma identidade que não consegue falhar; `otherIn` nunca é afirmado com valor | Médio |
| FIN-T42 | Testes de corrida que passam mesmo que ambas as operações falhem; recusas sem tipo | Médio |
| FIN-T46 | Zonas sem cobertura neste lote (lacunas, não defeitos demonstrados) | Médio no conjunto |
| FIN-T47 | Testes de «isolamento» do cursor (orçamentos e câmbios) passam mesmo que o filtro por household seja retirado | Médio |
| FIN-T49 | Teste de isolamento de `top-up-links` não consegue falhar pela razão que afirma | Médio |
| FIN-T50 | «Nada é escrito» no fim de série alheio é uma asserção vazia | Médio |
| FIN-T52 | Specs de pausar/reativar não fixam a fronteira «hoje» da regra D10 | Médio |
| FIN-T53 | `idempotency.spec.ts`: o mock ignora a consulta e a chave gravada nunca é verificada | Baixo/médio |
| FIN-T57 | `attachments-http.itest.ts`: faltam os casos que o invariante I10 nomeia e o isolamento por fatura | Baixo/médio |
| FIN-T60 | O teste de carga «numa única fatura» espalha as operações por três faturas | Médio |
| FIN-T62 | A evolução de saldos do dashboard depende do relógio real e o ramo «hoje» fica por testar | Médio |
| FIN-T63 | Correção de transações: só um dos motivos de recusa é testado; revisão e rota sem cobertura | Médio |
| FIN-T64 | Idempotência concorrente: uma só ronda, sem o caso «mesma chave, outro conteúdo» em paralelo | Médio |
| FIN-T65 | Os 18 ficheiros chamam os serviços diretamente: validação de entrada, guards e papéis ficam fora | Médio |
| FIN-T77 | Testes «I1» que usam um id inexistente: não conseguem falhar por quebra de isolamento | Médio |
| FIN-T78 | Testes HTTP cujo título promete mais do que o corpo faz | Médio (em conjunto) |
| FIN-T79 | Recusas de emparelhamento afirmadas só pela classe da exceção, com vários guardas a montante | Médio |
| FIN-T80 | `test/integration/http/app.ts` já divergiu de `main.ts` | Médio |
| FIN-T81 | `audit-round2.itest.ts`: asserções que quase não conseguem falhar, `Number` em dinheiro e datas aleatórias fora do intervalo da API | Médio |
| IMP-T09 | `csv-parser.spec.ts`: o teste de regressão do IMP-005 ao nível de `normalizeRows` não consegue falhar | Médio |
| IMP-T10 | `imports-file-readers.spec.ts`: três blocos não testam o defeito que o título nomeia | Médio |
| IMP-T11 | `import-preview.destinations.spec.ts`: o isolamento do movimento ligado é garantido pelo mock, não pela consulta | Médio |
| IMP-T13 | Lacunas de cobertura nas zonas críticas dos specs unitários | Médio (conjunto) |
| IMP-T15 | `import-encoding-and-description.itest.ts` não importa código de produção: quatro testes que não conseguem falhar | Médio |
| IMP-T16 | O substituto de `storage` desliga a releitura do original em 15 ficheiros; OFX e PDF nunca são relidos | Médio |
| IMP-T17 | `import-pdf.itest.ts`: duas recusas afirmadas sem olhar para a recusa; o PDF nunca chega ao livro | Médio |
| IMP-T19 | Corridas com uma só ronda, recusas sem tipo e um resultado ignorado | Médio-baixo |
| IMP-T20 | Testes de isolamento que não conseguem falhar pela razão que anunciam; lacunas por identificador | Médio-baixo |
| IMP-T21 | Limites e ramos críticos sem nenhum teste | Médio |

---

## 1. Finanças

### 1.1 Código

### FIN-29 — A projeção nunca mostra o que foi pago: `realized` é sempre zero e as linhas pagas saem de `planned`, `incoming` e `outgoing`
<!-- lote 02, identificador provisório L02-01 -->
- **Área:** finanças (calendário). **Severidade:** alto. **Estado:** confirmado (leitura de ponta a ponta: controller → `projection` → `events` → `projectionRows`/`monthlyTotals`; ecrã `apps/web/src/modules/finance/pages/CalendarPage.tsx:706-727` mostra a coluna).
- **Onde:** `apps/api/src/modules/finance/calendar/calendar.service.ts:96-97,119-127`; `apps/api/src/modules/finance/calendar/events.ts:79-85,201-202,227-229,279-280`.
- **O quê:** `events()` aplica `withTerminalStatusFlags` a todas as linhas antes de devolver, e essa função põe `countsInTotal: false` em tudo o que está `PAID`:
  ```ts
  // events.ts:79-82
  if (e.status === 'PAID' || e.status === 'CANCELLED') {
    return { ...e, countsInTotal: false, outstanding: '0.000000' };
  }
  ```
  `projection()` passa essas mesmas linhas a `projectionRows` e a `monthlyTotals`, que começam por descartar o que não conta no total:
  ```ts
  // events.ts:201      if (e.direction !== 'OUT' || !e.countsInTotal || !e.currency) continue;
  // events.ts:228-229  if (e.status === 'PAID') { if (e.amount !== null) entry.realized = entry.realized.plus(e.amount); }
  // events.ts:279      if (!e.countsInTotal || !e.currency) continue;
  ```
  O ramo `status === 'PAID'` de `projectionRows` é, pelo caminho real, inalcançável.
- **Cenário:** fatura de 750 EUR com vencimento a 15/01 e salário recorrente de 2000 EUR a 25/01. Antes de pagar: `planned 750`, `committed 750`, `realized 0`; `totals`: `incoming 2000`, `outgoing 750`, `net 1250`. Depois de ligar o débito que paga a fatura e de casar o salário: a linha do mês deixa de existir em `rows` (ou fica com `planned 0`, `realized 0`) e `totals` passa a `incoming 0`, `outgoing 0`, `net 0`. O esperado, pela documentação dos campos (`events.ts:181-186,264-273`), era `planned 750`, `realized 750`, `incoming 2000`, `outgoing 750`.
- **Porque importa:** a coluna «Realizado» do ecrã nunca tem valor, o «Planeado» de um mês encolhe à medida que se paga e o saldo previsto do mês corrente muda com cada pagamento. São números de dinheiro errados no ecrã, com a suite verde. O próprio ADR-0033 (linhas 79-80) avisa que um consumidor de `countsInTotal` tem de ler `status` para saber se está pago; o consumidor interno não o faz.
- **Também:** mesmo depois de corrigido, uma linha `PARTIALLY_PAID` soma o total a `planned` e só o que falta a `committed`; a parte paga não entra em `realized` (`events.ts:227-234`). Fatura de 100 com 40 pagos: `planned 100`, `committed 60`, `realized 0`.
- **Recomendação:** `projectionRows` e `monthlyTotals` devem decidir por `status` e pela razão original de exclusão (linha dentro de outra, paga com benefício), não pelo `countsInTotal` já normalizado. Por exemplo, calcular a projeção sobre as linhas antes de `withTerminalStatusFlags`, ou guardar a razão de exclusão num campo próprio. `realized` deve somar `amount − outstanding` de todas as linhas. Teste de regressão por integração com uma fatura paga e um salário casado (ver FIN-T09).
- **Verificação da sessão principal:** confirmado. Reli `calendar.service.ts:96-127` e `events.ts:79-85, 198-300`: `events()` aplica `withTerminalStatusFlags` (que põe `countsInTotal: false` em tudo o que está `PAID`) antes de `projection()` entregar as linhas a `projectionRows` e `monthlyTotals`, e ambas descartam `!e.countsInTotal` antes de olharem ao estado. O ramo `e.status === 'PAID'` é inalcançável por este caminho. Não foi executado.

### FIN-30 — Aprovar um documento da pilha não é atómico: fica despesa lançada com o documento rejeitado ou pendente
<!-- lote 01, identificador provisório L01-01 -->
- **Área:** finanças (caixa de documentos). **Severidade:** alto. **Estado:** confirmado (leitura).
- **Onde:** `apps/api/src/modules/finance/documents/document-inbox.service.ts:118-167` (e `reject`, 170-188).
- **O quê:** `approve` faz quatro passos em ligações separadas, sem transação nem bloqueio: lê o item `PENDING`, chama `transactions.createExpense` (transação própria), depois `updateMany` para `IMPORTED`, depois grava a auditoria. O próprio código admite o resultado:
  ```ts
  const moved = await this.prisma.documentInboxItem.updateMany({ where: { id, householdId, status: 'PENDING' }, data: { status: 'IMPORTED' } });
  if (moved.count === 0) {
    // A despesa já existe (criada acima). Não se reverte em silêncio: o conflito é devolvido.
    throw new ConflictException({ messageCode: 'DOCUMENT_STATE_CHANGED_DURING_IMPORT' });
  }
  ```
- **Cenários:**
  1. Aprovar e rejeitar o mesmo documento em simultâneo (dois separadores, dois membros): `approve` lê `PENDING`, `reject` passa a `REJECTED`, `approve` cria a despesa e responde 409. Resultado: despesa no livro, documento «rejeitado», e nenhum evento `document_inbox.imported` a ligá-los.
  2. Falha entre `createExpense` e `updateMany` (queda da API ou da ligação): despesa lançada, item ainda `PENDING`. Se o utilizador repetir com outra conta ou categoria, a chave `inbox-<id>` já existe com outro conteúdo e a repetição é recusada; se rejeitar, cai no cenário 1.
  3. Falha depois do `updateMany` e antes da auditoria: item `IMPORTED` sem evento, e a ligação ao movimento (que só existe em `correlationId` da auditoria) perde-se. O mesmo vale para `reject` (estado muda, auditoria noutra ligação).
- **Porque importa:** é uma escrita de dinheiro; o Standard §3.3 exige validar e escrever na mesma transação, com bloqueio ou escrita condicional. A chave de idempotência protege contra duplicar a despesa, não contra a despesa órfã.
- **Recomendação:** uma única transação: `updateMany PENDING→IMPORTED` primeiro (escrita condicional, aborta com 404/409 se `count = 0`), depois a despesa com o mesmo `tx` (já existe `createExpenseInTx`, hoje privado), depois a auditoria. `reject` igual: estado e auditoria na mesma transação.
- **Verificação da sessão principal:** confirmado. Reli `document-inbox.service.ts:118-167`: `createExpense` confirma a sua própria transação antes do `updateMany` que muda o estado do documento; não há transação comum. Nuance: uma falha a meio seguida de **nova aprovação** recupera (a chave `inbox-<id>` devolve a mesma despesa e o documento passa a `IMPORTED`); o estado errado fica quando, depois da falha ou em paralelo, o documento é **rejeitado**. A severidade «alto» mantém-se por ficar uma despesa lançada que o ecrã diz não existir; a janela exige uma falha entre as duas escritas ou duas ações concorrentes sobre o mesmo documento.

### FIN-31 — Cancelar uma transferência emparelhada deixa os dois originais cancelados e sem forma de os repor
<!-- lote 11, identificador provisório L11-01 -->
- **Área:** finanças. **Severidade:** médio. **Estado:** confirmado (por leitura).
- **Onde:** `apps/api/src/modules/finance/transactions/transactions.service.ts:1207-1301` (`cancel`/`cancelInTx`), `apps/api/src/modules/finance/transfers/transfer-pairing.service.ts:472-474`, `apps/api/src/modules/finance/transactions/transactions.controller.ts:283-293`.
- **O quê:** `transferPair` só é lido/escrito em `transfer-pairing.service.ts` (linhas 417, 456, 523). `cancelInTx` não sabe que o movimento é a transferência de um par. E `unpair` recusa uma transferência já cancelada:
  ```ts
  if (transfer.kind !== 'TRANSFER' || transfer.status === 'CANCELLED') {
    throw new BadRequestException({ messageCode: 'TRANSFER_UNPAIR_NOT_SUPPORTED' });
  }
  ```
- **Cenário:** débito de 200 na conta A e crédito de 200 na conta B (linhas importadas) são emparelhados. A pessoa percebe o engano e usa «cancelar» (`DELETE /finance/transactions/:id`) na transferência em vez de «desfazer par». Resultado: transferência cancelada, originais continuam `CANCELLED`, o par fica com `reversedAt = null`, `unpair` passa a responder 400 para sempre. Os saldos de A e B deixam de bater com o banco (+200 / −200) e não existe rota para reativar os originais; a única saída é reimportar ou relançar à mão (as linhas importadas ficaram ligadas à transferência cancelada, por isso deixam de «estar de pé»).
- **Recomendação:** em `cancelInTx`, recusar o cancelamento de um movimento que seja `transferTransactionId` de um par ativo (com código próprio a apontar para «desfazer par»), ou fazer o cancelamento seguir o caminho de `unpair`. Teste de regressão: emparelhar, cancelar a transferência, exigir recusa ou reposição.
- **Verificação da sessão principal:** confirmado por leitura. `transactions.service.ts` não tem nenhuma referência a `transferPair`, e `unpair` recusa com `TRANSFER_UNPAIR_NOT_SUPPORTED` quando `transfer.status === 'CANCELLED'` (`transfer-pairing.service.ts:472-474`).

### FIN-32 — `unpair` não repõe a ligação à cobrança prevista; o guarda de `expectedChargeId` é código morto
<!-- lote 11, identificador provisório L11-02 -->
- **Área:** finanças. **Severidade:** médio. **Estado:** confirmado (por leitura).
- **Onde:** `transfer-pairing.service.ts:475-479` e `489-517`; `apps/api/src/modules/finance/recurring/charge-alerts.ts:25-41`; `transfer-pairing.service.ts:263-292` (`pair` não olha para `expectedChargeId`).
- **O quê:** `pair` cancela os originais com `cancelInTx`, que chama `releaseCharge`: este põe `expectedChargeId = null` no movimento e devolve a cobrança a `EXPECTED`. Quando `unpair` corre, lê os originais *depois* disso, pelo que `t.expectedChargeId` é sempre null e o guarda nunca dispara. `restore` só repõe `status` (lido de `previousState.status`); o `expectedChargeId` que está no mesmo snapshot é ignorado. O mesmo para os alertas fechados por `closeDebitAlerts`.
- **Cenário:** despesa «Renda» casada com a cobrança prevista de novembro (cobrança `MATCHED`) é emparelhada por engano com uma receita → cobrança volta a `EXPECTED` (certo enquanto cancelada). `unpair` → despesa volta a `CLEARED`, mas a cobrança fica `EXPECTED`: o painel/calendário mostra a renda por pagar, com o dinheiro já saído. O comentário da função promete «repõe os originais no estado que tinham antes do par».
- **Recomendação:** ou `pair` recusa originais com `expectedChargeId` (coerente com a «fase 1»), ou `restore` repõe a ligação a partir do snapshot, na mesma transação. Remover o guarda morto ou movê-lo para o snapshot. Falta teste (nenhum cobre par+cobrança).
- **Verificação da sessão principal:** confirmado por leitura. `releaseCharge` (`charge-alerts.ts:25-41`) anula `expectedChargeId` no cancelamento feito pelo emparelhamento, pelo que o guard de `unpair` sobre `t.expectedChargeId` nunca dispara e `restore` só repõe `status`.

### FIN-33 — Uma ocorrência movida sobrevive ao fim da série; uma ocorrência paga depois do novo fim desaparece
<!-- lote 02, identificador provisório L02-02 -->
- **Área:** finanças (calendário). **Severidade:** médio. **Estado:** confirmado por leitura.
- **Onde:** `apps/api/src/modules/finance/calendar/calendar.service.ts:531-541` (leitura), `:657-664,688` (`updateManual`), `:740-742` (`endSeries`).
- **O quê:** em `manual()`, as datas nominais vêm de `occurrences({ until: e.endDate })` e depois acrescenta-se, sem olhar a `endDate` nem a `startDate`, a data nominal de qualquer exceção com `movedTo` dentro da janela (`:535-537`). `endSeries` e `updateManual` com `endDate` não tocam nas exceções; `updateManual` só recusa mudanças de `startDate`/`frequency` quando há exceções (`:662`), não de `endDate`.
- **Cenário 1:** série mensal ao dia 1; o utilizador move a ocorrência de março de 2027 para 5/03; em janeiro termina a série (`POST …/end-series`). O calendário de março continua a mostrar a linha a 5/03, a contar no total e nos alertas, embora o método prometa «no occurrence after today remains» (`:723-724`).
- **Cenário 2:** série anual com a ocorrência de 2028 marcada `PAID`; `PATCH` com `endDate` em 2027. A ocorrência paga deixa de aparecer (não tem `movedTo`), mas a exceção continua na base e `deleteManual` recusa apagar o evento com `CALENDAR_EVENT_HAS_PAID_OCCURRENCES` por causa de uma linha que o utilizador já não vê.
- **Recomendação:** ao encurtar ou terminar a série, decidir explicitamente o destino das exceções com data nominal posterior ao novo fim (recusar, ou remover as não pagas na mesma transação, com auditoria); na leitura, não acrescentar datas nominais fora de `[startDate, endDate]` salvo se estiverem marcadas.

### FIN-34 — Repor uma ocorrência «em aberto» deixa uma exceção vazia que bloqueia para sempre a alteração da série
<!-- lote 02, identificador provisório L02-03 -->
- **Área:** finanças (calendário). **Severidade:** médio. **Estado:** confirmado por leitura.
- **Onde:** `apps/api/src/modules/finance/calendar/calendar.service.ts:782-788` e `:662-664`; `calendar.controller.ts:72-77`.
- **O quê:** `setOccurrence` faz sempre `upsert`, também quando o resultado é `status: null` e `movedTo: null`. `updateManual` recusa mudar `startDate` ou `frequency` enquanto `current.overrides.length > 0`. Não existe caminho que apague uma exceção, a não ser apagar o evento.
- **Cenário:** o utilizador marca por engano a ocorrência de junho como paga e desfaz (`PUT …/occurrences/2027-06-30` com `{ "status": null }`). Meses depois tenta mudar a periodicidade: 400 `CALENDAR_EVENT_HAS_OVERRIDES`, sem nenhuma marca visível que o explique nem forma de a retirar. O mesmo acontece com um `PUT` de corpo vazio `{}`, que cria uma exceção vazia e uma linha de auditoria «open».
- **Recomendação:** quando o estado final é `null`/`null`, apagar a exceção (ou não a criar); em `updateManual`, contar só exceções com `status` ou `movedTo`. Acrescentar o caso ao teste 7 de `calendar.itest.ts`.

### FIN-35 — A exportação de movimentos escreve montantes com formatos diferentes na mesma coluna, e os testes unitários escondem-no
<!-- lote 02, identificador provisório L02-04 -->
- **Área:** finanças (relatórios) e testes. **Severidade:** médio. **Estado:** confirmado por leitura (o formato real está afirmado em `apps/api/test/integration/transfer-rows.itest.ts:103-104`: `'-500'`, `'2.5'`).
- **Onde:** `apps/api/src/modules/finance/reports/export-csv.ts:116` contra `:132,135,137`; `reports.service.ts:180` (fora do lote); `export-csv.spec.ts:43-44,59-60,132,146-151`; `reports.spec.ts:305,330`.
- **O quê:** as linhas normais usam `p.amount.toString()` de um `Prisma.Decimal`, que devolve `-40` ou `2.5`; o ramo de pagamento misto usa `toMoneyString(...)`, que devolve `-65.000000`; o CSV anual usa sempre seis casas. Os testes unitários simulam `amount: { toString: () => '-40.000000' }` e afirmam `-40.000000` com o título «keeps amounts as exact strings», formato que a base nunca produz por este caminho.
- **Cenário:** exportação simples de um mês com uma compra de 40 EUR e uma compra mista de 65 EUR: a coluna `amount` traz `-40` e `-65.000000`.
- **Porque importa:** quem consome o ficheiro (folha de cálculo, reimportação, comparação entre exportações) recebe dois formatos; os testes dão uma garantia que não existe.
- **Recomendação:** formatar todos os montantes exportados com `toMoneyString` (como o calendário faz com `money()`), e usar `Prisma.Decimal` verdadeiros nos specs.

### FIN-36 — `yearTotals` soma montantes de moedas diferentes
<!-- lote 03, identificador provisório L03-01 -->
- **Área:** finanças (faturas). **Severidade:** médio. **Estado:** confirmado.
- **Onde:** `apps/api/src/modules/finance/bills/consumption-series.ts:146-180` (chave em 150, soma em 166); chamador `apps/api/src/modules/finance/bills/bills.service.ts:340-360`.
- **O quê:** os totais por ano agrupam por `${year}|${unit}`. A moeda não entra na chave e `YearTotal` nem tem campo `currency`. `consumptionSeries` lê todas as faturas do fornecedor (`where: { householdId, providerId, totalAmount: { gte: 0 } }`) sem filtrar nem agrupar por moeda.
  ```ts
  const key = `${year}|${row.unit ?? ''}`;
  ...
  group.amountSum = add(group.amountSum, row.totalAmount).toString();
  ```
- **Cenário:** fornecedor com uma fatura sem contrato de 80,00 EUR e outra de 400,00 BRL em 2026, ambas em `kWh` (a moeda de uma fatura sem contrato é livre: `bills.service.ts:207-219` só a compara com a do contrato quando há contrato). `GET finance/bills/consumption/:providerId` devolve `years: [{ year: 2026, unit: 'kWh', amount: '480.000000' }]`, sem moeda.
- **Porque importa:** viola a regra do Standard §3.2 («EUR e BRL nunca se somam sem taxa explícita»). `compareDaily` já recusa moedas diferentes (linha 112); os totais anuais não.
- **Recomendação:** incluir a moeda na chave e no `YearTotal`; teste com duas moedas no mesmo ano (o spec só cobre unidades diferentes).

### FIN-37 — Montantes do contrato aceitam mais casas do que a moeda (decisão D8 não aplicada)
<!-- lote 03, identificador provisório L03-02 -->
- **Área:** finanças (contratos). **Severidade:** médio. **Estado:** confirmado.
- **Onde:** `apps/api/src/modules/finance/contracts/contracts.controller.ts:17,23,28,29,50,55,56`; `apps/api/src/modules/finance/contracts/contracts.service.ts:219,224,225,277-287`.
- **O quê:** `contractedAmount`, `discountAmount` e `toleranceAmount` só passam pelo regex `MONEY` (`^\d{1,14}(\.\d{1,6})?$`) e por `toMoneyString`. O serviço nunca chama `assertCurrencyPrecision`, ao contrário de `bills.service.ts:198-199`, `contract-audit.service.ts:152` e `bill-adjustments.service.ts:50`. A regra está escrita em `apps/api/src/shared/money-input.ts:4-16` (D8: um montante introduzido por uma pessoa nunca tem mais casas do que a moeda).
- **Cenário:** `POST finance/contracts` com `currency: 'EUR'`, `contractedAmount: '39.999'` é aceite e guardado como `39.999000`. As faturas são obrigadas a 2 casas, por isso nenhuma fatura pode igualar o contratado: com tolerância 0, toda a fatura de 40,00 gera `CONTRACT_MISMATCH` de 0,001, mostrado como «diferença de 0,00 EUR». O mesmo com JPY e `contractedAmount: '1500.5'`.
- **Porque importa:** desvio a uma decisão registada e alertas falsos permanentes com um texto que não explica a causa.
- **Recomendação:** `assertCurrencyPrecision` nos três campos, em `create` e em `update` (com a moeda resultante e o valor guardado como `exact`).

### FIN-38 — Ligar/desligar pagamento: a reauditoria depois do commit não é apanhada
<!-- lote 03, identificador provisório L03-03 -->
- **Área:** finanças (contratos). **Severidade:** médio. **Estado:** confirmado.
- **Onde:** `apps/api/src/modules/finance/contracts/contracts.controller.ts:162-166` e `168-178`.
- **O quê:** `linkPayment`/`unlinkPayment` fazem commit e só depois corre `auditBill(…, true)` noutra transação, sem `catch`. No controlador vizinho a mesma sequência está protegida (`bills.controller.ts:139-144`: «The decision is saved either way; a failed re-audit is only logged»).
  ```ts
  const result = await this.audit.unlinkPayment(householdId, id, transactionId, auth.userId);
  await this.audit.auditBill(householdId, id, true);
  return result;
  ```
- **Cenário:** `DELETE finance/bills/:id/payments/:transactionId`; a ligação é apagada e auditada; `auditBill` falha (timeout da transação, perda de ligação, espera de bloqueio). O cliente recebe 500. Ao repetir recebe 404 `CONTRACT_DEBIT_NOT_LINKED`, embora a operação tenha tido efeito, e os alertas da fatura ficam por reavaliar até à próxima verificação. No `POST` a repetição é benigna só quando `amount` é igual ou omitido (linha 147 do serviço).
- **Porque importa:** resposta de erro para uma escrita que foi confirmada; comportamento diferente entre dois controladores do mesmo recurso.
- **Recomendação:** o mesmo padrão de `BillsController.reaudit` (registar e responder com o resultado), ou um único método partilhado. Falta teste unitário destes dois caminhos.
- **Nota de consolidação:** L04-15 (lote 04) descreve o mesmo defeito a partir dos testes.

### FIN-39 — Alertas «Por categorizar» nunca fecham sozinhos e renascem depois de dispensados
<!-- lote 05, identificador provisório L05-01 -->
- **Área:** finanças. **Severidade:** médio. **Estado:** confirmado.
- **Onde:** `fin/inbox/inbox.controller.ts:411-464` (`flagUncategorized`), `:177-205` (`resolve`).
- **O quê:** a deduplicação só conta itens `OPEN`/`SNOOZED` (`:430-442`). Um item `RESOLVED` ou `DISMISSED` não conta, por isso a verificação seguinte cria outro para a mesma transação enquanto ela não tiver categoria. No sentido inverso, nenhum código fecha o item quando a transação é categorizada ou cancelada: `'UNCATEGORIZED'` só aparece neste ficheiro, e os fechos automáticos existentes (`recurring/charge-alerts.ts`, `contracts/debit-alerts.ts`) só tratam cobranças e divergências.
- **Cenário:** (a) o utilizador carrega em «Verificar», dispensa «Por categorizar: X» e volta a carregar em «Verificar» → o alerta reaparece, com novo `id`. (b) Categoriza X no ecrã de movimentos → o alerta continua aberto com o título «Por categorizar: X» até ser resolvido à mão; o título é também uma cópia da descrição no momento da criação.
- **Porque importa:** contraria a «regra vinculativa» escrita no próprio ficheiro (`:25-29`, fadiga de alertas). Dispensar não tem efeito duradouro e a fila enche-se de itens já tratados (até 200 por verificação).
- **Recomendação:** contar também itens `DISMISSED` na deduplicação (decisão do utilizador), fechar o item na mesma transação que atribui categoria ou cancela o movimento, e cobrir os dois casos com teste (ver FIN-T33).
- **Nota:** para `BENEFIT_VALIDITY` o reaparecimento depois de resolver está coberto pelo ADR-0039 §5; ver «Contestação de ADR». Também não fecha sozinho quando o saldo é gasto ou a data passa (`:361-404`), e guarda o montante do dia em que foi criado.

### FIN-40 — Validade do saldo: dinheiro que não vem de carregamentos é gasto primeiro, ao contrário do ADR-0039 §3
<!-- lote 05, identificador provisório L05-02 -->
- **Área:** finanças. **Severidade:** médio. **Estado:** confirmado por leitura (não executado).
- **Onde:** `fin/benefit-cards/benefit-expiry.ts:153-166` (`validityOfBalance`), chamado em `fin/benefit-cards/benefit-cards.service.ts:255-266`.
- **O quê:** o consumo é calculado como `carregamentos − saldo`. Saldo inicial, transferências do banco (ADR-0017 §6) e estornos aumentam o saldo sem serem carregamentos, por isso abatem ao consumo. Na prática as compras gastam primeiro o dinheiro sem validade e só depois o datado. O ADR-0039 §3 decide o contrário: «as parcelas sem validade gastam-se por último».
- **Cenário:** saldo inicial 100 (sem validade), carregamento de 50 válido até 2027-01-10, compras de 100. Saldo 50. Código: `current (50) >= loadTotal (50)` → consumo 0 → mostra 50 a expirar em 10/01 e cria alerta. Pela regra do ADR: as compras gastam primeiro os 50 datados → sobram 50 sem validade, nada a expirar.
- **Porque importa:** o ecrã e a caixa de entrada mostram montantes «a expirar» que a regra decidida diz já estarem gastos (alerta falso). O erro é sempre no sentido de alertar a mais, nunca a menos.
- **Recomendação:** tratar o saldo não proveniente de carregamentos como parcela sem validade **antes** de calcular o consumo (consumo = total das parcelas − saldo), ou corrigir o ADR para descrever o que o código faz. `benefit-expiry.spec.ts` não tem nenhum caso com dinheiro sem validade e compras (FIN-T38).

### FIN-41 — O seed apaga todos os households de que a conta de demonstração é membro, e a única guarda é `NODE_ENV`
<!-- lote 08, identificador provisório L08-01 -->
- **Área:** finanças (seed) · **Severidade:** médio · **Estado:** confirmado (leitura de `seed.ts` de ponta a ponta; `deploy/Dockerfile.api:47` e `deploy/compose.prod.yaml:55` definem `NODE_ENV=production`)
- **Onde:** `apps/api/prisma/seed.ts:68-70` (guarda), `:74-118` (limpeza)
- **O quê:** a limpeza percorre `existing.memberships` e, para cada `householdId`, apaga transações, contas, cartões, faturas, orçamentos, auditoria e o próprio household. Não se restringe ao household que o seed criou («Casa de Demonstração»): qualquer household onde `demo@home-erp.local` tenha sido aceite como membro é destruído. A única proteção contra a base errada é `process.env.NODE_ENV === 'production'`; não há verificação do alvo (anfitrião, nome da base), ao contrário do `assertDisposableDatabaseUrl` dos testes.
- **Cenário:** (a) em desenvolvimento, convida-se a conta demo para um segundo household de ensaio → o `pnpm db:seed` seguinte apaga esse household inteiro, incluindo o trilho de auditoria; (b) `pnpm db:seed` corrido no Mac com `DATABASE_URL` a apontar para outra base (cópia restaurada, túnel) e `NODE_ENV` por definir → é criada uma conta OWNER com palavra-passe pública (`seed.ts:22`, impressa em `:685`) e, numa base sem outros utilizadores, essa conta fica administradora da instância (`:59-62`).
- **Porque importa:** o AGENTS.md exige confirmar o alvo antes de operações destrutivas; aqui a confirmação é uma variável de ambiente que só existe na imagem de produção.
- **Recomendação:** apagar apenas households criados pelo seed (por exemplo, aqueles em que a conta demo é o único membro e o nome é o do seed) e recusar correr se o anfitrião da `DATABASE_URL` não for de loopback/serviço Compose de desenvolvimento, reutilizando a lógica de `test/integration/database-guard.ts`.
- **Verificação da sessão principal:** confirmado por leitura de `seed.ts:66-118`: o ciclo percorre `existing.memberships` e apaga os dados de cada agregado, incluindo `auditEvent` e o próprio `household`; a única guarda é `NODE_ENV === 'production'`.

### FIN-42 — QR com campo D, E, G ou H demasiado longo passa a validação e dá 500
<!-- lote 01, identificador provisório L01-02 -->
- **Área:** finanças (QR fiscal). **Severidade:** médio. **Estado:** confirmado (leitura; não executado).
- **Onde:** `apps/api/src/modules/finance/documents/qr-fiscal.ts:74-83`; colunas em `apps/api/prisma/migrations/20261217100000_document_inbox/migration.sql:13-17`; filtro em `apps/api/src/platform/http/problem-details.filter.ts` (ramo `default` do Prisma).
- **O quê:** o leitor só valida A, B, F, N, O, Q e R. `documentType` é `VARCHAR(4)`, `documentStatus` `CHAR(1)`, `documentNumber` `VARCHAR(60)`, `atcud` `VARCHAR(100)`, e nenhum tem verificação de comprimento. O DTO aceita até 2000 caracteres.
- **Cenário:** `...*D:FATURA*...` (ou `E:NN`, ou `G:` com 61+ caracteres) → `parseQrFiscal` devolve `ok` → `documentInboxItem.create` falha com P2000 → `submitQr` só trata P2002 → o filtro responde 500 `INTERNAL_ERROR`. A rota é a única que uma credencial de IA pode escrever, logo é a mais exposta a lixo (ADR-0038 aceita lixo na pilha, não 500).
- **Porque importa:** Standard §3.4, «entradas inválidas dão 400, nunca 500».
- **Recomendação:** validar no leitor o comprimento (e, de preferência, o domínio: tipos de documento e estados da especificação) de D, E, G e H; teste por campo. O estouro de N/O (`numeric(20,6)`) já cai no 400 `NUMERIC_OVERFLOW` do filtro, mas um limite de dígitos no `MONEY` seria mais claro.

### FIN-43 — Qualquer documento aprovado vira despesa: notas de crédito, documentos anulados e totais negativos incluídos
<!-- lote 01, identificador provisório L01-03 -->
- **Área:** finanças (caixa de documentos). **Severidade:** médio. **Estado:** confirmado no código para o sinal; plausível quanto à regra de negócio pretendida (não está escrita no ADR-0037/0038).
- **Onde:** `qr-fiscal.ts:37` (`MONEY = /^-?\d+\.\d{2}$/`), `document-inbox.service.ts:129-142`; `transactions.service.ts:64-125` e `ledger.service.ts:233` (só recusam zero).
- **O quê:** `approve` não olha para `documentType` nem para `documentStatus`, e passa `grossTotal` diretamente a `createExpense`. O serviço de despesas não valida o sinal (quem o faz é o regex do DTO HTTP, que aqui é contornado).
- **Cenários:** (a) `E:A` (documento anulado) → aprovado → despesa real. (b) `D:NC` (nota de crédito) com total positivo → lançada como despesa em vez de devolução. (c) `O:-123.00` → `amount: '-123'` → transação `EXPENSE` com +123 na conta e −123 na categoria: uma «despesa» que aumenta o saldo.
- **Recomendação:** recusar sinal negativo no leitor (ou em `createExpense`, que deve defender-se sozinho), e decidir com o proprietário o que fazer a NC e a documentos anulados (bloquear a aprovação ou avisar). Mostrar o estado no ecrã de revisão não chega: a regra tem de estar no servidor.

### FIN-44 — Erros do QR e das regras de ativo saem sem `messageCode`; os do QR são agrupados pela primeira palavra; avisos guardados já traduzidos
<!-- lote 01, identificador provisório L01-04 -->
- **Área:** finanças/investimentos (contrato de erros, ADR-0036). **Severidade:** médio. **Estado:** confirmado (leitura).
- **Onde:** `document-inbox.service.ts:33` (`throw new BadRequestException(parsed.errors)`), `qr-fiscal.ts:15,59-88`, `investments/assets.service.ts:53,97,172-174`; `problem-details.filter.ts` (`Array.isArray(b.message)` → `groupValidationMessages`).
- **O quê:**
  - QR: a exceção leva um array de frases. O filtro trata qualquer `message` em array como saída do `ValidationPipe` e, sem `fields`, agrupa por `message.split(' ')[0]`. Resposta: `messageCode: VALIDATION_FAILED` e `errors: { "Falta": [...], "NIF": [...], "Data": [...] }`. É exatamente o defeito descrito no contexto do ADR-0036 («o filtro adivinhava o campo a partir da primeira palavra»).
  - Investimentos: `issueText` junta as frases e lança `BadRequestException(string)`; os códigos (`INVESTMENT_CODE_FORMAT`, …) existem em `asset-rules.ts` mas são deitados fora antes da resposta.
  - `warnings` do QR (`QR_NO_TAX_FIELDS`) é guardado na base como frase na língua da instalação naquele momento (`document_inbox_items.warnings`), e o ecrã mostra-a tal e qual; mudar a língua (ADR-0048) não a muda.
- **Porque importa:** ADR-0036 ponto 3 e adenda («um erro de domínio lança só `{ messageCode, messageParams? }`»; clientes e MCP consomem códigos, não frases). O cliente de IA que submete QR é precisamente um consumidor de códigos.
- **Recomendação:** o leitor devolve `{ code, params }[]`; a exceção leva um `messageCode` (p.ex. `QR_INVALID`) e a lista de códigos num campo próprio; guardar códigos em `warnings`. Em investimentos, lançar o primeiro código (ou um código agregador com a lista).

### FIN-45 — Regras de categorização com a mesma prioridade são aplicadas por ordem indefinida
<!-- lote 01, identificador provisório L01-08 -->
- **Área:** finanças (categorização). **Severidade:** médio. **Estado:** confirmado (leitura).
- **Onde:** `categorization.service.ts:54` (prioridade por omissão 100), `rule-matcher.ts:31-34`; consumidores `imports/import-preview.ts:95-99` e `transactions/transactions.service.ts:1559-1563` (`orderBy: { priority: 'asc' }`, sem desempate). A listagem (`categorization.service.ts:25`) ordena por `priority, createdAt`.
- **Cenário:** regras «super» → Mercearia e «supermercado x» → Outra, ambas com prioridade 100 (o valor por omissão, logo o caso normal). «SUPERMERCADO X» corresponde às duas; a que ganha depende da ordem física devolvida pelo PostgreSQL, que muda quando uma linha é atualizada. A sugestão de categoria na importação pode mudar sem ninguém tocar nas regras, e não coincide necessariamente com a ordem que o ecrã mostra.
- **Porque importa:** o motor declara-se determinístico («as mesmas regras dão sempre a mesma categoria»).
- **Recomendação:** `orderBy: [{ priority: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }]` nos três sítios (idealmente uma função única no módulo de categorização) e um teste com empate.

### FIN-46 — `logFailure` regista `error.message`, que nos erros do Prisma pode conter valores
<!-- lote 01, identificador provisório L01-12 -->
- **Área:** partilhado (logs, I6). **Severidade:** médio. **Estado:** plausível (falta confirmar com um erro real do Prisma em cada chamador).
- **Onde:** `apps/api/src/shared/log-failure.ts:8-12`; chamadores em `transactions.controller.ts:247,278,292`, `refunds.controller.ts:62`, `benefit-cards.controller.ts:221`, `imports.service.ts:316,449,465`, `imports.controller.ts:146`.
- **O quê:** o comentário afirma que só o objeto de erro leva parâmetros e linhas, e que a mensagem é segura. As mensagens de `PrismaClientValidationError` e de `PrismaClientKnownRequestError` incluem a invocação e podem incluir argumentos. O projeto já o reconhece noutro sítio: o filtro HTTP usa `loggableError` «sem o texto dos erros do Prisma». `logFailure` não o usa, e todos os chamadores envolvem consultas Prisma.
- **Recomendação:** `logFailure` passar por `loggableError` (ou registar só classe e código); corrigir o comentário; o teste atual só cobre `Error` simples e um objeto.

### FIN-47 — As três leituras de saldo usam três regras para `openingBalanceDate`, cada uma cimentada pelo seu teste
<!-- lote 10, identificador provisório L10-06 -->
- **Área:** finanças e testes. **Severidade:** média. **Estado:** confirmado. Alarga o FIN-09 (não o repete).
- **Onde:** `fin/accounts/accounts.service.ts:100-101` (saldo inicial conta sempre);
  `fin/dashboard/dashboard.controller.ts:117` (conta só entra se `openingBalanceDate <= corte`);
  `fin/reports/reports.service.ts:259-261` (entra se tiver movimentos **ou** a data já tiver passado).
  Testes: `it/accounts-current-balance.itest.ts:176-195` («kept as entered (current behaviour; the
  date is not yet decided as a rule)»), `it/dashboard-balance-trend.itest.ts:38-69` («only from
  the opening date»), `it/dashboard-reports-bills.itest.ts:112-127`.
- **Cenário:** conta com abertura a 20/11 e saldo inicial 5000; um movimento de −100 datado de
  10/10 (o livro não impede datas anteriores à abertura; uma importação retroativa faz isto).
  Outubro: relatório de saldos = 4900 (tem movimentos, logo conta tudo); evolução do dashboard =
  conta omitida (nem os −100 aparecem); lista de contas = 4900. Dois ecrãs sobre o mesmo mês
  mostram valores diferentes.
- **Porque importa:** os testes fixam os três comportamentos em separado e nenhum cobre o caso
  em que divergem. O próprio teste da lista diz que a regra não está decidida. Quem corrigir o
  FIN-09 parte o teste do dashboard, que afirma o comportamento como desejado.
- **Recomendação:** o proprietário decide a regra; uma função única; um teste que compare as três
  leituras no mesmo cenário (incluindo movimento anterior à abertura).

### FIN-48 — Leitura de anexos sem filtro de household próprio e fora do serviço dono da tabela
<!-- lote 05, identificador provisório L05-03 -->
- **Área:** finanças (isolamento). **Severidade:** baixo a médio (defesa em profundidade). **Estado:** confirmado.
- **Onde:** `fin/inbox/divergence-context.ts:130-137`.
- **O quê:** `prisma.attachment.findMany` filtra só por `billId`/`transactionId`. O isolamento depende de esses ids terem sido resolvidos antes com `householdId` (`:127-129`). `Attachment` está no esquema `core` e o único outro utilizador é `src/platform/attachments/attachments.service.ts`: o módulo de finanças lê a tabela diretamente. `FileObject` tem `householdId`, portanto o filtro direto `file: { householdId }` está disponível.
- **Porque importa:** I1 pede filtro por household em cada consulta a dados privados; aqui é indireto (mesmo padrão de IMP-R15). O próprio teste reconhece-o: `divergence-context.spec.ts:64-65` («known gap»). Uma alteração futura que deixe passar um id não verificado expõe nomes de ficheiros de outra casa sem que a consulta o trave.
- **Recomendação:** acrescentar `file: { householdId }` ao `where`, ou ler através do serviço de anexos.

### FIN-49 — «Carregar mais» na pilha devolve página vazia quando o item-cursor foi revisto
<!-- lote 01, identificador provisório L01-05 -->
- **Área:** finanças (caixa de documentos). **Severidade:** baixo a médio. **Estado:** confirmado (leitura).
- **Onde:** `document-inbox.service.ts:77-91`; `shared/cursor-page.ts`.
- **O quê:** o cursor é o id do último item da página; a verificação de posse exige `status: 'PENDING'`. Rever esse item (aprovar ou rejeitar) invalida o cursor.
- **Cenário:** 60 pendentes, página de 50; o utilizador aprova o 50.º e pede a página seguinte → `owned` é nulo → `{ items: [], nextCursor: null }`: os 10 restantes parecem não existir até recarregar.
- **Recomendação:** validar a posse só por `id` + `householdId` e paginar por comparação de chave (`createdAt`, `id`) em vez de `cursor` do Prisma, que também exige que a linha esteja no conjunto filtrado.

### FIN-50 — Esquema de `document_inbox_items`: estado em texto livre, sem ligação ao movimento, sem quem/quando reviu
<!-- lote 01, identificador provisório L01-06 -->
- **Área:** schema/migrations. **Severidade:** baixo. **Estado:** confirmado.
- **Onde:** `migration.sql:8-9,23`; `finance.prisma` (`DocumentInboxItem`); `document-inbox.service.ts:153`.
- **O quê:** `status` e `source` são `VARCHAR(16)` sem enum nem CHECK (o resto do módulo usa enums; os investimentos têm CHECK). Não há `transactionId`, `reviewedAt`, `reviewedByUserId`: a ligação documento→despesa vive só em `auditEvent.correlationId` («sem alterar o esquema»). Se a despesa for anulada, o documento fica `IMPORTED` para sempre e a nova submissão do mesmo QR responde «duplicado». `createdByUserId` não tem chave estrangeira.
- **Recomendação:** enum ou CHECK para o estado; coluna `transactionId` (FK, `SET NULL`) e campos de revisão, em migration nova.

### FIN-51 — Pormenores do leitor e da deduplicação do QR
<!-- lote 01, identificador provisório L01-07 -->
- **Área:** finanças (QR fiscal). **Severidade:** baixo. **Estado:** confirmado.
- `qr-fiscal.ts:63`: `code in fields` num objeto normal. Uma parte `constructor:x` ou `toString:x` é reportada como «campo repetido» (mensagem errada; sem poluição de protótipo, porque nunca chega à atribuição). Usar `Object.create(null)` ou `Map`.
- `qr-fiscal.ts:102`: `fields.G ?? ''` é código morto (G é obrigatório).
- `document-inbox.service.ts:35`: a chave de duplicado é o SHA-256 do texto bruto; o mesmo documento com campos noutra ordem ou um campo opcional a mais entra duas vezes. A chave natural (NIF do emitente + ATCUD, ou + número) seria mais robusta. Um documento rejeitado por engano não pode voltar a ser submetido.
- `document-inbox.service.ts:37,69`: num duplicado a resposta inclui o `status` do item existente também para a credencial de submissão, que por desenho «não lê a pilha» (fuga mínima: o estado de revisão).
- `document-inbox.service.ts:35` usa `createHash` diretamente quando existe `shared/hash.ts#sha256Hex`.
- `document-inbox.controller.ts:65`: `typeof dto.raw !== 'string'` é inalcançável depois do `ValidationPipe`.
- `document-inbox.controller.ts:27-34`: cursor e limite validados à mão, quando `PageQueryDto` existe e é usado nos fornecedores; um cursor inválido devolve página vazia (não 400, nem a primeira página).

### FIN-52 — Serviço de regras de categorização: pequenas falhas de escrita e esquema morto
<!-- lote 01, identificador provisório L01-09 -->
- **Área:** finanças (categorização). **Severidade:** baixo. **Estado:** confirmado, salvo indicação.
- `categorization.service.ts:81-105`: `PATCH {}` incrementa `version` e grava auditoria sem alteração. `changedFields: Object.keys(input)` regista os campos enviados, não os alterados (os fornecedores comparam valores). Plausível: com `target: ES2023` e sem `useDefineForClassFields: false` no `tsconfig.json`, a instância do DTO tem todas as propriedades declaradas (a `undefined`), e a auditoria listaria sempre os seis campos; falta confirmar em execução.
- `:85`: `name: input.name.trim()` aceita `"   "` (passa `Length(1,120)`) e grava nome vazio; na criação o vazio cai para o padrão.
- `:75-93` e `:110-113`: ler-depois-escrever; uma eliminação concorrente dá P2025 → 404 genérico do Prisma em vez de `CATEGORIZATION_RULE_NOT_FOUND` (benigno).
- `:113`: eliminação física. O comentário do esquema diz que «um resultado derivado guarda a versão que o produziu», mas nada guarda `ruleId`/`version` (a sugestão da importação não os persiste): `version` e `matchField` são colunas sem leitor; o comentário do esquema ainda lista `REGEX`, `AMOUNT_RANGE`, `merchant`, `reference`, que o código não suporta. `matchType` é texto livre sem CHECK.
- Sem unicidade (household, matchType, pattern) nem chave de idempotência: um POST repetido cria regras iguais.
- `assertCategory` (`:142-148`) não recusa categoria arquivada (`isArchived`); a importação continua a sugeri-la.
- `rule-matcher.ts:1` e `categorization.service.ts:4` importam `normalizeDescription` de `imports/csv-parser`: um normalizador de texto partilhado vive dentro do parser de CSV de outro submódulo.

### FIN-53 — Fornecedores: pormenores
<!-- lote 01, identificador provisório L01-10 -->
- **Área:** finanças (fornecedores). **Severidade:** baixo. **Estado:** confirmado.
- `providers.service.ts:56-69`: `create` devolve a linha Prisma (com `householdId`, `createdAt`, `updatedAt`); `update` devolve `{ id }` e `list` um DTO. Ver FIN-03.
- `:86-98`: uma gravação sem alteração nenhuma faz `UPDATE` (mexe em `updatedAt`) e grava `provider.updated` com `changedFields: []`; o teste consagra-o. Ruído no histórico que o ecrã mostra.
- `:61,80`: `serviceType` não é aparado (`"  "` passa `Length(1,40)` e fica guardado); `name` é aparado só depois de validado o comprimento.
- `:130-136`: o comentário cita o ADR-0027, que trata só das regras recorrentes; a técnica é a mesma, mas o bloqueio `provider-names:<household>` não consta da ordem de bloqueios escrita nesse ADR.
- Positivo relevante: nome único sem distinção de maiúsculas sob bloqueio consultivo, com `likeLiteral` a escapar `%` e `_`.

### FIN-54 — Utilitários partilhados: código morto e constantes duplicadas
<!-- lote 01, identificador provisório L01-13 -->
- **Área:** partilhado. **Severidade:** baixo. **Estado:** confirmado.
- `shared/id.ts:15-17`: `isUuid` não tem nenhum chamador em `apps/api/src`; ao lado existe `UUID_RE` com outra regra (o primeiro exige a variante `[89ab]`, o segundo não). Ficar com um.
- `shared/page-query.dto.ts:6`: `@Max(200)` repete `PAGE_MAX` de `cursor-page.ts` como literal.
- `shared/error-catalog.ts:83-87`: interpolação própria (`fill`) e carregamento próprio de catálogos (ver Contestação de ADR). `refusalMessage` e `textOrCode` repetem o mesmo padrão `errorText(...) ?? code` que `qr-fiscal.ts:15` e `assets.service.ts:173` voltam a escrever.
- `shared/error-catalog.ts:26-39`: leitura síncrona na primeira utilização; se o catálogo faltar, a falha aparece no primeiro erro e não no arranque (a adenda do ADR diz «a API não arranca»; plausível, depende de haver um aquecimento no arranque que não verifiquei).

### FIN-55 — Migrations de preenchimento geram ids com `gen_random_uuid()` (UUIDv4)
<!-- lote 01, identificador provisório L01-14 -->
- **Área:** schema/migrations (fora do lote; encontrado ao verificar o ADR-0012). **Severidade:** baixo. **Estado:** confirmado.
- **Onde:** `prisma/migrations/20261126280000_contract_price_versions/migration.sql:33`, `20261126290000_imported_record_links/migration.sql:28`.
- **O quê:** o ADR-0012 decide UUIDv7 gerado pela aplicação; estas linhas históricas ficam com v4 (sem ordenação temporal). Efeito prático pequeno; é um desvio não registado. Qualquer código que ordene por `id` como desempate temporal (p.ex. auditoria `orderBy: { id: 'asc' }` nos testes) não vale para essas linhas.

### FIN-56 — A repetição por chave de idempotência compara só título e data; a chave é opcional
<!-- lote 02, identificador provisório L02-05 -->
- **Área:** finanças (calendário). **Severidade:** baixo. **Estado:** confirmado por leitura.
- **Onde:** `apps/api/src/modules/finance/calendar/calendar.service.ts:605-615`; `calendar.controller.ts:55`.
- **O quê:** `replay()` só recusa (`CALENDAR_FORM_REUSED`) quando mudam `title` ou `startDate`. Mesma chave com outro montante, moeda, periodicidade, pessoa ou tipo devolve `{ replayed: true }` e o pedido novo é ignorado em silêncio. O Standard §3.3 pede «a mesma chave com outro conteúdo é recusada». Sem chave (o campo é opcional), a criação duplica numa repetição.
- **Cenário:** `POST` com chave K, «IUC», 2026-12-01, 120 EUR; novo `POST` com a mesma K e 150 EUR → 201/200 com o id antigo, montante 120.
- **Recomendação:** comparar todos os campos do pedido (ou um resumo guardado) e documentar o que acontece sem chave.

### FIN-57 — Exportação de movimentos sem limite de linhas e com as duas formas sempre construídas
<!-- lote 02, identificador provisório L02-06 -->
- **Área:** finanças (relatórios). **Severidade:** baixo (extensão do FIN-20). **Estado:** confirmado por leitura.
- **Onde:** `apps/api/src/modules/finance/reports/reports.controller.ts:57` (limite de `5 * 366` dias, número mágico); `reports.service.ts:144-184` (fora do lote).
- **O quê:** até cinco anos de movimentos com todos os lançamentos carregados de uma vez, e `loadExportRows` constrói sempre `simple` e `ledger`, usando só uma. A resposta é uma única string em memória.
- **Recomendação:** construir só a forma pedida; ponderar escrita em fluxo ou um teto de linhas com erro explícito.

### FIN-58 — A leitura de eventos manuais carrega todos os eventos e todas as exceções desde sempre
<!-- lote 02, identificador provisório L02-07 -->
- **Área:** finanças (calendário). **Severidade:** baixo (família do FIN-20). **Estado:** confirmado por leitura.
- **Onde:** `apps/api/src/modules/finance/calendar/calendar.service.ts:521-528`; `:399-402` (contratos ativos sem filtro de data).
- **O quê:** o `where` é `startDate <= to` (mais as movidas), sem `endDate >= from`, e `include: { overrides: true }` traz todas as exceções de cada série. Uma série semanal marcada todas as semanas durante anos é lida inteira em cada abertura do calendário, do painel e dos alertas. Não há índice para `overrides.movedTo`.
- **Recomendação:** excluir séries terminadas antes de `from` que não tenham exceções movidas para a janela, e filtrar as exceções por `nominalDate`/`movedTo` na janela.

### FIN-59 — Eventos manuais sem montante não entram em `withoutAmount`
<!-- lote 02, identificador provisório L02-08 -->
- **Área:** finanças (calendário). **Severidade:** baixo. **Estado:** confirmado por leitura.
- **Onde:** `apps/api/src/modules/finance/calendar/events.ts:91,201`; `calendar.service.ts:563-565`; restrição `calendar_events_amount_with_currency` da migration (linhas 61-62).
- **O quê:** um evento manual sem montante tem `currency: null` (a base obriga) e os totais saltam linhas sem moeda antes de contarem «sem valor». O comentário «Lines without a figure are counted, never added as zero» não vale para eventos manuais: uma obrigação fiscal sem valor não aparece em nenhum total nem contagem (aparece nos alertas).
- **Recomendação:** contar estas linhas numa entrada própria (sem moeda) ou corrigir o comentário e o texto do ecrã.

### FIN-60 — Validação e contrato do controller de relatórios: pequenas incoerências
<!-- lote 02, identificador provisório L02-09 -->
- **Área:** finanças (relatórios). **Severidade:** baixo. **Estado:** confirmado por leitura.
- **Onde:** `apps/api/src/modules/finance/reports/reports.controller.ts`.
  - `:33` `kind` aceita só `EXPENSE`, `INCOME`, `TRANSFER`, `CARD_PAYMENT`; o enum tem também `ADJUSTMENT`, `OPENING_BALANCE` e `BENEFIT_LOAD` (`finance.prisma:42-50`), que a exportação inclui mas não deixa filtrar (400). No serviço, `options.kind as 'EXPENSE'` cala o compilador.
  - `:91-93` `balances` usa `MonthlyReportQuery` e ignora em silêncio `accountId`, `categoryId` e `currency`.
  - `:37-44` o relatório anual não tem `holderPersonId`, o mensal tem.
  - `:54-55,59,124` datas entram por `new Date(texto)`; é seguro porque `IsCivilDate`/`IsCivilMonthOrDate` validam antes, mas o calendário usa `parseIso` e a skill de revisão manda desconfiar deste padrão. Convém um só caminho.
  - `:13` e `consolidated-report.ts:135` dizem «membership»; o filtro é por pessoa titular.
- **Recomendação:** DTO próprio para `balances`, lista de tipos derivada do enum, `parseIso` em todo o lado.

### FIN-61 — Auditoria dos eventos manuais sem campos alterados; textos fixos e misturados
<!-- lote 02, identificador provisório L02-10 -->
- **Área:** finanças (calendário). **Severidade:** baixo. **Estado:** confirmado por leitura.
- **Onde:** `apps/api/src/modules/finance/calendar/calendar.service.ts:696,803-807` (auditoria); `:173,177` (texto fixo); `:749,796` (motivos).
- **O quê:** `calendar.event_updated` não regista que campos mudaram (I6: «a auditoria regista quais campos mudaram»); mudar o montante de 120 para 1200 não é reconstruível. `actorType: 'HUMAN'` é fixo. O título `Fatura — ${s.card.name}` e o detalhe `Saldo a favor aplicado: …` são português fixo ao lado de vizinhos que usam `textOrCode`. O motivo de `series_ended` guarda texto traduzido; o de `occurrence_changed` guarda `open` em inglês.
- **Recomendação:** registar a lista de campos alterados; passar os dois textos ao catálogo; guardar códigos e parâmetros na auditoria.

### FIN-62 — Relatório anual: comparação por texto, recálculo repetido e «primeira categoria»
<!-- lote 02, identificador provisório L02-11 -->
- **Área:** finanças (relatórios). **Severidade:** baixo. **Estado:** confirmado por leitura (último ponto: plausível).
- **Onde:** `apps/api/src/modules/finance/reports/annual-report.ts:117` (`!== '0.000000'`, depende do formato de `toMoneyString`); `:50-104` (`buildConsolidatedReport` corre cerca de 40 vezes por pedido: total, 12 meses e ano anterior, duas vezes cada, porque `byCurrencyOf` repete o que `buildAnnualReport` e `monthsOf` já calcularam).
- **Plausível:** `buildConsolidatedReport` e `toSimpleRow` (`export-csv.ts:106`) contam só o primeiro lançamento com categoria. Se existir um movimento com duas linhas de categoria, a segunda é ignorada. Não verifiquei se algum caminho de escrita cria tal movimento.
- **Recomendação:** comparar com `toDecimal(...).isZero()`; calcular os meses uma vez e derivar daí as duas vistas.

### FIN-63 — Schema do calendário: exceções sem restrições nem proveniência
<!-- lote 02, identificador provisório L02-12 -->
- **Área:** schema/migrations. **Severidade:** baixo. **Estado:** confirmado por leitura (`migration.sql` e `finance.prisma:1370-1415`).
- **Onde:** `apps/api/prisma/migrations/20261126210000_financial_calendar/migration.sql:31-40,49,55`.
- **O quê:** `calendar_event_overrides` não tem `CHECK` que exija `status` ou `movedTo` (permite a linha vazia do FIN-34), nem `createdAt`, nem autor; a marca «pago» só tem rasto na auditoria. `title` é `TEXT` sem limite na base (o limite de 140 vive só no DTO). `personId` referencia `people(id)` sem garantir o mesmo agregado na base (fica só no `assertPerson`). `ON DELETE CASCADE` do evento apaga as marcas (decisão documentada em #281, com auditoria).
- **Nota:** a migration cria as tabelas em `public`; a `20261223220000_multi_schema_split` move-as para `finance`, o que condiz com o SQL cru `finance.calendar_events` do serviço.

### FIN-64 — Carregamentos de benefício previstos: pormenores
<!-- lote 02, identificador provisório L02-13 -->
- **Área:** finanças (calendário). **Severidade:** baixo. **Estado:** confirmado por leitura; o efeito no utilizador é plausível.
- **Onde:** `apps/api/src/modules/finance/calendar/calendar.service.ts:460-461,476,481-496`.
- **O quê:** `extraIdentifiers` é JSON convertido por `as` sem validação na leitura (a escrita valida em `benefit-cards.service.ts`). O limite superior `addDays(to, 31)` é um número mágico que lê carregamentos que não são usados. «Recebido» decide-se pelo mês civil do carregamento: previsto a 28/11 e carregado a 01/12 deixa novembro `OVERDUE` para sempre e dezembro `PAID`. `existed` usa o mês UTC de `createdAt`, não o do fuso do agregado.

### FIN-65 — `lineType` das linhas de fatura é texto livre, mas os cálculos dependem de valores exatos
<!-- lote 03, identificador provisório L03-04 -->
- **Área:** finanças (faturas) / schema. **Severidade:** baixo. **Estado:** confirmado.
- **Onde:** `apps/api/src/modules/finance/bills/bills.controller.ts:30`; `apps/api/prisma/finance.prisma:954-955`; consumidores em `consumption-series.ts:69-70` e `bills.service.ts:440,446`.
- **O quê:** o DTO aceita qualquer texto de 1 a 30 caracteres; a coluna é `String` com a lista só em comentário. `normalizeBill` só reconhece `'TAX'`, `'FIXED_FEE'` e `'OTHER'`.
- **Cenário:** linha `{ lineType: 'tax', amount: '10.00' }` (ou `'IVA'`): `taxAmount` dá `0.000000`, o imposto entra em `consumptionCharge` e `unitPriceNet` sai inflacionado, sem erro.
- **Recomendação:** `@IsIn([...])` no DTO (e enum ou CHECK na base).

### FIN-66 — Mudar `startDate`/`endDate` do contrato não reavalia os alertas
<!-- lote 03, identificador provisório L03-05 -->
- **Área:** finanças (contratos). **Severidade:** baixo. **Estado:** confirmado no código; efeito na interface por verificar.
- **Onde:** `apps/api/src/modules/finance/contracts/contracts.service.ts:341-347` (só reaudita quando há data de preço) e `three-level-audit.ts:41-43`.
- **O quê:** a vigência decide se há valor esperado (`CONTRACT_AUDIT_OUT_OF_TERM`). `update` só chama `reauditFrom` quando `recordPrice` devolve data; uma alteração de datas não muda o preço (`samePrice`), logo nada é reavaliado.
- **Cenário:** contrato com `endDate` errado em 2026-06-30; faturas de julho a dezembro ficam `NOT_COMPARABLE`. Corrige-se o `endDate` para nulo: continuam sem alerta até alguém correr «verificar agora», que só cobre os últimos 366 dias (`contract-audit.service.ts:202`). No sentido inverso, alertas abertos de períodos que deixaram de estar em vigência ficam abertos.
- **Recomendação:** reauditar também quando `startDate` ou `endDate` mudam.

### FIN-67 — Desligar um débito não reavalia os alertas «débito sem fatura» fechados ao ligar
<!-- lote 03, identificador provisório L03-06 -->
- **Área:** finanças (contratos). **Severidade:** baixo. **Estado:** plausível (falta confirmar que nenhum outro caminho os reabre; não encontrei).
- **Onde:** `apps/api/src/modules/finance/contracts/contract-audit.service.ts:169` (fecha ao ligar) e `175-186` (desligar não reabre); `contracts.controller.ts:175-177`.
- **O quê:** `linkPayment` fecha os alertas do débito com `AUTO_RESOLUTION`. `unlinkPayment` devolve o débito ao estado «sem fatura», mas só a fatura é reauditada; `sweep` só percorre faturas. O alerta do débito só reabre se alguém fizer `POST contracts/:id/debits/:tx/audit`.
- **Cenário:** débito de 49,90 contra contrato de 39,90 tem alerta aberto; liga-se por engano a uma fatura (alerta fechado) e desliga-se: a divergência de 10,00 deixa de estar visível.
- **Recomendação:** em `unlinkPayment`, quando o débito fica sem ligações, reauditar os pares contrato × débito já registados (como faz `reauditAfterRefundChange`, linhas 365-380).

### FIN-68 — Fim da fidelização um dia antes do fim do mês para inícios em dias 29 a 31
<!-- lote 03, identificador provisório L03-07 -->
- **Área:** finanças (contratos). **Severidade:** baixo. **Estado:** plausível (regra de negócio não escrita em ADR; o teste fixa o comportamento atual).
- **Onde:** `apps/api/src/modules/finance/contracts/lock-in.ts:12-19`; `lock-in.spec.ts:12-13`.
- **O quê:** «dia anterior ao mesmo dia N meses depois, limitado ao fim do mês». Com o limite aplicado antes de subtrair o dia, 2026-08-28, 29, 30 e 31 + 6 meses dão todos 2027-02-27.
- **Cenário:** início 2026-08-31, 6 meses → `2027-02-27`. A leitura habitual de um prazo em meses sem dia correspondente é o último dia do mês (28/02). A data mostrada ao utilizador como fim da fidelização fica um dia curta.
- **Recomendação:** decidir a regra com o proprietário; se for «fim do mês», subtrair o dia só quando o dia nominal existe.

### FIN-69 — A auditoria ignora a periodicidade e o comprimento do período
<!-- lote 03, identificador provisório L03-08 -->
- **Área:** finanças (contratos). **Severidade:** baixo. **Estado:** plausível (limite de desenho; não há critério escrito).
- **Onde:** `apps/api/src/modules/finance/contracts/three-level-audit.ts:15-26,35-62`; `contract-terms.ts:30-43`.
- **O quê:** `contractedAmount` é «preço por período», mas `ContractTerms` não leva `frequency` nem as datas do período da fatura.
- **Cenário:** contrato mensal de 30,00; o fornecedor emite uma fatura bimestral de 60,00, ou uma primeira fatura proporcional de 12,00 → `CONTRACT_MISMATCH` (HIGH no primeiro caso), embora nada esteja errado.
- **Recomendação:** pelo menos uma nota quando os dias do período divergem muito da periodicidade; ou documentar o limite.

### FIN-70 — `debitAmount` faz uma conta cujo resultado nunca é usado; comentários trocados
<!-- lote 03, identificador provisório L03-09 -->
- **Área:** finanças (contratos). **Severidade:** baixo. **Estado:** confirmado.
- **Onde:** `apps/api/src/modules/finance/contracts/contract-audit.service.ts:44-56`, único uso em `537`.
- **O quê:** `debitAmount` calcula `gross − returned + linked` (soma de volta os reembolsos ligados), mas só se testa `=== null`, o que equivale a `grossAmount(...) === null`. O comentário de `netCost` («reversals and linked refunds taken off») descreve bem `netCost`; o de `debitAmount` («net of its own reversals») descreve uma conta que ninguém lê.
- **Recomendação:** substituir por `grossAmount(found, currency) === null` e apagar a função.

### FIN-71 — `ContractsService` instancia `ContractAuditService` à mão
<!-- lote 03, identificador provisório L03-10 -->
- **Área:** estrutura. **Severidade:** baixo. **Estado:** confirmado.
- **Onde:** `apps/api/src/modules/finance/contracts/contracts.service.ts:139-143`; `contracts.module.ts:8`.
- **O quê:** `this.audit = new ContractAuditService(prisma)` apesar de o módulo já fornecer o serviço. Ficam duas instâncias e a reauditoria deixa de poder ser substituída num teste (o spec não cobre `reauditFrom`).
- **Recomendação:** injetar pelo construtor.

### FIN-72 — Tipagem contornada e bloqueio repetido em `update`
<!-- lote 03, identificador provisório L03-11 -->
- **Área:** finanças (contratos). **Severidade:** baixo. **Estado:** confirmado.
- **Onde:** `contracts.service.ts:227` (`input.frequency as never`), `273` (`data: Record<string, unknown>` entregue ao Prisma), `303` e `312` (o mesmo `SELECT … FOR UPDATE` duas vezes quando `movesBase`), `328` (`changedFields: Object.keys(data)` regista os campos enviados, não os alterados), `250` (`changedFields` fixo na criação).
- **Porque importa:** um nome de campo errado em `data` não é apanhado pelo compilador; a auditoria diz que mudou o que só foi reenviado.
- **Recomendação:** `Prisma.ContractUncheckedUpdateInput`; um só bloqueio; `changedFields` a partir do diff já calculado em 331-334.
- **Nota de consolidação:** L04-18 (lote 04) descreve os mesmos casts.

### FIN-73 — Validação fora da transação e coerência parcial de datas
<!-- lote 03, identificador provisório L03-12 -->
- **Área:** finanças (contratos). **Severidade:** baixo. **Estado:** confirmado (leitura); corrida não reproduzida.
- **Onde:** `contracts.service.ts:202-209` e `258-271`.
- **O quê:** (a) fornecedor, categoria e pessoas são validados antes da transação; arquivar o fornecedor entre a verificação e a escrita passa. (b) `lockInUntil` por duração é calculado com o `startDate` lido sem bloqueio (linha 268); uma alteração simultânea do início deixa a duração desfasada. (c) Só `endDate ≥ startDate` é verificado: `lockInUntil` ou `promoEndsOn` anteriores ao início, ou `lockInUntil` depois de `endDate`, são aceites.
- **Recomendação:** mover (b) para depois do bloqueio da linha 312 e acrescentar as ordens de datas a `assertCoherent`.

### FIN-74 — Leituras e trabalho sem limite no pedido
<!-- lote 03, identificador provisório L03-13 -->
- **Área:** finanças. **Severidade:** baixo. **Estado:** confirmado.
- **Onde:** `contracts.service.ts:145-155` (`list` sem paginação, com todas as versões de preço); `374-413` (`reauditFrom` percorre todas as faturas do contrato, uma transação cada, dentro do `PATCH`); `contract-audit.service.ts:431-438` e `367-370` (procura de alertas por caminho JSON em `evidence`, sem índice; `Discrepancy` só tem índice `(householdId, createdAt)` e `billId` não é indexado, `finance.prisma:1190-1222`); `bills.service.ts:341-348` (ao truncar a 500, ficam as mais antigas e perdem-se as recentes).
- **Porque importa:** à escala de um agregado é aceitável hoje; o custo da verificação cresce com faturas × alertas.
- **Recomendação:** para sujeitos `Bill`, filtrar por `billId` (com índice); em `consumptionSeries`, truncar pelas mais recentes.

### FIN-75 — Schema e migrations: restrições em falta, índice parcial fora do schema, coluna morta, cascatas
<!-- lote 03, identificador provisório L03-14 -->
- **Área:** schema/migrations. **Severidade:** baixo. **Estado:** confirmado, salvo o risco de deriva (plausível).
- **Onde e o quê:**
  - `migrations/20261126280000_contract_price_versions/migration.sql:2-17`: a tabela de versões não tem os CHECK que `contracts` tem (`20261126150000_contract_terms/migration.sql:14-17`: desconto > 0, tolerância ≥ 0). A regra fica só na aplicação.
  - Mesma migration, linha 22: índice único parcial `contract_price_versions_one_per_date`. O modelo `ContractPriceVersion` (`finance.prisma:1417-1437`) não o menciona, ao contrário de `RefundLink` (comentário em `finance.prisma:941`). Plausível: um `prisma migrate dev` futuro pode propor removê-lo; falta verificar como o projeto trata os outros índices parciais.
  - `migrations/20261126260000_bill_adjustments/migration.sql:28-29`: `ON DELETE CASCADE` de `bills` apaga as decisões (quem decidiu, motivo de revogação). O mesmo em `bill_payments` e `contract_price_versions`. Latente: não há hoje nenhum `bill.delete`/`contract.delete` no código. Mesma família do IMP-R12.
  - `bill_adjustments`: nada obriga `revokedAt`, `revokedById` e `revokeReason` a andarem juntos.
  - `finance.prisma:852` `Bill.isPaid`: nunca escrito nem lido (confirmado por `calendar.service.ts:271`). Coluna morta, a juntar ao FIN-22.
  - `finance.prisma:878`: o comentário de `BillPayment.amount` («never more than the debit net of its refunds») contradiz `contract-audit.service.ts:58-65`, que limita pelo débito bruto de propósito. Família do FIN-28.

### FIN-76 — Convenção de idioma no código
<!-- lote 03, identificador provisório L03-15 -->
- **Área:** estrutura. **Severidade:** baixo. **Estado:** confirmado.
- **Onde:** comentários em português em `consumption-series.ts` (5-12, 43-52, 57, 72, 97-106, 132-145), `bills.controller.ts:51,146,152,158,164`, `three-level-audit.ts:90`; mensagem em português fora do catálogo em `contract-audit.service.ts:204` (`RangeError('batchSize tem de ser um inteiro positivo.')`).
- **Porque importa:** o AGENTS.md pede comentários de código em inglês; a mensagem é da família do FIN-25.

### FIN-77 — Datas de fidelização e de promoção sem validação cruzada
<!-- lote 04, identificador provisório L04-14 -->
- **Área:** finanças. **Severidade:** baixa. **Estado:** confirmado (DTO, serviço e `assertCoherent` lidos).
- **Onde:** `fin/contracts/contracts.service.ts:91-100, 202-204, 268, 290-293`; `fin/contracts/lock-in.ts:41-48`.
- **O quê:** só `endDate` é comparada com `startDate`. `lockInUntil` e `promoEndsOn` anteriores ao início são aceites. Alterar só `startDate` deixa o `lockInUntil` gravado, e `lockInMonths` (derivado na leitura, `:187`) muda ou passa a `null` sem aviso. `resolveLockInUntil` usa o `startDate` lido antes do bloqueio da linha.
- **Cenário:** `POST /finance/contracts` com `startDate: '2026-06-01'`, `lockInUntil: '2025-01-01'` → 201; a lista mostra uma fidelização que acabou antes de o contrato começar.
- **Recomendação:** juntar as duas datas a `assertCoherent` (que já corre sob o bloqueio) e decidir o que acontece à duração quando o início muda.

### FIN-78 — `compareBills`: anterior não determinístico e `previousBillId` quase sem regras
<!-- lote 04, identificador provisório L04-16 -->
- **Área:** finanças. **Severidade:** baixa. **Estado:** confirmado por leitura.
- **Onde:** `fin/bills/bills.service.ts:386-412, 434-436, 655-661`.
- **O quê:**
  - A fatura anterior automática ordena só por `periodEnd desc` (sem `id`), e exclui as de `periodEnd` igual: duas faturas com o mesmo fim de período dão uma anterior arbitrária.
  - Com `previousBillId` explícito só se verifica fornecedor e moeda. Aceita outra fatura de **outro contrato** do mesmo fornecedor (contorna DOM-007), uma fatura posterior, uma nota de crédito ou a própria fatura.
  - Quando a anterior é 0, `totalDeltaPercent` fica 0 e `analyseBill` nunca alerta (0 → 500,00 passa em silêncio).
- **Cobertura:** `bills-history-variance.itest.ts:116-137` só testa a escolha automática; `previousBillId` não é usado em nenhum ficheiro do lote.
- **Recomendação:** desempate por `id`, as mesmas condições da escolha automática para a explícita, e tratar «anterior a zero» como subida sem percentagem.

### FIN-79 — Procura de alertas por caminho JSON sem índice
<!-- lote 04, identificador provisório L04-17 -->
- **Área:** schema/migrations. **Severidade:** baixa. **Estado:** plausível (falta medir; confirmei que o único índice é `(householdId, createdAt)` em `prisma/finance.prisma` e na migration `20260808161251_init:803`).
- **Onde:** `fin/contracts/contract-audit.service.ts:431-438, 367-370`; `fin/contracts/contracts.service.ts:393-396`; `fin/bills/bills.service.ts:672-674`.
- **O quê:** cada `auditBill(record)` lê todas as `discrepancies` do agregado e filtra por `detectedByRule` e `evidence->'subject'`. O `sweep` faz isso uma vez por fatura (N faturas × D alertas). `Discrepancy.billId` é FK com `onDelete: Cascade` e não tem índice.
- **Recomendação:** índice em `billId` e coluna própria (ou índice de expressão) para a chave do sujeito.

### FIN-80 — `snooze`: aceita datas passadas, não audita e devolve a linha Prisma
<!-- lote 05, identificador provisório L05-04 -->
- **Área:** finanças. **Severidade:** baixo. **Estado:** confirmado.
- **Onde:** `fin/inbox/inbox.controller.ts:327-335`, DTO `:477-479`.
- **O quê:** além do FIN-06 (sem verificar o estado), `until` só é validado como data civil: uma data passada deixa o item `SNOOZED` mas imediatamente visível, e não há limite superior (adiar até 2999 esconde o alerta para sempre). `resolve` e `answer` auditam; `snooze` não escreve `auditEvent`.
- **Ligado:** `counts` (`:170-172`) conta em `high` só `status: 'OPEN'`; um alerta HIGH adiado cujo prazo já passou aparece na lista de abertos e entra em `open`, mas não em `high`.
- **Recomendação:** exigir `until` posterior ao «hoje» do household, com teto; auditar; alinhar o filtro de `high` com o de `open`.

### FIN-81 — Código de visibilidade morto e comentários que descrevem uma restrição que não existe
<!-- lote 05, identificador provisório L05-05 -->
- **Área:** finanças (estrutura). **Severidade:** baixo. **Estado:** confirmado.
- **Onde:** `fin/inbox/inbox.controller.ts:40-69`, `:363`, `:551`; `fin/benefit-cards/benefit-cards.controller.ts:116-119`; `src/platform/visibility/holder-visibility.ts:23-25`.
- **O quê:** `seesEveryHolder` devolve sempre `true` (ADR-0050), logo `hiddenAccountIds` é sempre `[]`. `visibilityWhere` devolve sempre `{}`, `assertItemVisible` é só um teste de existência, `SHARED_ONLY_VIEW` não restringe nada e o ramo com `posting.findMany` nunca corre. Os comentários («Pendências cujo assunto é uma conta ou um movimento oculto … ficam de fora», «An alert about a hidden account is not answerable») dizem o contrário. `report()` recebe `viewer` e nunca o usa (`benefit-cards.service.ts:356-493`).
- **Porque importa:** quem ler assume uma proteção por titular que não está ativa nem testada. Se for reativada, os ramos mortos trazem defeitos já visíveis: FIN-11, `report` sem filtro, `notIn` com todos os ids de transações de contas ocultas (`:54-66`), e `visibilityWhere` calculado duas vezes por pedido (`:102` e `:292`).
- **Recomendação:** retirar o código morto ou marcar claramente «inativo (ADR-0050)».

### FIN-82 — Cada página da inbox relê todos os alertas de divergência abertos; `runChecks` recalcula a visão geral inteira
<!-- lote 05, identificador provisório L05-06 -->
- **Área:** finanças (desempenho). **Severidade:** baixo. **Estado:** confirmado.
- **Onde:** `fin/inbox/inbox.controller.ts:121`, `:280-313`, `:316-325`, `:363`; `benefit-cards.service.ts:245-251`, `:337-348`, `:641-723`.
- **O quê:** `list` chama `divergenceReads`, que carrega **todos** os alertas `DISCREPANCY` abertos com a evidência JSON e faz mais 4 a 5 consultas, em cada página, mesmo com `status=RESOLVED` ou numa página sem divergências. `answer` com `applyToGroup` repete. `flagBenefitValidity` chama `expiringValidity` → `overview`, que lê os carregamentos de todo o histórico (`loadLines`, sem data) e a atividade do mês só para obter os saldos a expirar. `matchesWith` lê todos os carregamentos do cartão e todas as transferências entre o mais antigo e o mais recente, e é refeito dentro de `decideTopUpLink`.
- **Porque importa:** cresce com o histórico (alarga o FIN-20).
- **Recomendação:** contar tamanhos de grupo só para os grupos da página; limitar os carregamentos aos que ainda podem ter saldo; em `decideTopUpLink` avaliar só o par pedido.

### FIN-83 — Resposta de `GET /finance/inbox`: dois formatos para o mesmo montante e evidência JSON em bruto
<!-- lote 05, identificador provisório L05-07 -->
- **Área:** finanças (contrato). **Severidade:** baixo. **Estado:** confirmado.
- **Onde:** `fin/inbox/inbox.controller.ts:133`, `:142-153`; `fin/inbox/divergence-context.ts:176-182`.
- **O quê:** `evidence.expectedAmount/actualAmount/deltaAmount` saem com `Decimal.toString()` e `context.amounts.*` com `toMoneyString` (escala fixa), na mesma resposta. `evidence.detail` devolve o JSON guardado tal como está, com chaves internas (`signature`, `subject`, `toleranceAmount`, escritas em `contracts/contract-audit.service.ts:465-473`).
- **Ligado (plausível):** `money()` (`divergence-context.ts:60-63`) passa texto da evidência a `toMoneyString`, que lança `Error` simples para valores não numéricos; uma evidência malformada daria 500 em toda a lista. Hoje a evidência é escrita pelo sistema; não encontrei caminho que a corrompa.
- **Recomendação:** um só formato de montante e uma lista explícita de campos da evidência.

### FIN-84 — «Aplicar ao grupo» reduz-se a um alerta quando o alvo está adiado para o futuro
<!-- lote 05, identificador provisório L05-08 -->
- **Área:** finanças. **Severidade:** baixo. **Estado:** confirmado por leitura.
- **Onde:** `fin/inbox/inbox.controller.ts:316-325` e `:293-299`.
- **O quê:** `groupMembers` procura o alvo entre os abertos (`OPEN` ou adiados já vencidos). Um alvo `SNOOZED` com data futura não está lá e a função devolve `[id]`. A resposta é aceite (`:239` admite `SNOOZED`), mas só fecha esse alerta; os restantes do grupo ficam abertos. O único sinal é `applied: 1`.
- **Recomendação:** incluir o alvo nas fontes de `divergenceReads` (passar `page` com o alvo) ou recusar com erro claro.

### FIN-85 — Decisão sobre a origem de um carregamento: auditoria incompleta e sem efeito no problema que anuncia
<!-- lote 05, identificador provisório L05-09 -->
- **Área:** finanças. **Severidade:** baixo. **Estado:** confirmado.
- **Onde:** `benefit-cards.service.ts:731-797`; `fin/benefit-cards/benefit-top-up-matching.ts:12-18`.
- **O quê:** o `auditEvent` regista só o `topUpId` (`:784-794`), sem o movimento bancário nem a decisão anterior; trocar `CONFIRMED` por `REJECTED` faz `upsert` por cima e o histórico fica só no verbo da ação. A tabela `benefit_top_up_links` só é lida para mostrar a decisão (`:707-711`): confirmar um `SAME_LOAD_AS_TRANSFER` não trata a dupla contagem de saldo que o cabeçalho do módulo diz evitar; o utilizador tem de anular o carregamento à mão.
- **Recomendação:** pôr o par e o estado anterior na auditoria; dizer na resposta e no ecrã que a decisão é só registo, ou oferecer a anulação do duplicado.

### FIN-86 — Pormenores do controller de cartões de benefício
<!-- lote 05, identificador provisório L05-10 -->
- **Área:** finanças. **Severidade:** baixo. **Estado:** confirmado.
- **Onde:** `fin/benefit-cards/benefit-cards.controller.ts`.
  - `:203-223`: `reverse` reutiliza `TopUpDto`; aceita `validUntil` e descarta-o em silêncio. A reauditoria do contrato é orquestrada no controller, com `catch` que só regista (regra de negócio fora do serviço).
  - `:71-78` e serviço `:800-828`: `validUntil` não é comparado com `date`; um carregamento com validade anterior à própria data nasce «expirado».
  - `:41`: `notes` com `@IsOptional()` aceita `null` (os outros campos usam `ValidateIf(notNull)` de propósito); não segui o efeito em `AccountsService.update` (plausível).
  - `:45` contra `:64`: `openingBalance` aceita negativo ao atualizar e só positivo ao criar.
  - `:95-99`: `month` recebe uma data civil completa, não um mês.
  - `:25-27`: mais três regex de dinheiro e de chave (FIN-26).
  - `POST /finance/benefit-cards`, `archive`, `reactivate` e `top-up-links` não têm chave de idempotência (FIN-02); em `top-ups`, `purchases` e `reversals` a chave é opcional (risco aceite no ADR-0017).

### FIN-87 — Funções puras lançam `Error` simples e validam datas duas vezes de formas diferentes
<!-- lote 05, identificador provisório L05-11 -->
- **Área:** finanças. **Severidade:** baixo. **Estado:** confirmado (duplicação); plausível (500).
- **Onde:** `fin/benefit-cards/benefit-expiry.ts:40`, `:63-72`; `fin/benefit-cards/benefit-top-up-matching.ts:61-77`.
- **O quê:** `ISO_DAY` e a validação de dia civil existem duas vezes (uma via `parseIso`/`formatIso`, outra via `Date.UTC`). Todas as falhas são `new Error(texto)`; se chegarem a um pedido dão 500 e não 400. Hoje os chamadores passam valores vindos da base, por isso é latente; não encontrei entrada do utilizador que lá chegue.
- **Recomendação:** um só validador em `shared/dates`.

### FIN-88 — `runChecks`: dependências opcionais que saltam verificações em silêncio, sem transação
<!-- lote 05, identificador provisório L05-12 -->
- **Área:** finanças (estrutura). **Severidade:** baixo. **Estado:** confirmado.
- **Onde:** `fin/inbox/inbox.controller.ts:33-38`, `:342-355`.
- **O quê:** `contractAudit?` e `benefits?` são opcionais só para os testes construírem o serviço com dois argumentos; em produção o Nest injeta-os sempre. O efeito é que a maioria dos itests corre `runChecks` sem a varredura de contratos e sem validade, e a resposta devolve `0` como se tivesse verificado. As quatro verificações correm em série sem transação: se `sweep` falhar, as seguintes não correm e a resposta é 500 com parte dos itens já criados. Não há agendamento: o único chamador é o botão em `apps/web/src/modules/finance/pages/InboxPage.tsx:175-176`.
- **Ligado:** o ficheiro `inbox.controller.ts` (569 linhas) junta serviço, DTO e controller; o módulo não tem camada própria de serviço, ao contrário dos vizinhos.
- **Recomendação:** dependências obrigatórias; separar `inbox.service.ts`.

### FIN-89 — Schema e migrations
<!-- lote 05, identificador provisório L05-13 -->
- **Área:** schema/migrations. **Severidade:** baixo. **Estado:** confirmado, salvo indicação.
  - `apps/api/prisma/migrations/20261222100000_benefit_top_up_links/migration.sql:36-39`: `ON DELETE CASCADE` nas duas FK para `transactions`: apagar um movimento apaga a decisão humana (padrão IMP-R12). Não encontrei `transaction.delete` no código da API, por isso é latente. Sem `CHECK (topUpId <> bankTransactionId)`; «no máximo um `CONFIRMED` por carregamento e por movimento» só existe no código (`benefit-cards.service.ts:752-763`), sem índice único parcial. `matchKind` é `VARCHAR(40)` livre; `decidedBy` não tem FK.
  - `apps/api/prisma/migrations/20261126110000_meal_benefit_cards/migration.sql:9-10`: `reversalOfId … ON DELETE SET NULL` deixaria um estorno órfão como despesa negativa solta; nada na base obriga a que estorno e compra sejam do mesmo household.
  - `apps/api/prisma/migrations/20261219100000_benefit_load_validity/migration.sql:2`: `benefitValidUntil` na tabela geral de transações, sem `CHECK` que a limite a `BENEFIT_LOAD`.
  - `apps/api/prisma/migrations/20261219120000_inbox_review_answer/migration.sql:5-6`: sem `CHECK` que ligue `answer` a `answeredAt`.
  - `apps/api/prisma/finance.prisma:1229-1231`: `ReviewItem.kind` é `String` livre e o comentário não lista `BENEFIT_VALIDITY`. Não há índice para `(householdId, kind, subjectId)`, usado em todas as deduplicações, nem restrição única que as sustente (FIN-17). `:1259`: a divergência e o alerta respondido desaparecem em cascata com a fatura.
  - As quatro migrations do lote correspondem ao schema atual.

### FIN-90 — ADR-0017 desatualizado face ao que foi construído depois
<!-- lote 05, identificador provisório L05-14 -->
- **Área:** finanças (documentação). **Severidade:** baixo. **Estado:** confirmado.
- **Onde:** `docs/decisions/ADR-0017-meal-benefit-cards.md:29-31`, `:49-51`, `:111-114`.
- **O quê:** diz «Não há tabela nova» e que o cartão «não entra no emparelhamento de transferências», mas existe `benefit_top_up_links` e a conciliação de carregamentos, cujo cabeçalho cita «ADR-0017» como fonte (`benefit-top-up-matching.ts:5-6`). O «Quando reconsiderar: validade por carregamento» já aconteceu (ADR-0039) e o ADR-0017 não aponta para ele. O ADR-0039 está coerente com as migrations.
- **Recomendação:** nota de atualização no ADR-0017 com ligação ao ADR-0039 e à issue #288.

### FIN-91 — Leituras e escritas de benefícios que não passam o `viewer` (latente com o ADR-0050)
<!-- lote 06, identificador provisório L06-06 -->
- **Área:** finanças · **Severidade:** baixo (latente) · **Estado:** confirmado no código; sem efeito hoje
- **Onde:** `benefit-cards.service.ts:356-368` (`report(householdId, viewer, …)` nunca usa `viewer`: lê todas as
  contas `ASSET` do agregado); `benefit-cards.controller.ts:192-201` e `benefit-cards.service.ts:863-875`
  (`purchase` com `otherPayment.accountId` só verifica o agregado; o controlador só chama `assertVisibleCard`
  para o cartão, ao contrário de `transactions.controller.ts:202-204`, que passa todas as origens por
  `assertPaymentSourcesVisible`); `benefit-cards.service.ts:599-622` (`movements` mostra o nome da outra conta
  de um pagamento misto sem filtro).
- **Porque importa:** hoje `seesEveryHolder()` é sempre verdadeiro, logo nada é exposto. Se a política por
  titular voltar (o ADR-0050 prevê essa hipótese), estes três caminhos ficam fora do «ponto único de decisão»
  e nenhum teste do lote o apanha (todos usam `{ role: 'OWNER', personId: null }`). Mesma classe do FIN-11.
- **Recomendação:** ou retirar o parâmetro `viewer` de `report` (nome enganador), ou aplicá-lo; passar
  `otherPayment.accountId` pela mesma verificação das outras escritas.

### FIN-92 — Valor original (ADR-0047): regra só num ponto do serviço, sem restrição na base, e casos do ADR sem teste
<!-- lote 06, identificador provisório L06-07 -->
- **Área:** finanças + schema + testes · **Severidade:** baixo · **Estado:** confirmado
- **Onde:** `apps/api/src/modules/finance/transactions/transactions.service.ts:92-95`, `:128-134`, `:1616-1630`;
  `apps/api/src/modules/finance/ledger/ledger.service.ts:98-99`;
  `apps/api/prisma/migrations/20261219120000_card_purchase_original_amount/migration.sql`;
  `apps/api/test/integration/card-foreign-purchase.itest.ts`.
- **O quê:**
  1. «Só se aceita em compras com cartão» é verificado apenas em `createExpense` (`original && !input.cardId`).
     `createExpenseInTx`, usado por `correct()`, valida o par mas não esta regra; o `LedgerService` grava o que
     receber. Hoje não é alcançável por HTTP (`CorrectExpenseDto` não tem os campos e o `ValidationPipe` tem
     `forbidNonWhitelisted`), mas a regra depende de cada chamador.
  2. Uma compra lançada na própria conta do cartão (`accountId = conta do cartão`, caminho que
     `card-statements.itest.ts:214-227` trata como compra de cartão) é recusada com
     `TRANSACTION_ORIGINAL_CURRENCY_CARD_ONLY`.
  3. A migration cria duas colunas nulas sem `CHECK` de que vêm juntas nem de que o valor é positivo; a garantia
     do ponto 4 do ADR é só de aplicação.
  4. Testes: o ponto 4 do ADR («respeita as casas decimais da sua moeda») não tem caso (por exemplo `100.5` em
     JPY, `100.001` em BRL); não há caso de moeda original inválida ao nível do serviço (só o DTO a valida);
     FX-8 (`:177-193`) cobre a escrita por outro agregado mas nenhum teste lê `originalAmount` a partir de outro
     agregado (a leitura de `statementDetail` por outro agregado está em `card-statement-status.itest.ts:88-90`,
     sem compra estrangeira).
- **Recomendação:** mover a regra «só cartão» para `createExpenseInTx` (decidida pela conta resolvida, não pelo
  campo `cardId`), acrescentar `CHECK (("originalAmount" IS NULL) = ("originalCurrency" IS NULL))` numa migration
  nova, e os dois casos de precisão.

### FIN-93 — ADR-0047 descreve como pendente o que já existe; a importação e as parcelas ficam de fora sem o dizer
<!-- lote 06, identificador provisório L06-08 -->
- **Área:** documentação · **Severidade:** baixo · **Estado:** confirmado
- **Onde:** `docs/decisions/ADR-0047-compra-cartao-moeda-estrangeira.md:76-77`;
  `apps/web/src/modules/finance/pages/ExpenseForm.tsx:32-59`; `docs/operations/01-current-state.md:85`.
- **O quê:** o ADR diz «o formulário de compra ainda não envia os campos novos», mas o `ExpenseForm.tsx` envia
  `originalAmount`/`originalCurrency` quando a origem é um cartão. O `current-state` diz na mesma frase «só na
  API» e «no formulário de despesa […] campos». O ADR também não diz que compras parceladas, linhas importadas
  de extrato de cartão e devoluções não transportam o valor original (confirmado: só `createExpense` o aceita).
- **Recomendação:** corrigir a frase do `current-state` (é o documento do estado real) e acrescentar ao ADR, em
  «Negativas», os caminhos sem valor original. Ver também «Contestação de ADR».

### FIN-94 — `topUp` aceita validade anterior à data do carregamento
<!-- lote 06, identificador provisório L06-11 -->
- **Área:** finanças · **Severidade:** baixo · **Estado:** confirmado no código; regra de negócio por confirmar
- **Onde:** `benefit-cards.service.ts:800-828`; `benefit-cards.controller.ts:71-78`; o teste
  `benefit-card-validity.itest.ts:74-81` usa-o (carregamento de `2026-01-02` válido até `2000-01-01`).
- **Cenário:** engano no ano (`2025-06-30` em vez de `2027-06-30`) → o saldo aparece logo como «expirado», sem
  recusa nem aviso.
- **Recomendação:** recusar `validUntil < date` (ou decidir que é permitido e dizê-lo no ADR-0017); o teste
  passaria a usar um `today` controlado em vez de uma validade no passado.

### FIN-95 — Decisão D8 (casas da moeda) não se aplica a limites de orçamento nem a limites de crédito
<!-- lote 08, identificador provisório L08-03 -->
- **Área:** finanças · **Severidade:** baixo · **Estado:** confirmado
- **Onde:** `budgets.controller.ts:14` + `budgets.service.ts:153-157`; `cards.controller.ts:14,25` + `cards.service.ts:215,280`
- **O quê:** os DTO aceitam até 6 casas (`/^\d{1,14}(\.\d{1,6})?$/`) e os serviços não chamam `assertCurrencyPrecision` (compare-se com `accounts.service.ts:199-201,309-311`). `shared/money-input.ts:4-7` declara que um montante introduzido por uma pessoa nunca tem mais casas do que a moeda.
- **Cenário:** `PUT /finance/budgets/limits` com `plannedAmount: "100.123456"`, `currency: "EUR"` → guardado; o disponível passa a mostrar frações de cêntimo. `creditLimit: "1000.5"` num cartão JPY → aceite.
- **Recomendação:** chamar `assertCurrencyPrecision` em `setLimit` e em `CardsService.create/update`.

### FIN-96 — `CardsService.create` aceita nome em branco e não o apara; `update` recusa
<!-- lote 08, identificador provisório L08-04 -->
- **Área:** finanças · **Severidade:** baixo · **Estado:** confirmado
- **Onde:** `cards.controller.ts:10` (`@Length(1, 100)`), `cards.service.ts:150-237` (sem verificação) contra `:274-275` (`CARD_NAME_EMPTY` só em `update`); em contas a verificação existe (`accounts.service.ts:190-192`)
- **Cenário:** `POST /finance/cards` com `name: "   "` → cartão e conta de passivo criados com nome de espaços; depois não se consegue guardar o formulário de edição sem mudar o nome.
- **Recomendação:** mesma regra (trim + recusa) em `create`; teste em `cards.create.spec.ts`.

### FIN-97 — Criação de contas, cartões e taxas sem chave de idempotência (extensão de FIN-02)
<!-- lote 08, identificador provisório L08-05 -->
- **Área:** finanças · **Severidade:** baixo · **Estado:** confirmado (nenhuma destas rotas lê cabeçalho ou campo de idempotência; `grep` de `idempotencyKey` em `src` não inclui estes módulos)
- **Onde:** `accounts.controller.ts:73-83`, `cards.controller.ts:46-49`, `exchange-rates.controller.ts:36-45`
- **Cenário:** resposta perdida num `POST /finance/cards` e nova tentativa → dois cartões e duas contas de passivo com o mesmo nome; uma taxa repetida fica duplicada no histórico append-only.
- **Recomendação:** tratar em conjunto com FIN-02 (ou unicidade por household+nome onde fizer sentido).

### FIN-98 — `kind` e `type` da conta não são validados em conjunto
<!-- lote 08, identificador provisório L08-06 -->
- **Área:** finanças · **Severidade:** baixo · **Estado:** confirmado (a função `create` foi lida inteira; não há cruzamento)
- **Onde:** `accounts.controller.ts:8-14`, `accounts.service.ts:171-256`
- **Cenário:** `{ kind: "LIABILITY", type: "CHECKING" }` ou `{ kind: "ASSET", type: "MORTGAGE" }` são aceites. Uma conta à ordem marcada LIABILITY deixa de poder ser conta de pagamento de cartão (`cards.service.ts:178`, `CARD_PAYMENT_ACCOUNT_NOT_ASSET`), sem forma de corrigir: `kind` não é editável (`UpdateAccountDto`).
- **Recomendação:** derivar `kind` de `type` no servidor ou recusar combinações incoerentes. O enum do DTO também oferece `CREDIT_CARD`, que o serviço recusa sempre (`:195`).

### FIN-99 — Dia de vencimento pode coincidir com o dia de fecho em meses curtos
<!-- lote 08, identificador provisório L08-07 -->
- **Área:** finanças (datas) · **Severidade:** baixo · **Estado:** confirmado por cálculo sobre `cycleClosingIn`
- **Onde:** `apps/api/src/shared/dates.ts:130-136`; DTO `cards.controller.ts:12-13` (1..31 sem relação entre os dois)
- **Cenário:** cartão com `closingDay: 30`, `dueDay: 31`. Em abril: fecho 30/04 e vencimento `resolveDayInMonth(2026, 4, 31)` = 30/04. Em fevereiro: ambos a 28. Uma compra no dia de fecho vence no próprio dia e está `OVERDUE` no dia seguinte (`statement-math.ts:69`). O mesmo com 28/29, 28/30, 28/31, 29/30, 29/31 em fevereiro.
- **Porque importa:** a propriedade «o vencimento é sempre posterior ao fecho» só é testada para 25/8 (`shared/ledger.spec.ts:146-161`).
- **Recomendação:** quando o vencimento resolvido não é posterior ao fecho, passá-lo para o mês seguinte; alargar o teste de propriedade a todos os pares (fecho, vencimento).

### FIN-100 — `pageSize` não protege limites ≤ 0 nem `NaN`
<!-- lote 08, identificador provisório L08-08 -->
- **Área:** finanças (utilitário) · **Severidade:** baixo (latente) · **Estado:** confirmado na função; hoje todos os chamadores que verifiquei validam antes (controllers de orçamentos, câmbios, inbox de documentos, faturas, importações, `ListUnassignedQuery`). Não verifiquei contratos, fornecedores e convites.
- **Onde:** `apps/api/src/shared/cursor-page.ts:17-19,27-31`
- **Cenário:** `pageSize(0)` → `take: 1`; `toCursorPage(rows, 0)` com uma linha → `items = []` e `items[-1]!.id` lança `TypeError` (500). `pageSize(-5)` → `take: -4`, que no Prisma inverte o sentido da leitura.
- **Recomendação:** `Math.max(1, …)` e recusa de não inteiros na própria função; casos no `cursor-page.spec.ts:57-61`, que só testa `undefined`, 500 e 36.

### FIN-101 — `Budget.currency` é escrita e nunca lida
<!-- lote 08, identificador provisório L08-09 -->
- **Área:** schema/migrations · **Severidade:** baixo · **Estado:** confirmado (`grep`: única referência é o `INSERT` em `budgets.service.ts:244-246`)
- **O quê:** o orçamento do mês fica com a moeda do primeiro limite criado; as linhas têm a sua própria moeda e um mês pode ter EUR e BRL. A coluna (`finance.prisma:1161`) induz em erro e não consta de FIN-22.
- **Recomendação:** juntar a FIN-22.

### FIN-102 — `cards.list` soma lançamentos de todas as moedas; contas e livro filtram pela moeda da conta
<!-- lote 08, identificador provisório L08-10 -->
- **Área:** finanças · **Severidade:** baixo (latente) · **Estado:** plausível
- **Onde:** `cards.service.ts:99-106` contra `accounts.service.ts:60-85` e `ledger.service.ts:362-366`
- **O quê:** a dívida do cartão agrupa só por `accountId`. Hoje não encontrei caminho que ponha na conta do cartão um lançamento noutra moeda: transferências de/para cartão são recusadas (`transactions.service.ts:470-481`) e o pagamento verifica a moeda (`:669`). Falta verificar importações e ajustes. Se surgir tal caminho, `GET /finance/cards` e `GET /finance/accounts` passam a mostrar saldos diferentes para a mesma conta.
- **Recomendação:** filtrar por `currency: card.currency` ou reutilizar a mesma função de saldo.

### FIN-103 — `applyReportingRates` regista só uma taxa por transação
<!-- lote 08, identificador provisório L08-11 -->
- **Área:** finanças (câmbios) · **Severidade:** baixo · **Estado:** confirmado por leitura; impacto nos relatórios plausível (não segui os consumidores de `usage`)
- **Onde:** `rate-policy.ts:75-95`
- **Cenário:** transação com linhas em BRL e USD e base EUR: as duas são convertidas, mas `used` guarda a última e `usage` declara só uma das taxas. A divulgação «taxas usadas» fica incompleta.
- **Recomendação:** acumular por linha (conjunto de taxas por transação). Em `exchange-rates.service.ts:79` a janela usa `31` literal em vez de `RATE_MAX_AGE_DAYS`.

### FIN-104 — Regras de negócio no controller de câmbios; análise manual de `limit`/`cursor` em vez de `PageQueryDto`
<!-- lote 08, identificador provisório L08-12 -->
- **Área:** finanças (estrutura) · **Severidade:** baixo · **Estado:** confirmado
- **Onde:** `exchange-rates.controller.ts:38-43` (moedas iguais, taxa zero); `exchange-rates.controller.ts:26-34` e `budgets.controller.ts:34-42` contra `shared/page-query.dto.ts`
- **O quê:** o AGENTS.md pede controllers sem regras de negócio; `ExchangeRatesService.create` chamado por outro caminho aceita taxa zero e par igual. Nas duas listagens, `limit=abc` cai em silêncio no valor por omissão, enquanto `cards/:id/unassigned-movements` devolve 400 para o mesmo erro.
- **Recomendação:** mover as duas verificações para o serviço; usar `PageQueryDto`.

### FIN-105 — Pormenores do seed
<!-- lote 08, identificador provisório L08-14 -->
- **Área:** finanças (seed) · **Severidade:** baixo · **Estado:** confirmado
- `seed.ts:579,587`: consumo calculado com `Number(a) - Number(b)`. É quantidade (kWh), não dinheiro, e os valores são inteiros; ainda assim devia usar `Decimal`.
- `seed.ts:129-678`: a criação corre fora de transação (cerca de 100 escritas sequenciais); uma falha a meio deixa a base meio semeada depois de os dados anteriores já terem sido apagados. O comentário de `:89` só é verdade para a limpeza.
- `seed.ts:351,645-662`: datas fixas (junho a outubro de 2026). O comentário «próximos meses» já é falso: em dezembro de 2026 todas as cobranças esperadas e faturas semeadas nascem vencidas.
- `seed.ts:353-363` contra `:528-560`: as despesas de eletricidade (dia 14 de junho/julho/agosto) têm os valores das faturas que vencem um mês depois e não estão ligadas a elas; as três faturas aparecem por pagar com a despesa já lançada.
- `seed.ts:133-138`: parâmetros Argon2 copiados em vez de importar `ARGON2_OPTIONS` (`platform/auth/passwords.ts:4`).
- O seed escreve transações e lançamentos diretamente pelo Prisma, sem `LedgerService` nem auditoria; fica dependente só dos CHECK da base.
- Sem dados pessoais reais: nomes de pessoas e bancos são sintéticos. Os comerciantes (`:289`, `:496`) são marcas reais de empresas, o que não viola a I5. Sem segredos além da palavra-passe de demonstração, declarada como pública.

### FIN-106 — `matchCharge` não compara o tipo do movimento com o da recorrência, e usa a primeira linha de categoria
<!-- lote 09, identificador provisório L09-12 -->
- **Área:** finanças · **Severidade:** baixa/média · **Estado:** confirmado no código do servidor; impacto plausível (não vi o que o ecrã oferece)
- **Onde:** `apps/api/src/modules/finance/recurring/recurring.service.ts:807-832`.
- **O quê:** aceita `EXPENSE` ou `INCOME` para qualquer cobrança e compara `line.amount.abs()`. Não lê o tipo da categoria da regra. `postings: { where: { categoryId: { not: null } } }` sem `orderBy`, e `line = postings[0]`.
- **Cenário:** `POST /finance/recurring/charges/:id/match` com um movimento de receita de 30 (um reembolso) contra a cobrança esperada da mensalidade de 30: a cobrança fica `MATCHED`, o aviso de ausência fecha, variação 0 %. A despesa real desse mês deixa de ser esperada. Num movimento com duas linhas de categoria, a variação é calculada sobre uma delas, indeterminada.
- **Recomendação:** recusar quando `transaction.kind` não coincide com o tipo da categoria da regra (quando existe) e quando o movimento tem mais de uma linha de categoria, como `expenseProblem` já faz nos reembolsos.
- **Teste:** `match-charge.spec.ts` só cobre a forma do `updateMany`; nenhuma regra de `matchCharge` tem teste unitário (há itests `charge-settlement`/`charge-lifecycle`, que não abri).
- **Nota de consolidação:** L04-19 (lote 04) chegou ao mesmo defeito pelos testes de integração.

### FIN-107 — `PATCH /finance/recurring/:id` aceita um nome só com espaços e grava nome vazio
<!-- lote 09, identificador provisório L09-13 -->
- **Área:** finanças · **Severidade:** baixa · **Estado:** confirmado
- **Onde:** `recurring.service.ts:399, 435`; DTO em `recurring.controller.ts:52` (`@Length(1, 120)`, sem trim); `create` recusa o mesmo caso em `recurring.service.ts:214-215`.
- **Cenário:** `{ "name": "   " }` passa a validação (3 caracteres), `input.name?.trim()` dá `''`, e a regra fica com `name = ''`. A verificação de duplicados compara com `''`. O código `RECURRING_NAME_REQUIRED` não aparece em nenhum teste.
- **Recomendação:** a mesma recusa de `create` em `update`, com teste.

### FIN-108 — A repetição com a mesma chave não compara descrição, comerciante, notas nem categoria da tarifa
<!-- lote 09, identificador provisório L09-14 -->
- **Área:** finanças · **Severidade:** baixa · **Estado:** confirmado
- **Onde:** `transactions.service.ts:1678-1684` (`findIdempotentTransaction`); para transferências `expectedCategoryId` não é passado (`:441`).
- **O quê:** o Standard §3.3 pede que «a mesma chave com outro conteúdo é recusada». A comparação cobre tipo, data, linhas de conta, categoria e valor original. Um pedido com a mesma chave e outra descrição, outro comerciante ou outra categoria de tarifa devolve o movimento antigo como êxito e os dados novos perdem-se sem aviso. `recordCardRefund` compara a descrição (`:305`), o que mostra a inconsistência.
- **Recomendação:** incluir a descrição (e a categoria da tarifa) na comparação, ou documentar que a chave só protege o efeito no livro.

### FIN-109 — `transaction.corrected` regista como `changedFields` todos os campos enviados
<!-- lote 09, identificador provisório L09-15 -->
- **Área:** finanças · **Severidade:** baixa · **Estado:** confirmado
- **Onde:** `transactions.service.ts:1337-1338`.
- **O quê:** `Object.keys(expense).filter(defined)` lista conta, categoria, montante, moeda, data e descrição em todas as correções, mesmo quando só o montante mudou. O nome do campo diz «alterados». A reconstrução histórica (I8) tem de comparar a revisão para saber o que mudou.
- **Recomendação:** comparar com o `snapshotOf(existing)` e gravar só os campos diferentes.

### FIN-110 — `refund-reads.ts`: leitura por categoria carrega todas as ligações do período; sem spec próprio
<!-- lote 09, identificador provisório L09-17 -->
- **Área:** finanças · **Severidade:** baixa · **Estado:** confirmado
- **Onde:** `apps/api/src/modules/finance/refunds/refund-reads.ts:93-122`.
- **O quê:** com `scope.categoryId`, o filtro de categoria só é aplicado ao `select` aninhado (`:108`), não ao `where` de `countedIn`; a consulta traz todas as ligações do período e descarta em memória as de outras categorias (`:115`). `loadRefundEffects` e `refundsByCategory` não têm limite (crescem com o período, na linha do FIN-20). O ficheiro não tem spec: `countedIn` (cláusula de contas ocultas), `creditCounted` e `totalPerCurrency` só são exercitados por testes de integração dos relatórios e orçamentos; não encontrei `creditCounted` em nenhum ficheiro de teste.
- **Recomendação:** pôr a categoria no `where` (`expense.postings.some.categoryId`) e um spec pequeno para `creditCounted`.

### FIN-111 — Pormenores
<!-- lote 09, identificador provisório L09-19 -->
- **Área:** finanças/testes · **Severidade:** baixa · **Estado:** confirmado
- `refunds.controller.ts:43` aceita motivo de 1 carácter; cancelar movimento e descartar cobrança pedem 3 (`transactions.controller.ts:135`, `recurring.controller.ts:76`). Mesma família do FIN-26.
- `recurring.controller.ts:17,25,58`: a constante `MONEY` existe e o mesmo regex está repetido em linha (FIN-26).
- `recurring.service.ts:891`: título do aviso com «subiu»/«desceu» fixos (FIN-25).
- `transactions.service.ts:1179`: `currency ?? 'EUR'` como recurso na apresentação.
- `prisma/finance.prisma:319-339`: `ExchangeRate` não tem `householdId`; as taxas `MANUAL` de uma transferência são linhas globais partilhadas entre casas (`transactions.service.ts:497-516`). Hoje nada as lê a não ser pela relação da linha de livro, por isso não há fuga; fica latente se alguém passar a procurar «a taxa do dia».
- `transactions-owner-filter.spec.ts:9`: a constante `MEMBERSHIP` é um id de pessoa. `refund-effects.spec.ts:100-101` soma dinheiro com `Number` e `toBeCloseTo`. `recurring-contract-term.spec.ts:66` tem um `toContain` redundante com a linha 65. `installment-purchase.spec.ts:178` tem um `toMatchObject` com `expect.anything()` redundante com as duas linhas seguintes.
- `charge-alerts.spec.ts` e `refund-guards.spec.ts` afirmam a forma exata das chamadas ao Prisma (espelho da implementação). Servem para fixar o `householdId` nos filtros; não provam comportamento.

### FIN-112 — Pesquisa por descrição na lista e na exportação não escapa `%` e `_`
<!-- lote 10, identificador provisório L10-19 -->
- **Área:** finanças (produção). **Severidade:** baixa. **Estado:** plausível (código confirmado; efeito por executar).
- **Onde:** `fin/transactions/transactions.service.ts:1066`; `fin/reports/reports.service.ts:151`.
- **O quê:** `description: { contains: filters.search, mode: 'insensitive' }` sem escape. O
  próprio projeto documenta que o Prisma não escapa (`src/shared/like.ts`) e
  `refunds.candidates` escapa à mão (`fin/refunds/refunds.service.ts:306`), com teste
  (`it/refunds.itest.ts:582-589`). A lista e a exportação CSV/JSON não.
- **Cenário:** pesquisar `100%` devolve também «Desconto 1000 algodão»; pesquisar `_` devolve
  todos os movimentos. Na exportação, o ficheiro sai com linhas a mais sem aviso.
- **Falta verificar:** correr a pesquisa (o comportamento do `contains` é inferido do `like.ts` e
  do teste REF-LIKE).
- **Recomendação:** `likeLiteral` nos dois sítios e um teste igual ao dos candidatos.
- **Nota de consolidação:** L09-16 (lote 09) reportou a mesma pesquisa sem escape em `transactions.service.ts:1066`.

### FIN-113 — `correct` sem chave de idempotência: repetir após resposta perdida devolve 400 enganador
<!-- lote 10, identificador provisório L10-20 -->
- **Área:** finanças (produção). **Severidade:** baixa. **Estado:** confirmado por leitura.
- **Onde:** `fin/transactions/transactions.service.ts:1310-1344, 1351-1359`;
  `fin/transactions/transactions.controller.ts:265-280`.
- **O quê:** a correção cancela o original e cria o substituto. Se a resposta se perder e o
  cliente repetir, o original já está `CANCELLED` e a resposta é
  `TRANSACTION_CORRECTION_NOT_SUPPORTED`. Não há efeito duplo, mas a pessoa vê «não suportado»
  para uma correção que entrou, e o cliente não recebe o id novo. A lista do FIN-02 não inclui
  esta rota. Sem teste.
- **Recomendação:** chave de idempotência, ou responder com o substituto quando o original foi
  cancelado por uma correção (o `correlationId` liga os dois).

### FIN-114 — Tabela `exchange_rates` global, escrita por transferências e nunca lida
<!-- lote 10, identificador provisório L10-21 -->
- **Área:** schema e finanças. **Severidade:** baixa. **Estado:** confirmado por `grep` (uma só utilização).
- **Onde:** `prisma/finance.prisma:319-337`; `fin/transactions/transactions.service.ts:489-518`.
- **O quê:** `ExchangeRate` não tem `householdId`. Uma transferência com câmbio faz `upsert` por
  (moedas, data, origem, taxa) e liga a posting. `grep "exchangeRate\.(find|upsert|create|…)"` em
  `src/` só encontra este `upsert`; os relatórios usam `ReportingRate` (por household). A linha
  não contém dados privados, mas é um registo partilhado entre households criado por dados
  digitados por um deles, e nada o lê. Candidato ao FIN-22 (esquema morto). Nenhum teste do lote
  o verifica.
- **Recomendação:** decidir se fica (com household) ou sai.

### FIN-115 — `pair` valida e cancela com linhas lidas antes do bloqueio
<!-- lote 11, identificador provisório L11-08 -->
- **Área:** finanças. **Severidade:** baixo. **Estado:** confirmado (por leitura); impacto limitado.
- **Onde:** `transfer-pairing.service.ts:255-261` (leitura) e `352-374` (bloqueio, `stillFree`, `cancelInTx(tx, householdId, debit, …)`).
- **O quê:** depois do `FOR UPDATE` só se reverifica `status` e reembolsos. Os objetos `debit`/`credit` passados a `cancelInTx` são os de antes da transação: o `previousState` da revisão e o `cardStatementId` usado para recalcular vêm de dados possivelmente desatualizados (por exemplo, uma recategorização ou mudança de responsável concorrente). Os montantes não mudam no lugar, por isso o valor da transferência não fica errado.
- **Recomendação:** reler os dois movimentos dentro da transação, depois do bloqueio, como fazem `cancel` e `correct`.

### FIN-116 — Taxa do emparelhamento sem verificação de casas decimais da moeda
<!-- lote 11, identificador provisório L11-09 -->
- **Área:** finanças. **Severidade:** baixo. **Estado:** plausível (caminho lido; falta confirmar que nenhuma restrição da base recusa).
- **Onde:** `transfers.controller.ts:21` (`/^\d{1,14}(\.\d{1,6})?$/`), `transfer-pairing.service.ts:301-306`, `transactions.service.ts:423-424` (a verificação D8 está em `createTransfer`, não em `createTransferInTx`).
- **Cenário:** par EUR→BRL (débito −100,00; crédito 590,00) com `feeAmount: '0.005'`. Em câmbio `pairable` só olha a sinais, contas e datas, por isso passa; ficam lançamentos de −99,995 EUR e −0,005 EUR. A soma da conta está certa, mas D8 («nunca sub-cêntimos») é contornado por esta rota.
- **Recomendação:** `assertCurrencyPrecision(fee.amount, d.currency, 'feeAmount')` em `pair`, ou mover a verificação para `createTransferInTx`.

### FIN-117 — Regras de emparelhamento em vários sítios e autorização de visibilidade só no controller
<!-- lote 11, identificador provisório L11-10 -->
- **Área:** finanças (estrutura). **Severidade:** baixo. **Estado:** confirmado.
- **Onde:** `transfer-pairing.service.ts:309-314` (regra de câmbio reescrita com `5 * DAY_MS` em vez de `CROSS_CURRENCY_WINDOW_DAYS`), `transfers.controller.ts:40-46, 66` (`assertPairVisible` e regra taxa↔categoria no controller), `transfer-pairing.service.ts:235-243` (o comentário de `pair` ficou por cima de `assertPairVisible`).
- **O quê:** `pair`/`unpair` são públicos e não recebem o `viewer`; um segundo chamador (MCP, importação) salta a visibilidade ADR-0050 sem dar por isso. O par taxa/categoria é regra de negócio no controller. `unpair` verifica `reversedAt` antes do bloqueio: com dois pedidos em simultâneo o segundo recebe `TRANSFER_UNPAIR_NOT_SUPPORTED` em vez de `TRANSFER_ALREADY_UNPAIRED` (sem dano, só o código).
- **Recomendação:** passar o `viewer` ao serviço; usar a constante; mover a leitura do par para depois do bloqueio.

### FIN-118 — `TransferPair.transferTransactionId` não é único
<!-- lote 11, identificador provisório L11-11 -->
- **Área:** schema/migrations. **Severidade:** baixo. **Estado:** confirmado.
- **Onde:** `apps/api/prisma/finance.prisma:1491-1517` (`@@index([transferTransactionId])`); `transfer-pairing.service.ts:456` (`findFirst`).
- **O quê:** nada na base impede dois pares para a mesma transferência, nem dois pares ativos para o mesmo original; `unpair` escolhe «o primeiro». Hoje só `pair` escreve, pelo que não é alcançável, mas a regra vive só no código.
- **Recomendação:** `@unique` em `transferTransactionId`.


### 1.2 Schema Prisma e migrations

Lidos linha a linha: `finance.prisma`, `core.prisma`, `schema.prisma` e as 32 migrations da área,
incluindo a `init`. Resultado de base: todas as colunas monetárias são `DECIMAL(20,6)` e as taxas
`DECIMAL(24,12)`, sem `float`/`double`; o estado final das migrations coincide com o schema em
colunas, tipos, defaults, índices e `ON DELETE`, com a exceção descrita em FIN-120.

### FIN-119 — A auditoria da plataforma depende de um enum do esquema `finance`; `core.attachments` tem FKs para tabelas de `finance`
<!-- lote 07, identificador provisório L07-01 -->
- **Área:** schema/migrations. **Severidade:** média. **Estado:** confirmado (leitura do schema e da migration; `DROP SCHEMA` não executado).
- **Onde:** `apps/api/prisma/finance.prisma:75-83` (`enum ActorType … @@schema("finance")`); `apps/api/prisma/core.prisma:356` (`AuditEvent.actorType ActorType`); `apps/api/prisma/migrations/20261223220000_multi_schema_split/migration.sql:71` (`ALTER TYPE "public"."ActorType" SET SCHEMA "finance"`) e `:20-21` (`attachments` e `audit_events` para `core`); `core.prisma:340-343` (FKs de `Attachment` para `Transaction`, `Bill`, `Contract`).
- **O quê:** depois da divisão, `core.audit_events."actorType"` é do tipo `finance."ActorType"`, e `core.attachments` tem três chaves estrangeiras para `finance.transactions`, `finance.bills` e `finance.contracts`. A plataforma passou a depender da aplicação Financeiro, o sentido inverso ao que o ADR-0052 fixa (regra 6: «Chaves estrangeiras só dentro do próprio esquema e para `core`»; secção 6: «desligar, exportar ou extrair uma aplicação passa a ser uma operação sobre um esquema»).
- **Cenário:** `DROP SCHEMA finance CASCADE` (a operação que o ADR promete tornar possível) remove a coluna `actorType` de `core.audit_events` (dependência do tipo) e as três FKs de `core.attachments`. Qualquer aplicação nova (mail, price-tracking) que queira registar o autor tem de usar um enum do Financeiro.
- **Porque importa:** desvio a uma decisão registada, introduzido pela própria migration que a implementa; `attachments` está no ADR como «a confirmar na execução» (linha 150) e ficou por confirmar. O teste que o ADR promete para a regra 6 («um teste que lê o esquema do Prisma») não o encontrei em `apps/api/src`, `apps/api/test` nem `scripts` (procura por `@@schema`/`core.prisma`; plausível que exista com outro nome).
- **Recomendação:** mover `ActorType` para `core` (`ALTER TYPE … SET SCHEMA "core"` + `@@schema("core")`, sem cópia de dados); decidir `attachments` (ou fica em `finance`, ou passa a referência polimórfica sem FK, como a regra 6 manda); escrever o teste da regra 6.

### FIN-120 — 28 restrições CHECK e 2 índices únicos parciais existem só em SQL; o schema Prisma não os conhece e nenhum teste os lista
<!-- lote 07, identificador provisório L07-02 -->
- **Área:** schema/migrations. **Severidade:** média. **Estado:** existência confirmada; consequência plausível (não corri `migrate dev`).
- **Onde (só em SQL):**
  - `20260808161500_financial_invariants/migration.sql:8-73`: `postings_exactly_one_target`, `postings_amount_not_zero`, `postings_conversion_complete`, `postings_currency_uppercase`, `financial_accounts_currency_uppercase`, `exchange_rates_rate_positive`, `cards_closing_day_range`, `cards_due_day_range`, `card_statements_period_ordered`, `installment_plans_count_positive`, `installments_sequence_positive`, `bills_period_ordered`, `budgets_period_ordered`.
  - `20261121090000_reporting_rates:14-15`; `20261122190145_investments_registry:63-66`; `20261126150000_contract_terms:14-17`; `20261126200000_bill_payments:13`; `20261126210000_financial_calendar:61-66`; `20261126230000_refund_links:42-44`; `20261126260000_bill_adjustments:20`.
  - Índices únicos parciais: `transaction_refund_links_active_pair_key` (`20261126230000_refund_links:47`) e `contract_price_versions_one_per_date` (`20261126280000_contract_price_versions:22`).
- **O quê:** nada disto está em `finance.prisma`. O `RefundLink` tem um comentário a avisar (`finance.prisma:941`); o `ContractPriceVersion` (`finance.prisma:1417-1439`) não tem nenhum, e é esse índice que impede duas versões de preço em vigor na mesma data. O CI corre `prisma migrate diff --from-url … --to-schema-datamodel prisma --exit-code` (`scripts/ci-integration.sh:23-24`) e passa: logo o Prisma não vê estes objetos, nem para os apagar nem para os repor.
- **Cenário:** uma migration futura gerada pelo Prisma que recrie uma tabela ou coluna (mudança de tipo, renomeação tratada como drop+add) perde o CHECK ou o índice parcial sem que o `migrate diff` o acuse; o CI continua verde. Não há teste que afirme a lista de restrições (procurei `pg_constraint`, `pg_indexes`, `23514` e os nomes das restrições em `apps/api/src`, `apps/api/test` e `scripts`: zero ficheiros).
- **Porque importa:** são as únicas barreiras de base de dados do livro (uma perna = conta xor categoria, montante ≠ 0) e os «backstops» de concorrência dos reembolsos e das versões de preço.
- **Recomendação:** um teste de integração que leia `pg_constraint`/`pg_indexes` de `finance` e compare com a lista esperada; comentário `///` em cada modelo com as restrições SQL que tem.

### FIN-121 — O equilíbrio do livro (soma zero por transação) não é imposto pela base de dados
<!-- lote 07, identificador provisório L07-03 -->
- **Área:** schema/migrations (finanças). **Severidade:** média. **Estado:** confirmado.
- **Onde:** `apps/api/prisma/schema.prisma:4` («Partida dobrada simplificada: Transaction + Posting[], soma sempre zero»); `20260808161500_financial_invariants/migration.sql:1-4` («Uma regra que dependa apenas de disciplina no código acaba violada») e todo o ficheiro: nenhum trigger nem restrição de soma.
- **O quê:** a migration de invariantes cobre a forma de cada perna, mas não a regra central. Em nenhuma das 43 migrations há `CREATE TRIGGER`/`CREATE FUNCTION`. A regra vive só em `ledger.service.ts`. Há duas escritas de `postings` no código de produção: `ledger.service.ts:181` (`createMany`) e `transactions.service.ts:1491` (`posting.update`, só `categoryId`).
- **Cenário:** qualquer caminho novo que faça `tx.posting.create/update` ou SQL direto com um montante errado grava um lançamento desequilibrado; a base aceita.
- **Porque importa:** o Standard §3.2 exige que «nenhum lançamento desequilibrado é aceite, nem por uma unidade mínima»; hoje isso é disciplina. Confirma a parte «CHECK do livro» do FIN-28.
- **Recomendação:** `CONSTRAINT TRIGGER … DEFERRABLE INITIALLY DEFERRED` em `postings` que verifique `SUM(amount)=0` por `transactionId` e moeda (com a regra própria das transferências entre moedas), ou corrigir os dois comentários para dizerem que a regra é da aplicação.

### FIN-122 — Onze tabelas privadas sem `householdId` e nenhuma FK garante que pai e filho são do mesmo agregado
<!-- lote 07, identificador provisório L07-04 -->
- **Área:** schema/migrations. **Severidade:** média (defesa em profundidade; não encontrei fuga). **Estado:** confirmado no schema; exploração não demonstrada.
- **Onde:** `finance.prisma`: `Posting` (481-510), `TransactionRevision` (512-529), `CardStatement` (570-603), `Installment` (640-664), `ExpectedCharge` (713-737), `BillLine` (949-971), `ImportedRecord` (1023-1064), `ReconciliationMatch` (1066-1087), `BudgetLine` (1174-1188), `CalendarEventOverride` (1402-1415); `core.prisma`: `Attachment` (328-350). `ExchangeRate` (319-340) é global, sem agregado.
- **O quê:** I1 diz «Toda a entidade privada pertence a um `household_id`» e o ADR-0052 (regra 7) repete «Toda a tabela privada tem `household_id`». Estas tabelas herdam o agregado do pai, por junção. Além disso, onde há `householdId` em ambos os lados, as FKs são simples (`id`), não compostas: a base aceita `postings.accountId` de outro agregado, `bill_payments` com `householdId` A, `billId` de B e `transactionId` de C (`20261126200000_bill_payments:20-22`), `transactions.merchantId`/`cardStatementId`/`reversalOfId` cruzados, etc. `CategorizationRule.householdId` (`finance.prisma:1128`) e `OutboxEvent.householdId` (`core.prisma:382`) nem FK para `households` têm.
- **`ExchangeRate`:** `transactions.service.ts:497-516` faz `upsert` pela chave única global; dois agregados que registem a mesma taxa no mesmo dia partilham a linha. Só contém par, data e taxa (`sourceRef` nunca é escrito), por isso não vejo dado privado exposto.
- **Porque importa:** todo o isolamento destas tabelas depende de cada consulta fazer a junção certa (é a causa estrutural do IMP-R15). Desvio a I1 e ao ADR-0052.
- **Recomendação:** não mexer em massa; nas tabelas mais lidas diretamente (`postings`, `imported_records`, `card_statements`) acrescentar `householdId` com FK composta `(householdId, id)`; dar FK a `categorization_rules.householdId`.

### FIN-123 — Únicos com coluna nula não protegem: categorias de topo e ativos sem código podem repetir-se
<!-- lote 07, identificador provisório L07-05 -->
- **Área:** schema/migrations (finanças, investimentos). **Severidade:** média. **Estado:** confirmado (semântica do PostgreSQL + código de criação).
- **Onde:** `finance.prisma:365` (`@@unique([householdId, parentId, name])`), `init/migration.sql:692`; `finance.prisma:1349` (`@@unique([householdId, assetClass, code])`), `20261122190145_investments_registry:50`.
- **O quê:** num índice único do PostgreSQL os nulos são distintos. Com `parentId` nulo (todas as categorias de topo) e com `code` nulo (CDB, LCI, fundos…) a restrição nunca dispara.
- **Cenário:** `POST` de categoria «Casa» sem pai, duas vezes → duas linhas; `categories.controller.ts:58-72` só valida o pai. É a causa de base de dados dos «nomes repetidos» do FIN-18.
- **Recomendação:** índice único parcial `("householdId", name) WHERE "parentId" IS NULL` (e equivalente para ativos, se a regra de negócio o quiser), acrescentado em SQL e listado no teste do FIN-120.

### FIN-124 — Cascatas que apagam história financeira e proveniência; regra contraditória entre tabelas irmãs
<!-- lote 07, identificador provisório L07-06 -->
- **Área:** schema/migrations. **Severidade:** média (latente). **Estado:** confirmado no schema; nenhum caminho de código as dispara hoje.
- **Onde e o quê (`ON DELETE CASCADE`):**
  - `transactions` → `postings` (`init:887`), `transaction_revisions` (`init:899`, o histórico de correções do I8), `reconciliation_matches` (`init:977`), `attachments` (`init:1010`), `bill_payments` (`bill_payments:22`), `imported_record_links` (`imported_record_links:22-23`), `benefit_top_up_links` (`benefit_top_up_links:36-39`).
  - `import_batches` → `imported_records` (`init:974`), com `transactions.importedRecordId` em `SET NULL` (`init:881`): apagar um lote apaga as linhas originais e deixa os movimentos sem origem, em silêncio.
  - `bills` → `bill_payments`, `bill_adjustments`, `discrepancies` → `review_items`; `contracts` → `contract_price_versions`; `recurring_rules` → `expected_charges` (com `transactions.expectedChargeId` em `SET NULL`); `installment_plans` → `installments`; `financial_accounts` → `cards` → `card_statements` (`init:905,914`); `households` → tudo, incluindo `audit_events` (`init:1019`).
- **Contradição:** `RefundLink` e `TransferPair` usam `NoAction` com a justificação «the application never hard deletes a transaction» (`finance.prisma:936-939, 1511-1514`). Se é verdade, as cascatas acima não servem para nada; se deixar de ser, apagam o livro e o histórico sem erro.
- **Verificação:** em `apps/api/src` (sem testes) os únicos `delete`/`deleteMany` do Prisma em finanças são `categorizationRule`, `calendarEvent`, `billPayment`, `budgetLine` e `expectedCharge` futuros `EXPECTED`. Não há `transaction.delete`, `importBatch.delete`, `bill.delete`, `contract.delete`, `financialAccount.delete` nem `household.delete`.
- **Porque importa:** I8. A barreira é uma convenção; um `DELETE` manual, um script de limpeza ou uma funcionalidade futura apagam proveniência sem aviso. Confirma e alarga o IMP-R12.
- **Recomendação:** `RESTRICT`/`NoAction` nas FKs que guardam livro, histórico e proveniência (`postings`, `transaction_revisions`, `imported_records`, `bill_payments`, `bill_adjustments`, `contract_price_versions`), deixando a cascata só a partir de `households`.

### FIN-125 — `transfer_pairs` sem nenhuma restrição, ao contrário de `transaction_refund_links`
<!-- lote 07, identificador provisório L07-07 -->
- **Área:** schema/migrations (importação/transferências). **Severidade:** baixa. **Estado:** confirmado no SQL; corrida plausível (o serviço bloqueia as três transações por `FOR UPDATE`).
- **Onde:** `20261222171222_transfer_pairs/migration.sql:2-35`; `finance.prisma:1491-1520`.
- **O quê:** sem índice único parcial «um par ativo por débito / por crédito / por transferência», sem CHECK de transações distintas, sem CHECK `(reversedAt IS NULL) = (reversalReason IS NULL)`, sem índices em `debitTransactionId`/`creditTransactionId`, e as colunas `UUID[]` ficaram nuláveis. A tabela irmã tem os três CHECK e o índice parcial «Backstop for the row locks» (`refund_links:42-47`). `unpair` usa `findFirst` por `transferTransactionId` (`transfer-pairing.service.ts:456`), o que só é determinístico se houver um par por transferência.
- **Recomendação:** copiar o padrão dos reembolsos: único parcial `("transferTransactionId") WHERE "reversedAt" IS NULL` e os CHECK.

### FIN-126 — Tabelas, colunas e valores de enum mortos (para além de FIN-22 e IMP-R13)
<!-- lote 07, identificador provisório L07-08 -->
- **Área:** schema/migrations. **Severidade:** baixa. **Estado:** confirmado por grep em `apps/api/src` sem testes (zero ocorrências, salvo indicação).
- **Tabelas:** `outbox_events` (`core.prisma:380-401`): nenhuma referência em todo o repositório fora do schema e das migrations; o `current-state` diz «Eventos podem ser escritos; nada os consome», mas nada os escreve. `reconciliation_matches`: só três `create` (`imports.service.ts:796`, `import-linking.ts:137`, `import-card-payments.ts:166`), nenhuma leitura.
- **Colunas nunca escritas nem lidas:** `Institution.bic`, `Institution.website`; `FinancialAccount.accountNumber`, `branchCode`, `routingNumber`; `ExchangeRate.sourceRef`; `Category.color`; `CategorizationRule.matchField` (tem default `description`, nunca lido: a regra não sabe sobre que campo atua); `Transaction.bookedDate`, `originalTimestamp`, `originalTimezone` (só copiadas para o snapshot em `transaction-snapshot.ts:10-12,51`, nunca escritas).
- **Já reconhecidas no `current-state` (linhas 172-176), confirmo:** `bills.isPaid`, `financial_accounts.ownerMembershipId` (mantém índice, FK e relação `ownedAccounts`), `transactions.billId`.
- **Valores de enum nunca escritos:** `TransactionKind.OPENING_BALANCE`; `TransactionStatus.RECONCILED`; `Provenance.RAW`, `USER_CORRECTED`, `RULE_DERIVED`, `AI_DERIVED` (uma correção não marca `USER_CORRECTED`); `ActorType.RULE`, `INTEGRATION`; `RateSource.PROVIDER`; `DiscrepancyType.NEW_CHARGE`, `POSSIBLE_DUPLICATE`, `OUT_OF_CYCLE`, `UNMATCHED_PAYMENT`; `ImportStatus.ABANDONED`; `MatchState.UNMATCHED`.
- **Recomendação:** uma migration de limpeza para o que não tem plano; para o resto, um comentário `/// unused` no schema.

### FIN-127 — CHECKs e tipos em falta em colunas monetárias e de domínio
<!-- lote 07, identificador provisório L07-09 -->
- **Área:** schema/migrations. **Severidade:** baixa. **Estado:** confirmado no SQL (a aplicação valida a maioria na entrada).
- `contract_price_versions` não tem nenhum CHECK (`contract_price_versions:2-17`), embora `contracts` tenha `contracts_discount_positive` e `contracts_tolerance_not_negative` para as mesmas colunas; é a tabela de versões que a auditoria de contratos lê.
- Sem sinal nem intervalo: `installments.amount`, `installment_plans.principalAmount`/`financedAmount`, `card_statements.totalAmount`/`paidAmount`/`creditBroughtForward`/`creditApplied`, `budget_lines."plannedAmount"`, `contracts."contractedAmount"`, `recurring_rules."dayOfMonth"` (1–31), `"toleranceDays"`, `"variancePercent"`.
- Pares por garantir: `transactions."originalAmount"` ⇔ `"originalCurrency"`; `bill_adjustments."revokedAt"` ⇔ `"revokeReason"`; `expected_charges."dismissedAt"` ⇔ `"dismissReason"`.
- Maiúsculas da moeda só em `postings` e `financial_accounts`; faltam em `cards`, `bills`, `installments`, `recurring_rules`, `contracts`, `budgets`, `budget_lines`, `transaction_refund_links`, `imported_records."parsedCurrency"`.
- Texto livre onde há um conjunto fechado: `document_inbox_items.status`/`source` (`VARCHAR(16)`), `review_items.kind`, `bill_lines."lineType"`, `categorization_rules."matchType"`, `benefit_top_up_links."matchKind"`, `import_batches.format`.
- `transactions."idempotencyKey"` é único global (`init:710`); a separação por agregado é um prefixo posto em cada chamador (`transaction:${householdId}:…`, `import:${record.id}`, `inbox-${id}`), enquanto `calendar_events` usa `(householdId, idempotencyKey)`. Duas convenções.
- `reporting_rates` sem único por `(householdId, par, referenceDate)`: aceita duas taxas para o mesmo dia (a tabela é só de acrescento; confirmar que a leitura desempata por `createdAt`).

### FIN-128 — `bill_payments` não guarda quem desfez nem porquê; a linha é apagada
<!-- lote 07, identificador provisório L07-10 -->
- **Área:** schema/migrations (finanças). **Severidade:** baixa. **Estado:** confirmado.
- **Onde:** `finance.prisma:873-893`; `contract-audit.service.ts:180` (`tx.billPayment.delete`).
- **O quê:** `RefundLink`, `BillAdjustment` e `TransferPair` anulam-se com data, autor e motivo; a ligação pagamento↔fatura apaga-se. Depois de desfeita, o montante que esteve imputado só existe no registo de auditoria (que guarda nomes de campos, não valores). Base estrutural do item «`unlinkPayment` sem motivo» do FIN-27.

### FIN-129 — FKs e pesquisas sem índice; relação 1:1 cartão↔conta sem único
<!-- lote 07, identificador provisório L07-11 -->
- **Área:** schema/migrations. **Severidade:** baixa. **Estado:** confirmado no SQL; impacto não medido.
- Sem índice: `transactions."merchantId"`, `"responsiblePersonId"`, `"billId"`; `cards."accountId"`, `"paymentAccountId"`; `installments."cardStatementId"`; `discrepancies."billId"`; `bills."contractId"`; `recurring_rules."contractId"`; `import_batches."accountId"`; `transfer_pairs` débito/crédito; `review_items ("subjectType","subjectId")`, que é a chave da deduplicação de alertas (FIN-17).
- `postings` só tem índices simples por `transactionId`, `accountId`, `categoryId`: saldos e relatórios percorrem todas as pernas da conta (FIN-20).
- `cards."accountId"` não é único, mas `cardOfAccount` (`cards.service.ts:384-389`) usa `findFirst` e assume um cartão por conta. Hoje é verdade por construção (`create` cria sempre conta nova, `cards.service.ts:166-213`).
- `installments_dueDate_status_idx` e `expected_charges_dueDate_status_idx` começam por `dueDate` em tabelas sem `householdId`.

### FIN-130 — Pormenores das migrations
<!-- lote 07, identificador provisório L07-12 -->
- **Área:** schema/migrations. **Severidade:** baixa. **Estado:** confirmado por leitura.
- Carimbos repetidos: `20261219100000_*` (2), `20261219120000_*` (3), `20261224100000_*` (2), `20261224120000_*` (2). A ordem fica alfabética pelo nome; hoje são independentes, mas contradiz «um PR com migration aberto de cada vez» (Standard §7).
- `20261126200000_bill_payments:26-31`: o backfill usa `id = t."id"`; uma transação com duas pernas de categoria positivas na moeda da fatura daria duas linhas com a mesma PK e a migration falharia. Só relevante em bases com dados anteriores a 26/11.
- `20261126290000_imported_record_links:27-33`: o backfill reconhece pares por texto em português nas notas (`LIKE 'Emparelhadas como transferência (%'`) e `position(id IN notes)`. Frágil, e amarra dados a um texto de interface (FIN-25).
- `gen_random_uuid()` (UUID v4) nos dois backfills (`contract_price_versions:33`, `imported_record_links:28`), contra o ADR-0012 (UUIDv7 gerado pela aplicação). Sem efeito funcional.
- `schema.prisma:1-11`: o cabeçalho ainda diz «Home ERP — schema financeiro» e lista decisões do Financeiro, num ficheiro que só tem gerador e ligação.
- `multi_schema_split`: sem guarda nem `IF EXISTS`; toma `ACCESS EXCLUSIVE` em 57 tabelas numa transação. Aceitável com a API parada (o entrypoint migra antes de arrancar). O desfazer é o restauro; não há migration inversa.


---

## 2. Investimentos

O módulo (`fin/investments/`, 592 linhas com o spec) é só cadastro de carteiras e ativos, como o
`current-state` descreve. Foi lido por inteiro, com o ADR-0015, a migration e os dois testes de
integração.

### INV-01 — Investimentos (cadastro): pormenores
<!-- lote 01, identificador provisório L01-11 -->
- **Área:** investimentos. **Severidade:** baixo. **Estado:** confirmado.
- `assets.service.ts:30-47,58-73` e `portfolios.service.ts:21-51`: as respostas são linhas Prisma (incluem `householdId`); o próprio itest afirma `found[0].householdId`. Ver FIN-03.
- `assets.service.ts:49-78`: sem chave de idempotência; ativos sem código (CDB, LCI, LCA, Tesouro, fundos) não têm unicidade nenhuma, logo um POST repetido por resposta perdida cria dois CDB iguais. Carteiras e ativos cotados estão protegidos pelo índice único.
- Unicidade sensível a maiúsculas: `investment_portfolios(householdId, name)` aceita «Carteira» e «carteira» (os fornecedores não); códigos de classes não cotadas não são normalizados («CDB-1» ≠ «cdb-1»).
- `assets.service.ts:99-115` e `portfolios.service.ts:64-85`: `changedFields` são os campos enviados, não os alterados; reenviar o mesmo valor audita uma alteração.
- `assets.service.ts:37`: `contains` do Prisma não escapa `%`/`_` (`q=_` devolve tudo). Inofensivo (filtrado por household), mas incoerente com `likeLiteral`.
- `investments.controller.ts:9-11`: lista de classes repetida à mão em vez de vir do enum do Prisma (três sítios: controller, `asset-rules.ts`, migration).
- Listagens sem paginação (cadastro pequeno; aceitável hoje).


---

## 3. Importação, armazenamento e trabalhos em segundo plano

O código de `fin/imports/` foi lido por inteiro no dia 1. Estes achados vêm da leitura integral
dos specs e dos testes de integração contra esse código, de `platform/storage`, de `platform/jobs`
e dos ADR-0010, 0011, 0032 e 0049.

### IMP-R19 — ADR-0011 (outbox) está aceite mas não existe em código: tabela morta e efeitos duráveis em promises/timers do processo
<!-- lote 12, identificador provisório L12-01 -->
- **Área:** importação / estrutura. **Severidade:** médio. **Estado:** confirmado.
- **Onde:** `apps/api/prisma/core.prisma:380-400` (`OutboxEvent`); `fin/imports/imports.service.ts:412-415, 459-466`; `fin/imports/imports.controller.ts:143-149`; `platform/storage/orphan-collection-scheduler.ts:31-35`.
- **O quê:** `grep` por `outboxEvent|OutboxEvent|SKIP LOCKED` em `apps/api/src` não devolve nenhum uso: a tabela `outbox_events` (com índice) nunca é escrita nem lida, não há worker, nem `worker.ts`. O ADR-0011 nomeia expressamente «processamento de ficheiros importados, deteção de duplicados, recálculos» como efeitos que passam pela outbox, com evento escrito na mesma transação, retentativas e fila de falhados. O que existe: a confirmação de importação é `const run = this.confirmInBackground(...); run.catch(() => undefined)`; a reauditoria é `run.then(...)` no controller; o coletor de órfãos é um `setInterval`.
- **Cenário:** resposta 202 enviada, o processo reinicia a meio: `onModuleInit` marca o lote `FAILED/IMPORT_CONFIRMATION_INTERRUPTED`; as `selections` (categorias e declarações escolhidas pela pessoa) só existiam em memória e perdem-se se o browser já fechou. Não há retentativa nem registo da intenção.
- **Porque importa:** desvio a uma decisão registada como «Aceite»; as propriedades exigidas (pelo menos uma vez, retentativas, sem perda silenciosa) não se verificam em nenhum efeito secundário.
- **Recomendação:** ou implementar o mínimo (escrever o evento na transação que reclama o lote, um consumidor em processo com `FOR UPDATE SKIP LOCKED`), ou substituir formalmente o ADR-0011 e retirar a tabela. Ver «Contestação de ADR».

### IMP-R20 — Reauditoria de faturas após importação de estornos é uma promise solta no controller
<!-- lote 12, identificador provisório L12-02 -->
- **Área:** importação / finanças. **Severidade:** médio. **Estado:** confirmado o caminho; a consequência concreta numa fatura é plausível (não segui `reauditAfterRefundChange` até ao fim, `fin/contracts/contract-audit.service.ts:345+`).
- **Onde:** `fin/imports/imports.controller.ts:141-149`.
```ts
run.then(
  () => this.audit.reauditAfterRefundChange(householdId, reversed).catch(logFailure(this.logger, 're-audit after import failed')),
  () => undefined,
);
```
- **Cenário:** a confirmação termina e grava `DONE`/`CONFIRMED`; a reauditoria falha (base indisponível) ou o processo morre antes de ela correr. Fica só uma linha de log. O lote já está `CONFIRMED`, `startConfirm` recusa novo arranque (`imports.service.ts:399`), logo nada volta a disparar a reauditoria: o estado de pagamento das faturas ligadas aos débitos estornados fica como estava.
- **Recomendação:** fazer a reauditoria dentro de `confirmInBackground`, antes de gravar `DONE`, ou registá-la como evento durável (IMP-R19). `imports-controller-confirm.spec.ts` não tem nenhum caso com `reversalOfTransactionId` (usa `selections: []`, linha 32).

### IMP-R21 — `put` não é durável nem atómico, e a verificação de integridade na releitura falha em silêncio
<!-- lote 12, identificador provisório L12-05 -->
- **Área:** storage. **Severidade:** médio. **Estado:** plausível para a perda por corte de energia (depende do sistema de ficheiros); confirmado para o silêncio na releitura.
- **Onde:** `platform/storage/filesystem-storage.ts:23-41`; `fin/imports/import-preview.ts` (`rereadErrors`, bloco `try` que lê o blob e compara o `sha256`).
- **O quê:** escreve diretamente no nome final com `open(target,'wx')` + `writeFile` + `close`, sem `fsync` do ficheiro nem da pasta e sem ficheiro temporário + `rename`. A linha `FileObject` é confirmada pelo PostgreSQL (com fsync) logo a seguir. Depois de um corte de energia pode existir a linha e um blob vazio ou truncado: o «original imutável» (I8, ADR-0010) perdeu-se. A limpeza em `catch` cobre erros de escrita, não a morte do processo.
- **Agravante confirmado:** `rereadErrors` devolve `none` tanto quando `storage.get` falha como quando o `sha256` não bate, sem log; um original corrompido é indistinguível de «ficheiro antigo». `StoragePort.checksum` e `exists` não têm nenhum chamador em produção.
- **Recomendação:** escrever para `<key>.tmp`, `fsync`, `rename`, `fsync` da pasta; registar (log + alerta) qualquer divergência de checksum.

### IMP-R22 — Metadados do ficheiro errados para OFX e PDF (desvio ao ADR-0010)
<!-- lote 12, identificador provisório L12-06 -->
- **Área:** importação / storage. **Severidade:** baixo a médio. **Estado:** confirmado.
- **Onde:** `fin/imports/imports.service.ts:259-270, 277-278`.
- **O quê:** `mimeDeclared: 'text/csv'` e `format: 'csv'` são fixos, mesmo quando `detected` é `ofx` ou `pdf`; `mimeDetected` nunca é preenchido na importação (em `platform/attachments/attachments.service.ts:107-108` é). O ADR-0010 exige «MIME declarado e MIME detetado». É a mesma raiz do IMP-R01: nada no lote diz que o blob é OFX/PDF, e a releitura trata-o como CSV.
- **Recomendação:** guardar o formato detetado no `FileObject` e no lote.
- **Nota de consolidação:** L13-11 (lote 13) reportou os mesmos metadados fixos.

### IMP-R23 — `startConfirm`: o estado `CONFIRMED` é verificado fora da reclamação; um segundo pedido tardio transforma um `DONE` em `FAILED` e apaga o resultado
<!-- lote 13, identificador provisório L13-05 -->
- **Área:** importação (produção). **Severidade:** baixo (janela curta, não mexe em movimentos).
  **Estado:** confirmado por leitura; não executado.
- **Onde:** `fin/imports/imports.service.ts:394-411` e `441-450`.
```ts
const batch = await this.prisma.importBatch.findFirst({ where: { id: batchId, householdId }, select: { status: true } });
if (batch.status === 'CONFIRMED') throw new BadRequestException({ messageCode: 'IMPORT_ALREADY_CONFIRMED' });
const claimed = await this.prisma.importBatch.updateMany({
  where: { id: batchId, householdId, confirmationState: { not: 'RUNNING' } },
  data: { confirmationState: 'RUNNING', ..., confirmationError: null, confirmationResult: Prisma.DbNull },
});
```
- **Cenário:** pedido 2 lê `status = PREVIEWED` enquanto a execução 1 ainda corre; a execução 1
  termina (`status = CONFIRMED`, `confirmationState = DONE`, resultado gravado); o `updateMany` do
  pedido 2 encontra `DONE` (≠ `RUNNING`), repõe `RUNNING`, zera `confirmationDone` e **apaga
  `confirmationResult`**; `confirm` lança `IMPORT_ALREADY_CONFIRMED` (linha 538) e o `catch`
  grava `FAILED / IMPORT_ALREADY_CONFIRMED`. Quem recebeu 202 do pedido 1 e consulta
  `GET .../confirmation` vê uma falha de uma importação que foi concluída, sem o resultado.
- **O teste não o vê:** `it/import-background-confirmation.itest.ts:88-98` só afirma
  `refused.length <= 1` e 6 movimentos; não lê `confirmationState` nem `confirmationResult` no fim.
- **Recomendação:** pôr `status: { not: 'CONFIRMED' }` no `where` da reclamação (e distinguir os
  dois motivos de `count === 0`); no teste, afirmar `state === 'DONE'` e `result.imported === 6`
  depois das duas chamadas, em várias rondas.

### IMP-R24 — Reler um lote marca as linhas já importadas como «talvez duplicado» do seu próprio movimento
<!-- lote 13, identificador provisório L13-09 -->
- **Área:** importação (produção). **Severidade:** baixo. **Estado:** comportamento confirmado por
  leitura; efeito no ecrã plausível (não abri `apps/web`).
- **Onde:** `fin/imports/import-preview.ts:139-185`.
- **O quê:** o «sinal fraco» procura lançamentos da conta com o mesmo valor a ±3 dias e não exclui
  o movimento que a própria linha criou. Para uma linha importada, a regra de duplicados dá `NEW`
  (as cópias `sameBatch` não contam como anteriores, `duplicate-rule.ts:110-114`), `similar`
  encontra o lançamento da própria linha, e o veredicto passa a `PROBABLE` com
  `IMPORT_REASON_SAME_AMOUNT_NEARBY`. `free` exclui-o (`holdsLineOf`), por isso não há
  `linkCandidate`, mas o veredicto e o motivo saem errados.
- **Cenário:** lote com três linhas, uma recusada por falta de categoria; a pessoa reabre a
  pré-visualização para a corrigir: as duas linhas já importadas aparecem como «mesmo valor perto».
- **O teste não o vê:** todos os testes que releem um lote confirmado olham só para `destination`
  (`import-declarations:365-369`, `import-line-refusal:75-83`, `import-duplicates:353-359`).
- **Recomendação:** excluir do `similar` as transações com `importedRecordId` ou ligação a linhas
  deste lote (ou saltar o sinal fraco quando `record.isImported`); afirmar `verdict` num dos testes.

### IMP-R25 — `rereadErrors` engole falhas do armazenamento e a soma errada do original sem registo
<!-- lote 13, identificador provisório L13-10 -->
- **Área:** importação (produção). **Severidade:** baixo. **Estado:** confirmado.
- **Onde:** `fin/imports/import-preview.ts:435-443`.
- **O quê:** `storage.get` a falhar (disco, permissões) e `sha256` diferente do guardado devolvem
  ambos o mapa vazio, sem `logger`. O original preservado (ADR-0010) pode estar ilegível ou
  alterado e a aplicação nunca o diz; a pré-visualização só perde o detalhe dos erros.
- **Testes:** `it/import-preview.itest.ts:77-82` fixa o *fallback* (correto), mas nada afirma que
  a falha fica visível; o substituto nulo de IMP-T16 depende deste silêncio.
- **Recomendação:** `logFailure` no `catch` e um aviso distinto para soma divergente.

### IMP-R26 — `platform/jobs` é código morto: fila em memória «de referência» sem adaptador nem utilizador
<!-- lote 12, identificador provisório L12-03 -->
- **Área:** estrutura / testes. **Severidade:** baixo. **Estado:** confirmado.
- **Onde:** `platform/jobs/in-memory-job-queue.ts:14-56`, `retry-policy.ts`, e os dois specs.
- **O quê:** `InMemoryJobQueue`, `retryDelayMs` e `MAX_ATTEMPTS` só são importados pelos seus próprios specs. O comentário diz «The PostgreSQL adapter must keep the same rules», mas esse adaptador não existe. O modelo diverge do `OutboxEvent` do schema (`status` vs `processedAt/failedAt`; constante `MAX_ATTEMPTS` vs coluna `maxAttempts`). Como referência tem lacunas que um adaptador herdaria: um trabalho `running` nunca é recuperado se quem o reclamou morrer (não há prazo de visibilidade); `fail()`/`complete()` aceitam qualquer estado (um `complete` tardio ressuscita um `dead` para `done`; `fail` num `queued` reagenda sem tentativa).
- **Testes:** `job-queue.spec.ts:20-34` avança sempre 61 min e nunca tenta reclamar antes do recuo, logo `runAfter = now` passaria; `retry-policy.spec.ts:15-17` afirma que a constante é 5.
- **Recomendação:** remover até haver utilizador, ou implementar o adaptador com o IMP-R19. O ADR-0052 §8 (linhas 221-225) descreve `platform/jobs` no presente como fila em PostgreSQL com processo worker, o que não é verdade.

### IMP-R27 — O coletor de órfãos só corre após 24 h seguidas de processo vivo
<!-- lote 12, identificador provisório L12-04 -->
- **Área:** storage. **Severidade:** baixo. **Estado:** confirmado.
- **Onde:** `platform/storage/orphan-collection.module.ts:9-11, 22`; `orphan-collection-scheduler.ts:31-35`.
- **O quê:** `scheduler.start(ONE_DAY_MS)` é um `setInterval` sem execução inicial nem registo da última corrida. Com um reinício diário (atualização, backup/restauro, reboot nocturno) o coletor nunca corre e ninguém o nota: não há métrica nem alerta, só um log quando corre.
- **Recomendação:** correr uma vez pouco depois do arranque (a graça de 24 h por blob já protege importações em curso) ou guardar a data da última corrida.

### IMP-R28 — Auditoria `storage.orphan_removed` é escrita antes de apagar e repete-se quando o apagar falha
<!-- lote 12, identificador provisório L12-07 -->
- **Área:** storage. **Severidade:** baixo. **Estado:** confirmado (compromisso documentado no próprio código, `orphan-collector.ts:47-51`).
- **O quê:** se `storage.delete` falhar de forma persistente (permissões), cada corrida grava mais um evento «removed» para um blob que continua no disco. A auditoria afirma o que não aconteceu.
- **Recomendação:** nome de ação que diga a intenção (`orphan_removal_started`) ou segundo evento de resultado.

### IMP-R29 — Pormenores do storage
<!-- lote 12, identificador provisório L12-08 -->
- **Área:** storage. **Severidade:** baixo. **Estado:** confirmado, salvo indicação.
- `filesystem-storage.ts:51-58`: `exists` engole qualquer erro (EACCES, EIO, chave inválida) e responde `false`.
- `filesystem-storage.ts:25`: a pasta do household é criada com o modo por omissão; só o ficheiro tem `0o600`.
- `orphan-collector.ts:71`: só percorre households existentes na base; a pasta de um household apagado (as linhas `FileObject` caem por cascata, `core.prisma:318`) nunca é limpa. Latente: não encontrei rota que apague households (plausível).
- `storage.port.ts:19`: o método `list` não está no ADR-0010 («interface de cinco métodos»).
- `storage.module.ts:10` e `platform/instance/installation.ts:21` repetem o valor por omissão `data/files`.
- **Sem achado** nas perguntas do pedido: travessia de diretórios (ambos os segmentos validados por regex de UUID antes de qualquer `join`, e `list` ignora nomes que não sejam UUID); coletor a apagar ficheiros referenciados (só `FileObject.storageKey` guarda chaves, cada chave é nova por upload, a graça é de 24 h, comparação por household, pára durante manutenção); fugas de descritores (`close` em `finally`).

### IMP-R30 — Ordem de bloqueios da importação só existe num comentário; o ADR-0049 remete para um ADR que não trata do assunto
<!-- lote 12, identificador provisório L12-15 -->
- **Área:** estrutura / documentação. **Severidade:** baixo. **Estado:** confirmado.
- **Onde:** `fin/imports/imports.service.ts:656-658`; `fin/imports/import-ledger-guards.ts:78-96`; `docs/decisions/ADR-0049…md:75`; `docs/decisions/ADR-0027…md` (decisão 2).
- **O quê:** a ordem «1 fila de importação, 2 linha do movimento, 3 categoria de benefício, 4 cartão, 5 linha da conta» não está em nenhum ADR (pesquisa em `docs/` só encontra um harness de QA). O Standard §3.3 pede que a ordem seja «única e escrita»; o ADR-0027 não lista a fila de importação, o bloqueio consultivo do cartão nem a linha da conta. O ADR-0049 diz que a reversão segue o ADR-0027 «e o ADR-0032», mas o ADR-0032 só trata de pertenças, ligações de recuperação e sessões.
- **Resposta às perguntas do pedido:** o ADR-0032 não impõe ordem nenhuma sobre linhas financeiras, logo nem o emparelhamento nem a importação o podem violar. Contra o ADR-0027 (passo 4: movimentos `FOR UPDATE` por ordem de id), `pair` (`fin/transfers/transfer-pairing.service.ts:352-354`) e `unpair` (`:461-463`) cumprem, por leitura. A importação toma movimento → cartão → conta nos três caminhos (`imports.service.ts:659-673`, `import-linking.ts:94-96`, `import-card-payments.ts:105-114`). Não encontrei inversão nova além do FIN-07; não é uma verificação exaustiva (não segui `cancelInTx` nem o livro).
- **Recomendação:** acrescentar os bloqueios da importação à lista do ADR-0027 e corrigir a referência no ADR-0049.


---

## 4. Qualidade dos testes

A suite **não foi executada**. Ao contrário do dia 1, os testes foram lidos por inteiro: todos os
specs de finanças e importação e todos os testes de integração da área (lista na secção 8).

### 4.1 Finanças

### FIN-T08 — Dinheiro afirmado com `Number` e `toBeCloseTo` nos specs de relatórios
<!-- lote 02, identificador provisório L02-T1 -->
- **Área:** testes. **Severidade:** médio. **Estado:** confirmado por leitura.
- **Onde:** `apps/api/src/modules/finance/reports/acceptance-month.spec.ts:56-58,63-65,76`; `reports.spec.ts:65-66,188-200,205-206,236-237,285-292,412,422,459-461,476-481`; `annual-report.spec.ts:159-169`.
- **O quê:** o «teste de aceitação» do mês compara `Number(eur.expenses)` com `900 + 120.4 + 80.1 + 60 + 10.5 - 15` por `toBeCloseTo(…, 2)`: um erro de meio cêntimo, ou de arredondamento a seis casas, passa. O Standard §3.2 pede equilíbrio ao cêntimo e oráculo independente; aqui o oráculo é aritmética em vírgula flutuante. `toBeCloseTo(Number(r.net), 6)` na linha 76 compara dois valores do próprio código.
- **Recomendação:** afirmar as strings exatas (`'1156.000000'`), como já fazem `calendar.spec.ts` e parte de `annual-report.spec.ts`.

### FIN-T09 — Os testes da projeção não conseguem apanhar o FIN-29
<!-- lote 02, identificador provisório L02-T2 -->
- **Área:** testes. **Severidade:** médio. **Estado:** confirmado por leitura.
- **Onde:** `apps/api/src/modules/finance/calendar/calendar.spec.ts:312-323` (linha `PAID` com `countsInTotal: true`, estado que o serviço nunca produz, somada a `outgoing: '850.500000'`); `:264-288` (nenhuma linha `PAID` em `projectionRows`); `apps/api/test/integration/calendar.itest.ts:235-267,708-748` (só linhas por pagar; `realized` afirmado apenas como `'0.000000'`; `eur.some(...)` na linha 262 é uma asserção fraca).
- **Recomendação:** nos unitários, passar as linhas por `withTerminalStatusFlags` antes de agregar; na integração, pagar a fatura e casar o salário e afirmar `planned`, `realized`, `incoming` e `outgoing`.

### FIN-T10 — Isolamento dos relatórios provado por inspeção do `where` de um mock
<!-- lote 02, identificador provisório L02-T3 -->
- **Área:** testes. **Severidade:** baixo (mesma família do IMP-T03, mais leve: o mock não reimplementa a consulta, só guarda os argumentos). **Estado:** confirmado por leitura.
- **Onde:** `reports.spec.ts:121-146,239-241,309-320`; `annual-report.spec.ts:99-116`; `balances.spec.ts:48-65`; `export-csv.spec.ts:34-62,118-129,206-223`.
- **O quê:** falham se alguém retirar `householdId` do `where`, mas não provam que outro agregado nada recebe. Para a exportação existe teste real (`transfer-rows.itest.ts:113-124`, fora do lote, lido em parte). Não verifiquei se há teste negativo real para `monthly`, `annual` e `balances` fora do lote; no lote não há.

### FIN-T11 — Lacunas em `calendar.itest.ts`
<!-- lote 02, identificador provisório L02-T4 -->
- **Área:** testes. **Severidade:** baixo. **Estado:** confirmado por leitura.
- Sem caso para: terminar série com exceção movida para o futuro (FIN-33); repor ocorrência e depois mudar a série (FIN-34); mesma chave com outro montante (FIN-56); carregamento parcial (`PARTIALLY_PAID`) e carregamento no mês seguinte; fatura de cartão com crédito aplicado; pares em conflito (`setOccurrence` contra `deleteManual`, `updateManual` de série contra `setOccurrence`), na linha do FIN-T06. O teste 7 cobre bem a mesma operação repetida (`Promise.all` de três marcações, duas linhas de auditoria).
- Todos os testes chamam o serviço diretamente com `role: 'OWNER'` (como o IMP-T08). Há um ficheiro HTTP (`test/integration/http/benefits-bills-calendar-http.itest.ts`) que vi só por pesquisa, não li.
- O rótulo `'CAL-OVERDUE'` é usado em dois testes (`:103` e `:399`).

### FIN-T12 — Pormenores dos restantes specs
<!-- lote 02, identificador provisório L02-T5 -->
- **Área:** testes. **Severidade:** baixo. **Estado:** confirmado por leitura.
- `household-today.itest.ts:110` afirma só `accounts.length > 0`; `:128` só `toContain('month,2026-01')`; os controllers são chamados diretamente (sem pipes nem guards) com `userId: 'user-owner'`, que não é UUID. O calendário só entra por via do painel.
- `acceptance-month.spec.ts:5` cita «(I3)» para dados sintéticos; o invariante é o I5. `tx('TRANSFER', …)` e `tx('CARD_PAYMENT', …)` criam uma linha sem conta nem categoria, forma que o livro não tem.
- `reports.spec.ts:455` chama `march` a uma data de novembro.
- `conversion-policy.spec.ts` afirma a constante `RATE_MAX_AGE_DAYS === 31` e uma frase do catálogo: deteta alterações, não comportamento.
- `export-csv.spec.ts` não tem casos para `;`, `\r`, nem para células de texto começadas por `+`, `-`, `@` ou tabulação (só `=`).
- `fiscal-catalogue.spec.ts` é estrutural, adequado a dados de referência.

### FIN-T13 — `document-inbox-http.itest.ts`: asserções que não distinguem o guard do «não encontrado»
<!-- lote 01, identificador provisório L01-T1 -->
- **Área:** testes. **Severidade:** médio. **Estado:** confirmado.
- **Onde:** `apps/api/test/integration/http/document-inbox-http.itest.ts:90-101`, `:72-76`, `:29-33`.
- `:95-100`: «keeps a read-only credential away from approvals» afirma só `status >= 400` com um id aleatório. Se o guard deixasse passar a credencial, o serviço responderia 404 e o teste continuava verde. Tem de exigir 403 (`AUTH_CREDENTIAL_READ_ONLY`) e, de preferência, usar um item pendente real e confirmar que nenhuma transação foi criada.
- `:92-93`: `>= 400` para a leitura da pilha (este consegue falhar, mas devia ser 403 exato).
- `:75`: `toBeLessThan(300)`; não verifica o corpo (`status: 'PENDING'`, `duplicate`).
- `:29-33`: o título diz «answering the first page», mas a pilha está vazia e o código devolve página vazia para cursor inválido: o teste não distingue os dois comportamentos.
- Nenhum teste HTTP aprova ou rejeita um item real, nem com papel só de leitura (I2), nem um QR inválido (o formato de erro de FIN-44 não está coberto).

### FIN-T14 — Sem testes de corrida nem de falha parcial na aprovação
<!-- lote 01, identificador provisório L01-T2 -->
- **Área:** testes. **Severidade:** médio. **Estado:** confirmado.
- **Onde:** `apps/api/test/integration/document-inbox.itest.ts`; `documents/document-inbox-review.spec.ts:111-116`.
- O itest cobre aprovar, aprovar duas vezes em sequência, rejeitar e isolamento. Falta o par «operação contra o que a invalida» do Standard §3.3: aprovar × rejeitar e aprovar × aprovar (contas diferentes) em paralelo, com verificação independente de que não fica despesa com documento não importado. O spec com mocks afirma apenas que sai `ConflictException` quando `updateMany` devolve 0, consagrando o defeito FIN-30 sem olhar para a despesa já criada. Também não há caso de cartão, de moeda diferente da conta, nem de NC/anulado/negativo (FIN-43).

### FIN-T15 — `submitQr`: duplicados e corrida só contra mocks
<!-- lote 01, identificador provisório L01-T3 -->
- **Área:** testes. **Severidade:** baixo. **Estado:** confirmado.
- **Onde:** `documents/document-inbox.service.spec.ts:66-99`.
- «treats the same document from another household as new»: o `findUnique` falso devolve `null` qualquer que seja o `where`; o teste não pode falhar por causa do household. A corrida P2002 é simulada rejeitando `$transaction`. No itest com PostgreSQL ninguém submete o mesmo QR duas vezes nem em paralelo (dois households com o mesmo QR acontece por acaso no `setup`). O ADR-0037 regista esta lacuna («não verificado nesta entrega») e ela continua aberta.
- `:11`: `'...u1'.replace('u1', '11')` é uma forma estranha de escrever uma constante.
- `qr-fiscal.spec.ts`: não há casos de comprimento de D/E/G/H, de total negativo, de `Q` com tamanho errado, de `R` inválido nem de parte sem `:`.

### FIN-T16 — Categorização sem teste negativo de isolamento em PostgreSQL ou HTTP
<!-- lote 01, identificador provisório L01-T4 -->
- **Área:** testes. **Severidade:** médio. **Estado:** plausível (procurei `categorization` em `apps/api/test`: só `audit-trail.itest.ts` e um teste de criar/listar em `remaining-routes-http.itest.ts`; pode existir cobertura genérica que não encontrei).
- **Onde:** `categorization/categorization.service.spec.ts`.
- O único teste de isolamento usa um Prisma falso que implementa ele próprio o filtro por household (padrão de IMP-T03); a asserção sobre `where.householdId` salva o caso de `update`, mas `list` não tem teste nenhum, e `remove` só é coberto pelo efeito do mock. `:43-44`: `rejects.toThrow()` sem tipo (padrão de IMP-T04). `:28-33`: «creates a rule and audits it» afirma só que as funções foram chamadas uma vez, sem olhar para os dados.
- `rule-matcher.spec.ts`: sem caso de empate de prioridade (FIN-45).

### FIN-T17 — Outros testes fracos do lote
<!-- lote 01, identificador provisório L01-T6 -->
- **Área:** testes. **Severidade:** baixo. **Estado:** confirmado.
- `providers/providers.service.spec.ts:30-34`: o `findFirst` falso responde à verificação de nome sem olhar para o `where` (`otherNames?.length ? {...} : null`); não deteta `exceptId` errado nem falta de `householdId`. O ficheiro repete com mocks o que `provider-history.itest.ts` e `provider-names.itest.ts` provam em PostgreSQL, e `changed-provider-fields.spec.ts` repete metade dele.
- `investments/asset-rules.spec.ts`: `toHaveLength(1)` em vez do código da regra violada; qualquer erro único passa.
- `investments-registry.itest.ts:234-241`: `rejects.toThrow()` sem tipo nos guards da base (passaria com qualquer erro, p.ex. de validação do cliente Prisma).
- `investments-registry.itest.ts:245-255`: a auditoria com ator só é verificada para carteiras, não para ativos.

### FIN-T18 — Testes: asserções fracas e isolamento decidido pelo mock
<!-- lote 03, identificador provisório L03-16 -->
- **Área:** testes. **Severidade:** baixo. **Estado:** confirmado por leitura.
- `contracts.service.spec.ts:29-37,72-76,84-89`: os testes de «outro household» passam porque o mock devolve `null` quando `where.householdId !== H_A`; o mock reimplementa o filtro (família do IMP-T03). A prova real está fora do lote (`test/integration/settlement-races.itest.ts:175`, `contracts-audit.itest.ts:237`).
- `bill-adjustments.service.spec.ts:14-17,103-110,176-180`: `lockBillStanding` é mockado; «bill of another household» só prova que o argumento foi `'h2'`. Linhas 81 e 99: `rejects.toBeInstanceOf(BadRequestException)` sem código, por isso um erro de outra regra passaria.
- `allocations.spec.ts:51-52`: título «to the last cent», asserção com `Number(v)` e `toBeCloseTo(32, 6)`. `bills.variance.spec.ts:63-65`: igual (família do FIN-T05).
- `bill-settlement.spec.ts:172-177`: «locks the bill row before reading» só conta chamadas a `$queryRaw`, não a ordem.
- `contract-display.spec.ts:16-18`: só `not.toThrow`.
- `bill-texts.spec.ts:24-25`: chama o método privado `buildNarrative` por `Object.create(BillsService.prototype)`; parte-se com qualquer mudança de nome sem erro de tipos.
- `auto-resolution.spec.ts:13,18`: os títulos dizem «reopens an alert», mas só se testa o predicado `isAutoResolution`.
- `lock-in.spec.ts:30-33`: o título «is null when…» inclui um caso que espera 6.

### FIN-T19 — Testes: lacunas
<!-- lote 03, identificador provisório L03-17 -->
- **Área:** testes. **Severidade:** baixo. **Estado:** confirmado para os ficheiros do lote; não li todos os itests.
- Nenhum teste de `yearTotals` com duas moedas (`consumption-series.spec.ts:90-128`); apanharia o FIN-36.
- Nenhum teste unitário de `BillAuditController` (`linkAndCheck`, `unlink`); `bills.controller.spec.ts` só cobre `create`, não `adjust` nem `revokeAdjustment`.
- `contracts.service.spec.ts` não cobre `recordPrice`, `reauditFrom`, `movesBase` nem `history` (há itest para D13 em `decisions-d13-d17.itest.ts`; não verifiquei o que cobre de `reauditFrom`).
- `three-level-audit.spec.ts`: faltam as fronteiras de vigência (`date == startDate`, `date == endDate`), desconto sem data de fim, `lostDiscount` na fronteira da tolerância e débito abaixo do contrato (severidade LOW).
- `consumption-series.spec.ts`: falta `dailyConsumption` que arredonda a `0.000000` (consumo `0.000001` em 31 dias), caso em que `compareDaily` (linha 124) divide por zero.

### FIN-T20 — «Isolamento (I1)» por HTTP provado com ids que não existem em casa nenhuma
<!-- lote 04, identificador provisório L04-01 -->
- **Área:** testes. **Severidade:** média. **Estado:** confirmado.
- **Onde:** `test/integration/http/contracts-recurring-misc-http.itest.ts:140-144` (inbox `resolve`/`snooze`) e `:303-306` (reembolsos de uma transação).
- **O quê:** os dois testes intitulados «a outra casa não … (I1)» usam ids fixos (`00000000-0000-4000-8000-000000000002` e `…0004`) que nunca foram criados. A casa A não tem esse item nem essa transação.
  ```ts
  const id = '00000000-0000-4000-8000-000000000002';
  await t.http().patch(`/api/v1/finance/inbox/${id}/resolve`).set('Cookie', b.cookie).send({ action: 'DISMISSED' }).expect(404);
  ```
- **Cenário:** se o filtro por `householdId` for retirado de `resolve`, `snooze` ou da leitura de reembolsos, o pedido continua a dar 404 (o id não existe) e o teste passa.
- **Porque importa:** o Standard §3.4 e o I1 exigem um negativo real. Pelo grep a `test/integration/http/`, esta é a única ocorrência de `resolve`/`snooze` por HTTP; o mesmo padrão repete-se fora do lote em `http/remaining-routes-http.itest.ts:244-251` («a outra casa não casa nem descarta uma cobrança alheia», com `RANDOM`).
- **Recomendação:** criar o item/transação na casa A (uma despesa sem categoria gera item; um `refunds.link` gera a ligação), chamar com o cookie de B, exigir 404 **e** confirmar na base que a linha de A não mudou.

### FIN-T21 — Testes ARREARS de `recurring-end-date` usam datas fixas no passado sem fixar o relógio
<!-- lote 04, identificador provisório L04-02 -->
- **Área:** testes. **Severidade:** média. **Estado:** confirmado (por leitura de `fin/recurring/recurring.service.ts:256-257, 586-643`).
- **Onde:** `test/integration/recurring-end-date.itest.ts:124-229`; cabeçalho `:1-4`.
- **O quê:** o cabeçalho diz que as datas são relativas ao «hoje» do agregado, mas os seis testes ARREARS usam `2026-01-20` → `2026-02-10/20` com o relógio real. `create` chama `materialise(..., { catchUp: false })`, que só gera datas a partir de hoje e filtra por `cutoff`. Com o relógio depois de 20/02/2026, a regra não tem nenhuma cobrança além da final criada por `syncFinalCharge`.
- **Consequências:**
  - `:144-162` («cancelled on a due date has no estimate») conta cobranças com valor ≠ 15.99 e espera 0, sobre uma regra com **zero** cobranças. Não distingue «a cobrança final é inteira» de «não existe cobrança final».
  - O caminho real (terminar uma regra em curso: apagar as cobranças depois do corte, manter as de dentro, pré-preencher a parcial sobre uma cobrança já materializada, `recurring.service.ts:471-487`) não é exercitado para ARREARS. `:211-229` só percorre «regra aberta → fim no passado → reabrir».
  - O que o ficheiro prova muda com a data em que corre.
- **Recomendação:** fixar «hoje» (`vi.useFakeTimers({ toFake: ['Date'] })`, como em `charge-lifecycle.itest.ts`) dentro do ciclo, e afirmar a lista completa de datas e valores.

### FIN-T22 — Corridas que deitam fora os resultados e só afirmam sob condição
<!-- lote 04, identificador provisório L04-03 -->
- **Área:** testes. **Severidade:** média. **Estado:** confirmado (vacuidade por leitura); frequência real não verificada (suite não executada).
- **Onde:**
  - `test/integration/settlement-races.itest.ts:151-173` (CON-006): `Promise.allSettled([...])` sem ler o resultado, depois `if (row.discountAmount !== null) expect(...)` e `if (row.endDate !== null) expect(...)`.
  - `test/integration/contracts-audit.itest.ts:398-421` (20 rondas, `every` sobre `bills`/`recurring` possivelmente vazios).
  - `test/integration/charge-settlement.itest.ts:126-145` (casar × emparelhar como transferência) e `:110-124`.
- **Cenário:** em CON-006, partindo de 40.00 sem desconto, uma das duas alterações tem de vencer e a outra ser recusada, em qualquer ordem. Se ambas passarem a falhar (regressão de validação, erro 500), `discountAmount` fica `null`, o `if` salta a asserção e as 8 rondas passam. Em `SET-PAIR`, se `pairing.pair` recusar sempre por outro motivo, só o casamento corre e a corrida nunca é testada.
- **Porque importa:** Standard §3.3 («regista-se o número de rondas e a frequência observada»; invariantes por consulta independente). Um teste de corrida que passa com zero efeitos não protege o bloqueio que diz proteger (`contracts.service.ts:312-316`, `bills.service.ts:231-238`, `recurring.service.ts:286-293`).
- **Recomendação:** afirmar o número de vencedores por ronda (como já faz `refunds-contracts.itest.ts:267-276` e `charge-settlement.itest.ts:93-108`), exigir o tipo do erro do perdedor e, no fim, que cada lado venceu pelo menos uma vez ou registar a contagem.

### FIN-T23 — Rotas de faturas, auditoria e cobranças sem caminho feliz por HTTP
<!-- lote 04, identificador provisório L04-04 -->
- **Área:** testes. **Severidade:** média. **Estado:** confirmado por grep em `test/integration/http/` e `apps/web/e2e` (não li esses ficheiros por inteiro, exceto `remaining-routes-http.itest.ts:188-262`).
- **Onde:** `test/integration/bill-without-contract-payment.itest.ts:82-84`; `test/integration/http/contracts-recurring-misc-http.itest.ts:147-170, 221-247`; código em `fin/contracts/contracts.controller.ts:151-178`, `fin/bills/bills.controller.ts:88-177`, `fin/recurring/recurring.controller.ts:90-169`.
- **O quê:**
  - `POST bills/:id/payments`, `DELETE bills/:id/payments/:tx`, `POST/GET bills/:id/audit`, `contracts/:id/debits/:tx/audit` e `recurring/charges/:id/match|dismiss` só são chamados por HTTP com ids inexistentes (404). Nenhum teste HTTP liga um débito real a uma fatura.
  - `GET recurring/end-preview`, `GET bills/:id/variance`, `POST bills/:id/analyse` e `GET bills/consumption/:providerId` não aparecem em nenhum teste HTTP nem E2E. `end-preview` é testado chamando o método do controlador (`recurring-end-date.itest.ts:185-194`), sem o `ValidationPipe`.
  - `bill-without-contract-payment.itest.ts:82-84` reimplementa à mão a cola do controlador («The same two steps the bill-audit endpoint runs»): se `linkAndCheck` mudar, o teste continua verde.
  - No ficheiro HTTP do lote, os caminhos felizes só afirmam o código de estado (`.expect(200)`), sem ler o corpo nem a base (`:166-169`, `:243-246`, `:51`, `:89-92`).
- **Porque importa:** DTO, guards, `assertChargeVisible`/`assertRuleVisible` (ADR-0050) e a reauditoria pós-commit vivem no controlador e ficam sem prova. Mesmo padrão de IMP-T08.
- **Recomendação:** um teste HTTP por rota de escrita com dados reais (ligar, desligar, decidir, casar, descartar), com leitura do efeito e o negativo da casa B sobre o mesmo id.

### FIN-T24 — Pares «operação contra o que a invalida» em falta nesta área
<!-- lote 04, identificador provisório L04-05 -->
- **Área:** testes. **Severidade:** média. **Estado:** confirmado para o lote; plausível para a suite (só fiz grep aos restantes ficheiros).
- **Onde:** `test/integration/settlement-races.itest.ts`, `charge-settlement.itest.ts`, `refunds-contracts.itest.ts`, `contracts-audit.itest.ts`.
- **Em falta:**
  - `transactions.correct` sobre um débito ligado a fatura ou a cobrança (o caminho de FIN-01): nenhum ficheiro do lote o chama, nem em sequência nem em corrida.
  - `linkPayment` × `transactions.cancel` do mesmo débito: só existe a versão sequencial (`contracts-audit.itest.ts:197-204`).
  - `linkPayment` × `refunds.link` sobre o mesmo débito (a ordem é testada em sequência, `refunds-contracts.itest.ts:127-133, 293-304`).
  - `matchCharge` com receita, com moeda diferente (rollback do estado `MATCHED`, `recurring.service.ts:820-831`) e com cobrança variável: só `review-round2.itest.ts` toca na moeda, fora do lote.
- **Recomendação:** acrescentar estes pares a `settlement-races.itest.ts`, com o invariante lido das tabelas.

### FIN-T25 — Três das sete frequências sem nenhum teste; dias 29 a 31 quase sem cobertura
<!-- lote 04, identificador provisório L04-06 -->
- **Área:** testes. **Severidade:** média. **Estado:** confirmado por grep (`BIWEEKLY|BIMONTHLY|SEMIANNUAL` não aparece em nenhum `*.spec.ts` nem `*.itest.ts` de `apps/api`).
- **Onde:** `test/integration/charge-lifecycle.itest.ts` (só MONTHLY, WEEKLY e uma passagem a ANNUAL; dias 5 a 28); `fin/recurring/due-dates.spec.ts:29` cobre QUARTERLY, ANNUAL e WEEKLY.
- **Porque importa:** as três frequências são aceites pelos DTO (`recurring.controller.ts:13`, `contracts.controller.ts:15`) e alimentam `samePeriod`/`isCurrentPeriod`, que decidem se um período recebe segunda cobrança (DOM-001/003). `end-plan.ts:25-33` tem base própria para cada uma. `dayOfMonth: 29|30|31` só aparece em `household-today.itest.ts`.
- **Recomendação:** tabela `it.each` por frequência em `due-dates.spec.ts` e um cenário de ciclo de vida com dia 31 a atravessar fevereiro.

### FIN-T26 — `rejects.toThrow()` sem tipo e caso que testa outra regra
<!-- lote 04, identificador provisório L04-07 -->
- **Área:** testes. **Severidade:** baixa. **Estado:** confirmado.
- **Onde:** `test/integration/contracts-audit.itest.ts:371-373`.
- **O quê:** `rejects.toThrow()` aceita qualquer erro, incluindo um 500. O valor `'20.000001'` é recusado por `assertCurrencyPrecision` (casas da moeda, `contract-audit.service.ts:151-153`), não por exceder o restante: o caso «acima do restante por uma unidade mínima válida» (`20.01` num débito de 20) não é testado diretamente. Mesmo padrão de IMP-T04.
- **Recomendação:** `rejects.toBeInstanceOf(BadRequestException)` e um caso `20.01`.

### FIN-T27 — Asserções que aceitam quase qualquer resultado em `recurring-end-date`
<!-- lote 04, identificador provisório L04-08 -->
- **Área:** testes. **Severidade:** baixa. **Estado:** confirmado.
- **Onde:** `test/integration/recurring-end-date.itest.ts:31-47, 64-82, 103-122`.
- **O quê:** `dues.length > 0` e `dues.every(d <= end)`. Uma regressão que gere só a primeira cobrança, ou que apague as de dentro do novo fim exceto uma, passa.
- **Recomendação:** oráculo com a lista exata de datas esperadas, calculada no teste.

### FIN-T28 — Oráculos com `number` em valores monetários derivados
<!-- lote 04, identificador provisório L04-09 -->
- **Área:** testes. **Severidade:** baixa. **Estado:** confirmado.
- **Onde:** `test/integration/bills-consumption.itest.ts:138` (`(80 / 31).toFixed(6)` para `dailyAmount`), `:77`; `test/integration/bills-variance-lines.itest.ts:118-119, 134-136` (`Number(variance.priceEffect)`).
- **Porque importa:** Standard §3.2 e ADR-0013; `helpers.ts:11-25` já oferece `sumAmounts`/`fixedAmount` «nunca `Number`». `Number('25.000000')` também esconde diferenças abaixo da precisão do float.
- **Recomendação:** comparar texto exato (`'25.000000'`) ou `Prisma.Decimal`.

### FIN-T29 — Fidelização: fixture sem verificação e fronteiras em falta
<!-- lote 04, identificador provisório L04-10 -->
- **Área:** testes. **Severidade:** baixa. **Estado:** confirmado.
- **Onde:** `test/integration/http/contracts-lock-in-http.itest.ts:37-44` (`contractOf` não faz `.expect(201)`: uma criação recusada só aparece depois como `toMatchObject` sobre `undefined`).
- **Em falta:** início a 29, 30 ou 31 (o «clamp» de `lock-in.ts:12-19`), ano bissexto, `lockInUntil` anterior ao início e alteração de `startDate` com fidelização gravada (ver FIN-77).

### FIN-T30 — Testes dependentes do que os outros deixaram na base
<!-- lote 04, identificador provisório L04-11 -->
- **Área:** testes. **Severidade:** baixa. **Estado:** confirmado por leitura; impacto em tempo plausível.
- **Onde:** `test/integration/recurring-audit.itest.ts:67-76` (`topUp.run()` percorre todas as regras ativas da base partilhada, `fin/recurring/charge-top-up.ts:42`); `test/integration/contracts-sweep-batches.itest.ts:64-110` (520 e 1040 auditorias em série, cada uma numa transação, com `testTimeout` de 30 s); `test/integration/contracts-invites-paging.itest.ts:29-40` (altera `instanceSettings` global e o `afterAll` impõe `registrationOpen: true, adminUserId: null` em vez de repor o que encontrou).
- **Nota:** `vitest.integration.config.ts` tem `fileParallelism: false`, o que evita corridas entre ficheiros, mas não o crescimento do tempo nem o estado global alterado.
- **Recomendação:** limitar o `topUp` do teste às regras do agregado (ou afirmar só sobre elas e aceitar o custo), reduzir os 520 para `SWEEP_BATCH_SIZE + 1` com `batchSize` explícito, guardar e repor o `instanceSettings`.

### FIN-T31 — Negativos de isolamento em falta na criação
<!-- lote 04, identificador provisório L04-12 -->
- **Área:** testes. **Severidade:** baixa. **Estado:** plausível (confirmado no lote; não li `write-isolation-http.itest.ts`).
- **Onde:** `test/integration/contracts-audit.itest.ts:236-265`.
- **O quê:** a lista de tentativas cobre leituras, ligações e `recurring.create` com contrato alheio, mas não `bills.create` com fornecedor ou contrato da casa A (`bills.service.ts:190-219`), nem `recurring.create`/`update` com conta ou categoria alheias (`recurring.service.ts:194-207, 375-382`), nem `contracts.create` com fornecedor alheio. Os códigos `BILL_CONTRACT_NOT_FOUND`, `BILL_PROVIDER_NOT_FOUND`, `RECURRING_ACCOUNT_NOT_FOUND` não são referidos em nenhum teste (os testes podem afirmar pela classe da exceção).
- **Recomendação:** acrescentar essas quatro tentativas à mesma lista.

### FIN-T32 — Teste que entra num membro privado por `cast`
<!-- lote 04, identificador provisório L04-13 -->
- **Área:** testes / finanças. **Severidade:** baixa. **Estado:** confirmado.
- **Onde:** `test/integration/bills-history-variance.itest.ts:191-198`; causa em `fin/contracts/contracts.service.ts:139-143`.
- **O quê:** `ContractsService` cria o seu `ContractAuditService` com `new` no construtor, fora da injeção do Nest. O teste tem de fazer `(service as unknown as { audit }).audit` para simular a falha. O módulo fica com duas instâncias do serviço de auditoria.
- **Recomendação:** injetar `ContractAuditService` (já é provider do módulo) e o teste passa a dar o duplo pelo construtor.

### FIN-T33 — Nenhum teste cobre o ciclo de vida dos alertas criados por `runChecks`
<!-- lote 05, identificador provisório L05-T1 -->
- **Área:** testes. **Severidade:** médio. **Estado:** confirmado.
- **Onde:** `apps/api/test/integration/inbox-uncategorized-pagination.itest.ts`.
- **O quê:** todos os casos correm `runChecks` uma ou duas vezes sem ação do utilizador pelo meio. Falta: dispensar e voltar a verificar; categorizar e voltar a verificar. É por isso que o FIN-39 passa com a suite verde.

### FIN-T34 — Corrida de respostas com uma só ronda
<!-- lote 05, identificador provisório L05-T2 -->
- **Área:** testes. **Severidade:** baixo. **Estado:** confirmado.
- **Onde:** `apps/api/test/integration/inbox-answer.itest.ts:170-181`.
- **O quê:** um único `Promise.allSettled` com duas respostas. O Standard §3.3 pede várias rondas e o par «operação contra o que a invalida» (`answer` contra `resolve`/`snooze`), que não existe (mesmo padrão de FIN-T06). `:177` também não verifica que a rejeição é o 409 esperado.

### FIN-T35 — Specs unitários com Prisma falso que reimplementa o `where`
<!-- lote 05, identificador provisório L05-T3 -->
- **Área:** testes. **Severidade:** baixo. **Estado:** confirmado.
- **Onde:** `fin/inbox/divergence-context.spec.ts:37-81`, `fin/inbox/divergence-context.isolation.spec.ts:13-56`.
- **O quê:** padrão IMP-T03. Aqui o risco é menor: o falso filtra pelo `householdId` que a consulta leva (se o código o deixar cair, os testes falham) e há itests contra PostgreSQL com duas casas (`inbox-divergence-context.itest.ts:194-306`). Em `isolation.spec.ts:87-97` o falso de anexos nem chega a ser chamado, pelo que a asserção passa sobre uma lista vazia de chamadas; ainda falharia numa regressão.

### FIN-T36 — Teste que fixa um defeito como comportamento esperado
<!-- lote 05, identificador provisório L05-T4 -->
- **Área:** testes. **Severidade:** baixo. **Estado:** confirmado.
- **Onde:** `apps/api/test/integration/pagination-charges-inbox.itest.ts:309-322`.
- **O quê:** afirma que `status=FOO` e `status` repetido devolvem as pendências `RESOLVED`. É o FIN-26; quando for corrigido para 400, este teste tem de mudar.

### FIN-T37 — Comentário e título desatualizados no teste de paginação de «sem categoria»
<!-- lote 05, identificador provisório L05-T5 -->
- **Área:** testes. **Severidade:** baixo. **Estado:** confirmado.
- **Onde:** `apps/api/test/integration/inbox-uncategorized-pagination.itest.ts:40-52`, `:69-83`.
- **O quê:** o auxiliar diz ler «the way runChecks reads it (no orderBy, take 50)»; `runChecks` ordena por data e lê lotes de 100. Com 60 transações o primeiro caso cabe num só lote e já não exercita o ciclo por cursor que o título descreve. O ciclo continua coberto pelos casos de 250 (`:116-159`).

### FIN-T38 — Lacunas em `benefit-expiry.spec.ts` e no resto do lote
<!-- lote 05, identificador provisório L05-T6 -->
- **Área:** testes. **Severidade:** baixo. **Estado:** confirmado.
  - `fin/benefit-cards/benefit-expiry.spec.ts:136-170`: nenhum caso com saldo inicial ou transferência **e** compras (o do FIN-40); `:158-163` só cobre o caso sem compras. `:80`, `:84-85`: `toThrow()` sem tipo nem mensagem (padrão IMP-T04).
  - `fin/benefit-cards/benefit-cards.service.spec.ts`: único spec unitário de um serviço de 987 linhas, com dois casos de `update`; bom como regressão, estreito como cobertura. O resto está em itests fora do lote, que não li por inteiro.
  - `snooze`: no lote não há teste positivo nem de data passada. Fora do lote vi só o 404 entre casas (`test/integration/http/contracts-recurring-misc-http.itest.ts:143`) e um caso de reaparecimento em `household-today.itest.ts:172`.
  - `counts` e `runChecks` (validade de benefício) não têm teste negativo de isolamento neste lote.

### FIN-T39 — Teste de «movimentos ocultos» passa pela janela de datas, não pela visibilidade, e afirma o contrário do ADR-0050
<!-- lote 06, identificador provisório L06-01 -->
- **Área:** testes (finanças) · **Severidade:** médio · **Estado:** confirmado
- **Onde:** `apps/api/test/integration/benefit-cards.itest.ts:684-724` (segunda metade, 707-723); produção em
  `apps/api/src/modules/finance/benefit-cards/benefit-top-up-matching.ts:21` (`TOP_UP_MATCH_WINDOW_DAYS = 3`),
  `benefit-cards.service.ts:641-694`, `apps/api/src/platform/visibility/holder-visibility.ts:23-25`.
- **O quê:** o teste «hides bank movements the viewer cannot see (ADR-0050)» cria a transferência da conta com
  titular a `2026-12-05` e o carregamento a `2026-12-11` (`selfFunded(..., '2026-12-05')`, linha 711). São 6 dias
  de diferença e a janela é de 3, por isso o par nunca é sugerido a ninguém, seja qual for o `viewer`. As duas
  asserções (`not.toContain(held.bankTransactionId)` e `decideTopUpLink` a recusar com `BadRequestException`)
  passam por esse motivo. Além disso `seesEveryHolder()` devolve sempre `true`, logo `hiddenAccountIds` é sempre
  `[]`: não existe nenhum movimento oculto para testar.
- **Cenário:** trocar a data para `'2026-12-10'` (dentro da janela) faria o teste falhar, porque o membro vê o
  movimento, como o ADR-0050 manda. Inversamente, se alguém reintroduzir a ocultação por titular, este teste
  continua verde e não prova nada.
- **Porque importa:** o título cita o ADR-0050 mas descreve o comportamento do ADR-0046 que ele substituiu. Dá
  uma garantia falsa numa zona de autorização e contradiz a decisão em vigor («deixa de haver testes negativos de
  visibilidade por titular»).
- **Recomendação:** remover a metade de visibilidade (ou convertê-la numa afirmação positiva: um `MEMBER` que não
  é titular vê a sugestão e pode decidir), mantendo só a parte de isolamento entre agregados (692-705).

### FIN-T40 — Reconciliação do relatório de benefícios é uma identidade que não consegue falhar; `otherIn` nunca é afirmado com valor
<!-- lote 06, identificador provisório L06-02 -->
- **Área:** testes (finanças) · **Severidade:** médio · **Estado:** confirmado
- **Onde:** `apps/api/test/integration/benefit-family.itest.ts:258-263`; produção em
  `benefit-cards.service.ts:430-451`.
- **O quê:** o ciclo `opening + topUps + otherIn − purchases + reversals ≈ closing` usa `Number()` e
  `toBeCloseTo(…, 6)`. Em produção `opening = closing − sum(month)` e as quatro parcelas são uma partição das
  linhas do mês (`BENEFIT_LOAD`; `EXPENSE` sem/com `reversalOfId`; tudo o resto), portanto a igualdade vale por
  construção. O único cartão com `otherIn ≠ 0` (o `a2`, com transferência própria de 10) só é coberto por este
  ciclo; os valores literais (250-257) são só do `a1`, onde `otherIn` é `0.000000`.
- **Cenário:** se `selfFunded` passasse a classificar a transferência como `topUps`, ou se o saldo de fecho do
  `a2` viesse errado, o teste continuava verde.
- **Porque importa:** o Standard §3.2 exige oráculo independente e proíbe `number` em cálculo monetário; o título
  do teste («reconciles opening + movements = closing») promete o que não verifica.
- **Recomendação:** afirmar por literal as linhas de `a2` (`openingBalance: '20.000000'`, `otherIn: '10.000000'`,
  `closingBalance: '30.000000'`) e de `b1`; retirar o ciclo ou fazê-lo com `sumAmounts` de `helpers.ts`.

### FIN-T41 — Oráculos monetários com `Number` e arredondamento a 2 casas escondem diferenças abaixo do cêntimo
<!-- lote 06, identificador provisório L06-03 -->
- **Área:** testes (finanças) · **Severidade:** baixo · **Estado:** confirmado
- **Onde:** `apps/api/test/integration/card-statements.itest.ts:30` (`two = Number(value).toFixed(2)`, usado em
  `chain()` 74-86 e em quase todas as asserções), `:760-765` (`coherent` soma com `Number`), `:803`;
  `apps/api/test/integration/card-payment-bank-expense.itest.ts:79-99` (`reduce` com `Number`, `toBe(300)`,
  `toBe(-100)`).
- **O quê:** os totais, pagos, crédito aplicado e em dívida das faturas são comparados depois de
  `Number(...).toFixed(2)`. Um resíduo de `0.004999` (a coluna é `DECIMAL(20,6)` e a importação aceita linhas
  com mais casas, ver `benefit-family.itest.ts:133-148`) não aparece.
- **Cenário:** um defeito que deixe `outstanding = 0.004000` numa fatura dada como `PAID` passa em todos os
  testes de «same statements in every order».
- **Recomendação:** comparar as strings de 6 casas que a API devolve, ou usar `fixedAmount`/`sumAmounts` de
  `helpers.ts` (existem precisamente para isto, ADR-0013).

### FIN-T42 — Testes de corrida que passam mesmo que ambas as operações falhem; recusas sem tipo
<!-- lote 06, identificador provisório L06-04 -->
- **Área:** testes (finanças) · **Severidade:** médio · **Estado:** confirmado
- **Onde e o quê:**
  - `benefit-cards.itest.ts:362-371` («a cancellation racing a reversal…»): `Promise.allSettled` e só se afirma
    que não existe estorno ativo de compra cancelada. Se as duas chamadas rejeitarem (deadlock, erro de validação,
    regressão que parta `cancel`), o invariante vale trivialmente. Pela ordem dos bloqueios
    (`assertReversible` e `cancel` tomam o mesmo `FOR UPDATE`), exatamente uma tem de cumprir.
  - `card-statements.itest.ts:645-646` (C4-RACE): `allSettled` de três confirmações e só se conta `CARD_PAYMENT = 1`;
    não se afirma o resultado de cada uma nem o estado do registo importado.
  - `card-statements.itest.ts:531-534` (C3-RACE): não se afirma o tipo da rejeição (devia ser `ConflictException`).
  - `rejects.toThrow()` sem tipo: `benefit-cards.itest.ts:378` e `:464`, `card-statements.itest.ts:467`,
    `card-payment-bank-expense.itest.ts:163`, `cards-unassigned-pagination.itest.ts:167`,
    `account-card-management.itest.ts:212`.
  - `benefit-cards.itest.ts:454-471` (atomicidade): aceita qualquer erro; se a compra falhar antes de escrever
    por outro motivo, o teste passa sem ter provado o rollback.
  - `card-statements.itest.ts:126` `expect(refund.cardStatementId).toBeDefined()` passa com `null`;
    `benefit-family.itest.ts:186` `expect(big).toBeDefined()` só existe para usar a variável.
- **Recomendação:** nas corridas, afirmar `fulfilled === 1` e o tipo do erro do perdedor; nas recusas, o tipo ou
  o `messageCode`; na atomicidade, `rejects.toThrow(/forced failure/)`.

### FIN-T43 — Sincronização por `setTimeout` e espera de 1100 ms afinada à tolerância de 1 s do controlo de versão
<!-- lote 06, identificador provisório L06-05 -->
- **Área:** testes + finanças · **Severidade:** baixo · **Estado:** confirmado
- **Onde:** `account-card-management.itest.ts:321-324`, `:368-371` (esperas de 200/500 ms), `:455-474`
  (UI-018, `setTimeout(1100)`); produção em `apps/api/src/modules/finance/accounts/accounts.service.ts:282-289`.
- **O quê:** (a) os dois testes «archiving waits for an in-flight movement» assumem que 200 ms chegam para o
  `ledger.createTransaction` tomar o `FOR SHARE`; numa máquina lenta o arquivo corre primeiro e o teste falha por
  motivo errado. `benefit-cards.itest.ts:658-672` já mostra o padrão certo (promessa `started`). (b) O teste
  UI-018 espera 1100 ms porque a produção só recusa quando `|updatedAt − expected| > 1000`:
  ```ts
  const timeDiff = Math.abs(existing.updatedAt.getTime() - expectedDate.getTime());
  if (timeDiff > 1000) { throw new ConflictException(...) }
  ```
- **Cenário (produção):** o separador A carrega a conta com `updatedAt = T`; o separador B grava 0,5 s depois
  (`updatedAt = T+0,5 s`); A grava com `expectedUpdatedAt = T`: diferença de 500 ms, aceite, e a alteração de B é
  substituída sem aviso. O teste contorna a janela em vez de a apanhar.
- **Recomendação:** comparar o instante exato (o Prisma devolve milissegundos; não há «clock drift» entre o valor
  lido e o devolvido) e testar sem espera. Complementa o FIN-10 (ver abaixo).

### FIN-T44 — Teste HTTP promete isolamento «em cada rota que recebe um id» e não cobre todas; respostas quase sem asserções
<!-- lote 06, identificador provisório L06-09 -->
- **Área:** testes · **Severidade:** baixo · **Estado:** confirmado para este ficheiro; plausível quanto à
  cobertura noutros (só procurei por `grep` em `http/write-isolation-http.itest.ts`, que cobre
  `top-up-matches`, `top-up-links` e `end-series`)
- **Onde:** `apps/api/test/integration/http/benefits-bills-calendar-http.itest.ts:4-9`, `:77-81`, `:97-116`,
  `:134-158`, `:220-236`, `:273-290`.
- **O quê:** ficam sem pedido do agregado B: `POST …/reactivate`, `POST …/purchases/:id/reversals`,
  `POST /finance/bills` com `providerId` de A, `GET bills/list/:providerId`, `consumption`, `:id/variance`,
  `:id/analyse`, `adjustments/:id/revoke`, `DELETE calendar/events/:id`. A visão mensal e o relatório (79-81) só
  verificam `200`; o teste de idempotência (106-107) não verifica o estado de nenhuma das duas respostas (uma
  segunda resposta `500` deixaria o teste verde); `:235` é redundante depois de `toEqual([])`. `history/:provider`
  de outro agregado responde `200 []` enquanto as outras rotas respondem `404` (inconsistência fixada pelo teste).
- **Recomendação:** corrigir o cabeçalho ou acrescentar as rotas; afirmar `201` e o mesmo `id` nas duas respostas
  idempotentes; afirmar pelo menos os totais de `overview` e `report`.

### FIN-T45 — Estado partilhado, DDL e conversões de tipo nos testes
<!-- lote 06, identificador provisório L06-10 -->
- **Área:** testes · **Severidade:** baixo · **Estado:** confirmado
- **Onde e o quê:**
  - `benefit-cards.itest.ts:457-468` e `account-card-management.itest.ts:205-216`: criam função e trigger com
    nome fixo em tabelas partilhadas (`core.audit_events`, `finance.financial_accounts`) com `CREATE TRIGGER`
    simples. Se o processo morrer entre a criação e o `finally`, a execução seguinte falha com «trigger already
    exists» (o filtro por agregado/conta evita danos, mas não a falha).
  - `card-statements.itest.ts:365-371` e `:1051-1053`: reexecutam SQL de migrations sobre a base inteira (todos
    os cartões e ligações de todos os testes anteriores), não só sobre o agregado do teste. Com
    `fileParallelism: false` não há interferência, mas o custo cresce com a base e o teste depende de dados
    alheios serem aceites pelo bloco.
  - `account-card-management.itest.ts:10-17`: dois agregados partilhados por todo o ficheiro; «nothing is
    written» (`:84-124`) conta transações do agregado inteiro.
  - `card-payment-bank-expense.itest.ts:20` (`storage as never`) e `:72` (`as never` na entrada de
    `payCardStatement`): o compilador deixa de avisar se `linkToTransactionId`/`separateMovement` mudarem de nome.
    `:121` a variável `batch` guarda o id do registo importado.
  - `account-card-management.itest.ts:393` e `:401`: `new Date(2026, i % 12, …)` cria datas no fuso do processo
    (não afeta as asserções, mas é o padrão que a skill de revisão manda procurar).
  - `benefit-card-validity.itest.ts:1-4` diz que as datas não dependem do relógio; quatro testes usam
    `inDays()` (`:108-163`). As margens são largas (3 dias contra janelas de 2, 5 e 30), por isso não há falha
    à meia-noite, mas o comentário é falso. `:111` chama `shortIn3` a um cartão cujo saldo expira em 10 dias.
  - `benefit-cards.itest.ts:674` o comentário fala de «cancellation»; o cenário é uma edição do montante.

### FIN-T46 — Zonas sem cobertura neste lote (lacunas, não defeitos demonstrados)
<!-- lote 06, identificador provisório L06-12 -->
- **Área:** testes · **Severidade:** médio no conjunto · **Estado:** confirmado para os ficheiros do lote;
  plausível quanto a outros ficheiros (não li o resto da suite)
- **O quê:**
  - Tudo, exceto o ficheiro HTTP, chama os serviços diretamente (confirma IMP-T08): `assertVisibleCard`,
    os DTO e `new Date(dto.date)` de `benefit-cards.controller.ts`/`cards.controller.ts` só são tocados por
    cinco testes HTTP; não há papel só de leitura nem anónimo nestas rotas dentro do lote (Standard §3.4).
  - Cartão de benefício: nenhuma compra acima do saldo (o código permite saldo negativo, ver
    `benefit-expiry.ts:153-164`; a regra não está afirmada por teste); nenhum carregamento cancelado com ligação
    `CONFIRMED` (FIN-05); `report` com duas moedas ou cartão arquivado.
  - Cartão de crédito: conta de pagamento noutra moeda (FIN-24); pagar com `statementId` de outro cartão do mesmo
    agregado; repetição idempotente com `linkToTransactionId`; arquivo simultâneo de um cartão (só as contas têm
    esse teste, `account-card-management.itest.ts:337-343`).
  - `benefit-rules.itest.ts:137-139`: o total esperado do dashboard é somado a partir dos próprios itens
    devolvidos (`upcoming.items` filtrados por «Renda»); devia ser o literal `'500.000000'`.
  - `benefit-cards.itest.ts:116` `months.every(...)` é verdadeiro para lista vazia.

### FIN-T47 — Testes de «isolamento» do cursor (orçamentos e câmbios) passam mesmo que o filtro por household seja retirado
<!-- lote 08, identificador provisório L08-02 -->
- **Área:** testes · **Severidade:** médio · **Estado:** confirmado (por leitura do mock e do serviço)
- **Onde:** `apps/api/src/modules/finance/budgets/budgets.paging.spec.ts:20-22,55-60`; `apps/api/src/modules/finance/exchange-rates/exchange-rates.paging.spec.ts:25-27,60-65`; código exercitado: `budgets.service.ts:120-124`, `exchange-rates.service.ts:57-63`
- **O quê:** o `findFirst` simulado só devolve linha quando `where.id === ownedCursor && where.householdId === H_A`. Nos dois testes de isolamento o cursor pedido nunca é o `ownedCursor` (orçamentos: `FOREIGN` contra `B2`; câmbios: `ownedCursor = null`), logo o mock devolve `null` qualquer que seja o `where`. Se o serviço deixar de enviar `householdId` na verificação do cursor, o mock continua a devolver `null` e o teste passa. O teste só apanha a remoção total da verificação.
- **Cenário:** mutação `findFirst({ where: { id: opts.cursor } })` → suite verde; em produção, um id de outro household passa a posicionar a página.
- **Porque importa:** I1 exige teste negativo que falhe quando a regra se parte; não encontrei teste de integração para o cursor de `budgets.listPeriods` nem de `exchange-rates.list` (`list-cursor.itest.ts` cobre só transações).
- **Recomendação:** no teste, o cursor existe e pertence a outro household (`ownedCursor = X` de `H_A`, pedido feito por `H_B` com `cursor: X`), e afirmar o `where` recebido pelo `findFirst`; idealmente um itest com dois households.

### FIN-T48 — Asserções fracas e ramos críticos sem teste nos specs do lote
<!-- lote 08, identificador provisório L08-13 -->
- **Área:** testes · **Severidade:** baixo · **Estado:** confirmado
- `accounts.service.spec.ts:129-139`: `rejects.toThrow()` sem tipo nem código em cinco afirmações (transições inválidas, cartões). Qualquer `TypeError` do mock satisfaz o teste (mesma classe de IMP-T04).
- `accounts.service.spec.ts:93`: `Number(bb!.balance)).toBe(400)`; `rate-policy.spec.ts:53,62`: `Number(baseAmount)).toBe(17)`. Dinheiro comparado como `number`; devia ser a string exata (`'400.000000'`).
- `accounts.service.spec.ts`: nenhum teste unitário de `expectedUpdatedAt` (valor inválido, diferença < 1 s). O itest `account-card-management.itest.ts:465-473` cobre só o caso obsoleto. Ver FIN-10.
- `accounts.service.spec.ts:17-28`: variáveis `membershipFind`/`MEMBERSHIP_B` para o que hoje é `person.findFirst` (nome enganador).
- `cards.management.spec.ts:63-74`: «never closing/due day, currency» nunca envia esses campos; como `data` é construído campo a campo, o teste não pode falhar pelo motivo do título.
- `cards.create.spec.ts`: sem caso de conta de pagamento de outro household (404) nem `MEAL_BENEFIT`; sem caso de nome em branco (FIN-96).
- `ledger.archived.spec.ts:49,55,60,80`: só `BadRequestException`, sem `messageCode`; uma recusa por outra regra (por exemplo equilíbrio) passaria.
- `money-input.spec.ts`: o ramo `exact` (`money-input.ts:26`, valor histórico com mais casas que pode ser regravado) não tem teste; é o ramo mais subtil da D8.
- `money.spec.ts`: sem teste de `toDecimal` com entrada inválida (`'abc'` lança `DecimalError`, não o código `MONEY_VALUE_INVALID`; `NaN`/`Infinity`), de `toMoneyString` a arredondar na 7.ª casa, nem de `toFixedNoNegativeZero`. `toMoneyString('-0.0000001')` devolve `-0.000000` (plausível, não executado); atingível por `convertAmount` (`rate-policy.ts:45-47`).
- `rate-policy.spec.ts:26-29`: testa a idade de 31 dias (incluída) mas não a de 32; a mutação `age > 32` sobrevive.
- `shared/ledger.spec.ts:172-179`: «fecho a 31 sem falhar» só afirma que a data não é `NaN`. `:89`: `toFixed(2)` nos dois lados esconderia um erro abaixo do cêntimo.
- `dates.spec.ts`: sem teste de `parseIso` com data inexistente (`'2026-02-31'` passa a 3 de março em silêncio, `dates.ts:33-37`; os chamadores em `contracts.service.ts:228-231` dependem de validação anterior, que não verifiquei), nem de `periodStart` com fecho a 29/30/31.
- `seed-demo.itest.ts`: só verifica o administrador da instância. Nada afirma sobre os dados financeiros semeados, nem sobre uma segunda execução depois de a aplicação ter criado dados (lotes de importação, documentos, taxas), que é quando a lista manual de `deleteMany` (`seed.ts:94-115`) pode falhar por chave estrangeira (plausível; não percorri todas as FK). `runSeed` descarta o stderr.

### FIN-T49 — Teste de isolamento de `top-up-links` não consegue falhar pela razão que afirma
<!-- lote 09, identificador provisório L09-01 -->
- **Área:** testes · **Severidade:** média · **Estado:** confirmado
- **Onde:** `apps/api/test/integration/http/write-isolation-http.itest.ts:51-62`; produção em `apps/api/src/modules/finance/benefit-cards/benefit-cards.controller.ts:169-178` e `benefit-cards.service.ts:731-749`.
- **O quê:** o teste envia `topUpId: randomUUID()` e `bankTransactionId: randomUUID()` para o cartão da casa A com a sessão da casa B e espera 404. O serviço devolve 404 (`BENEFIT_TOP_UP_NOT_FOUND`) para qualquer `topUpId` que não esteja nas sugestões, seja de quem for o cartão.
- **Cenário:** remove-se `assertVisibleCard` do controller (ou o filtro de casa dentro de `matchesWith`): o pedido continua a dar 404 porque o carregamento não existe, e a contagem de `benefit_top_up_links` não muda. O teste fica verde com o isolamento partido.
- **Porque importa:** é o teste negativo I1 desta rota de escrita; o cabeçalho do ficheiro diz que cada teste prova a recusa e a ausência de escrita.
- **Recomendação:** criar na casa A um carregamento e um movimento bancário reais que formem uma sugestão válida, confirmar que a casa A consegue ligar (controlo positivo) e que a casa B recebe 404 com os mesmos ids. O título fala em «confirmar ou rejeitar» e só `CONFIRMED` é enviado: acrescentar `REJECTED`.

### FIN-T50 — «Nada é escrito» no fim de série alheio é uma asserção vazia
<!-- lote 09, identificador provisório L09-02 -->
- **Área:** testes · **Severidade:** média · **Estado:** confirmado
- **Onde:** `apps/api/test/integration/http/write-isolation-http.itest.ts:66-77`; produção em `apps/api/src/modules/finance/calendar/calendar.service.ts:727-742`.
- **O quê:** depois do 404 para a casa B, o teste só faz `GET /calendar/events/:id` com a casa A e espera 200. `endSeries` não apaga o evento, só grava `endDate`; um evento com a série terminada continua a responder 200.
- **Cenário:** se a escrita ocorresse antes da recusa (ou o 404 viesse de outro ponto depois do `update`), o `endDate` do evento da casa A ficava alterado e o teste passava.
- **Recomendação:** ler o evento pela base (`t.prisma.calendarEvent`) e afirmar `endDate === null`, e que não há `auditEvent` `calendar.series_ended` para o id.

### FIN-T51 — Reembolso de cartão com compra alheia aceita 400 ou 404
<!-- lote 09, identificador provisório L09-03 -->
- **Área:** testes · **Severidade:** baixa · **Estado:** confirmado
- **Onde:** `apps/api/test/integration/http/write-isolation-http.itest.ts:114-131` (contra o cabeçalho, linhas 5-6: «A resposta é 404 (não 403…)»).
- **O quê:** `expect([400, 404]).toContain(res.status)`. O caminho real dá 404 (`TRANSACTION_PURCHASE_NOT_ON_CARD`, `transactions.service.ts:328-332`, leitura com `householdId` da casa B). Aceitar 400 deixa o teste passar com qualquer recusa de validação que nunca chegue à leitura da compra (por exemplo um DTO que mude).
- **Recomendação:** exigir 404 e o `messageCode`; afirmar também que não foi criada nenhuma `RefundLink` com `expenseTransactionId = purchaseA`.

### FIN-T52 — Specs de pausar/reativar não fixam a fronteira «hoje» da regra D10
<!-- lote 09, identificador provisório L09-04 -->
- **Área:** testes · **Severidade:** média · **Estado:** confirmado
- **Onde:** `apps/api/src/modules/finance/recurring/recurring-update.spec.ts:64-76, 78-90, 92-106, 115-123`; produção em `recurring.service.ts:458-475`.
- **O quê:** as asserções sobre `deleteMany`/`updateMany` usam `dueDate: { gt: expect.any(Date) }`. O primeiro teste até fixa o relógio em 2026-11-10 e não afirma a data. O comentário diz que este teste substitui o que fixava o defeito DOM-002 (apagar cobranças já vencidas).
- **Cenário:** trocar `today` por `current.startDate` (ou por qualquer data antiga) em `recurring.service.ts:460` volta a apagar cobranças vencidas por pagar; os quatro testes continuam verdes, porque só o operador (`gt`) e o tipo são comparados.
- **Outros pormenores no mesmo ficheiro:** `vi.useRealTimers()` está no corpo do teste (linha 74), não em `afterEach`/`finally`: se uma asserção anterior falhar, o relógio falso passa para os testes seguintes. O teste «reativar» corre com o relógio real. A linha 102 comenta que as cobranças regeneradas «are expected» e não afirma `status`. O teste «mudar o dia do mês» depende da ordem de duas chamadas a `findMany` (`mockResolvedValueOnce` ×2).
- **Recomendação:** fixar o relógio em todos, com `afterEach`, e afirmar a data exata (`new Date('2026-11-10T00:00:00Z')` no fuso de Lisboa).

### FIN-T53 — `idempotency.spec.ts`: o mock ignora a consulta e a chave gravada nunca é verificada
<!-- lote 09, identificador provisório L09-05 -->
- **Área:** testes · **Severidade:** baixa/média · **Estado:** confirmado
- **Onde:** `apps/api/src/modules/finance/transactions/idempotency.spec.ts:31-33, 71-94, 121-162`; produção em `transactions.service.ts:164-177, 234-246, 1637-1692`.
- **O quê:** `transaction.findFirst` devolve sempre `txData`, qualquer que seja o `where`: nenhum teste afirma que a procura usa `householdId` e a chave com prefixo `transaction:<household>:<key>`. O teste «creates income with idempotency key» só afirma que o livro foi chamado uma vez; não afirma que `idempotencyKey` seguiu para `ledger.createTransaction`.
- **Cenário:** apagar `idempotencyKey: namespacedKey` de `createIncome` (linha 246) ou trocar o prefixo na leitura deixa o spec verde; a duplicação só seria apanhada pelo teste de integração `idempotency-concurrent.itest.ts`.
- **Lacunas:** o conflito só é testado por montante diferente; data, categoria, moeda original, chave de movimento cancelado e `replayOnKeyRace` (P2002) não têm caso unitário.
- **Recomendação:** afirmar o `where` da leitura e o argumento passado ao livro; acrescentar os casos de conflito em falta.

### FIN-T54 — Fixtures com estados de movimento que não existem no enum
<!-- lote 09, identificador provisório L09-06 -->
- **Área:** testes · **Severidade:** baixa · **Estado:** confirmado
- **Onde:** `idempotency.spec.ts:75,99,168,198` e `recurring/match-charge.spec.ts:27` (`status: 'ACTIVE'`); `refunds/refunds-candidates.spec.ts:9,21` (`status: 'POSTED'`). O enum `TransactionStatus` (`prisma/finance.prisma:54-59`) só tem `PLANNED, PENDING, CLEARED, RECONCILED, CANCELLED`.
- **O quê:** os casts (`as unknown as PrismaService`, `as never`) escondem do compilador valores impossíveis. A lógica sob teste compara com `'CANCELLED'`/`'PLANNED'`, por isso qualquer texto passa.
- **Recomendação:** usar `CLEARED`/`PENDING` e tipar as fixtures com os tipos do Prisma.

### FIN-T55 — `transaction-validation.spec.ts` só afirma a classe da exceção
<!-- lote 09, identificador provisório L09-07 -->
- **Área:** testes · **Severidade:** baixa · **Estado:** confirmado
- **Onde:** `apps/api/src/modules/finance/transactions/transaction-validation.spec.ts:79-137`.
- **O quê:** todas as recusas são `rejects.toBeInstanceOf(BadRequestException)`. O serviço tem mais de dez `BadRequestException` distintas nestes caminhos (moeda, tipo de categoria, excesso, conta não ASSET, nada em dívida, precisão). Um teste pode passar por outra recusa que não a do título. Os casos de pagamento têm controlo positivo (60.00 passa), o que atenua; os de despesa/receita/cartão não têm.
- **Recomendação:** `rejects.toMatchObject({ response: { messageCode: … } })`, como já faz `installment-purchase.spec.ts`. Mesma observação para `recurring/match-charge.spec.ts:42` (`rejects.toThrow()` sem tipo, padrão IMP-T04).

### FIN-T56 — `recategorize.spec.ts`: confirma FIN-T02 e acrescenta caminhos sem cobertura
<!-- lote 09, identificador provisório L09-08 -->
- **Área:** testes · **Severidade:** baixa · **Estado:** confirmado
- **Onde:** `apps/api/src/modules/finance/transactions/recategorize.spec.ts:19-46, 75-78`.
- **O quê:** `category.findFirst` devolve a categoria sempre que `where.householdId` é verdadeiro (é sempre) e nenhum teste afirma o `where` da categoria: uma categoria de outra casa não é exercitada. «transactions of another household» é simulado com `householdOk: false`, que devolve `null` sem olhar para a consulta. O campo `_h` do mock não é lido. `tx.transaction.count` devolve sempre 0, por isso a recusa `TRANSACTION_CATEGORY_LOCKED_REFUND` (`transactions.service.ts:1479-1490`) e o caminho `changed: false` não têm teste unitário; não encontrei o código `TRANSACTION_CATEGORY_LOCKED_REFUND` em nenhum ficheiro de teste (plausível que esteja coberto por comportamento num itest; não verifiquei). A linha 92 tem um comentário «RED before the fix» (FIN-T07).

### FIN-T57 — `attachments-http.itest.ts`: faltam os casos que o invariante I10 nomeia e o isolamento por fatura
<!-- lote 09, identificador provisório L09-09 -->
- **Área:** testes · **Severidade:** baixa/média · **Estado:** confirmado (lacunas por leitura do ficheiro e de `platform/attachments/*`)
- **Onde:** `apps/api/test/integration/attachments-http.itest.ts`.
- **O quê:**
  - I10 pede teste com «nomes com travessia de diretórios». O único nome enviado é `fatura-ficticia.pdf`/`foto.png`; a asserção é `storageKey` não conter `fatura` (linha 85). Não há caso com `../`, barras, CR/LF ou aspas em `X-File-Name`, nem a verificação do `Content-Disposition` resultante (o código usa `encodeURIComponent`, `attachments.controller.ts:99`, mas nada o fixa).
  - Isolamento: outra casa é testada no download, na listagem por `contractId` e no upload para contrato e fatura. Falta listar por `billId` e descarregar um anexo de fatura com a outra casa.
  - Não há caso no limite exato de tamanho (10 MiB aceita, 10 MiB + 1 recusa); o teste usa 10 MiB + 5 bytes.
  - Os testes dependem da ordem: «records the action in the audit trail» (89-97), `toHaveLength(1)` (132) e o bloco negativo assumem os uploads anteriores. `afterAll` chama `t.close()` sem `?.` (58): se `startApp` falhar, o erro original fica tapado por um `TypeError`.
  - O teste de hash adulterado fixa 500 como contrato (163) e só verifica que o corpo não contém `%PDF`; não verifica o formato Problem Details nem a ausência de stack (I7).

### FIN-T58 — Duplicação e buracos nos specs de datas de recorrência
<!-- lote 09, identificador provisório L09-10 -->
- **Área:** testes · **Severidade:** baixa · **Estado:** confirmado
- **Onde:** `recurring/cancel-timing.spec.ts`, `recurring/end-plan.spec.ts`, `recurring/due-dates.spec.ts`.
- **O quê:** `planEnd`, `proportionalAmount` e `lastChargeDate` são testados duas vezes com os mesmos casos (ADVANCE, ARREARS, override, variável, teto de um ciclo) em `cancel-timing.spec.ts:13-68` e `end-plan.spec.ts:6-66`; `nextDueDates` em `cancel-timing.spec.ts:70-91` e `due-dates.spec.ts`. Sem cobertura em nenhum: `BIWEEKLY`, `BIMONTHLY`, `SEMIANNUAL` (existem em `BASE_DAYS` e `MONTH_STEP`); `samePeriod` quinzenal; `isCurrentPeriod` (usada em `recurring.service.ts:518`, sem nenhuma referência em testes); regra anual a 29 de fevereiro; cancelamento ARREARS antes do primeiro vencimento (ramo `?? schedule.startDate`, `end-plan.ts:78`); moeda com 0 casas (ver FIN-12).
- **Recomendação:** fundir os dois ficheiros e gastar os casos nas frequências e fronteiras em falta.

### FIN-T59 — `commitments.spec.ts`: a base falsa nunca devolve pagamentos nem ajustes
<!-- lote 09, identificador provisório L09-11 -->
- **Área:** testes · **Severidade:** baixa · **Estado:** confirmado
- **Onde:** `recurring/commitments.spec.ts:93-97`; produção em `recurring/commitments.ts:49-58`.
- **O quê:** `bill.findMany` devolve sempre `payments: [], adjustments: []`. A frase do contrato «counts what the bill still asks for (nothing once paid)» não é exercitada: fatura parcialmente paga, paga por inteiro ou com ajuste. Em produção, uma fatura paga por inteiro produz um compromisso com `amount` igual ao `outstanding` (zero) em vez de não produzir linha (`commitments.ts:57`); não segui os consumidores para saber se a linha a zero aparece em algum ecrã (plausível, inofensivo na soma).
- **Nota:** a base falsa filtra por casa, mas de forma que um filtro em falta se nota (devolve a fatura alheia e o resultado muda); não é o padrão IMP-T03.

### FIN-T60 — O teste de carga «numa única fatura» espalha as operações por três faturas
<!-- lote 10, identificador provisório L10-01 -->
- **Área:** testes. **Severidade:** média. **Estado:** confirmado.
- **Onde:** `it/concurrency.itest.ts:15-17, 19-43, 129-195`.
- **O quê:** `nextDate()` devolve um ano novo a cada chamada (`YEAR + seq++`). No bloco
  «mixed load on a single statement (deadlock stress)»: a compra inicial de `cardWithStatement`
  fica no ano N (fatura `statementId`); as 10 compras concorrentes usam `date = nextDate()`
  (ano N+1, outra fatura); a compra `first` que é cancelada usa outro `nextDate()` (ano N+2,
  terceira fatura); os 3 pagamentos apontam para `statementId` (ano N).
  ```ts
  const nextDate = () => new Date(Date.UTC(YEAR + seq++, 5, 10));
  ...
  const date = nextDate();                       // compras concorrentes
  const first = await transactions.createExpense(... date: nextDate() ...);  // a cancelada
  ... payCardStatement({ ..., date: nextDate(), statementId })              // fatura inicial
  ```
- **Porque importa:** o título e o comentário prometem «purchases, payments and cancellations
  in parallel … leave the statement equal to its postings» numa fatura. Cada fatura recebe um
  único tipo de operação; a verificação final (`totalAmount`/`paidAmount` contra postings) nunca
  vê compra, pagamento e cancelamento intercalados no mesmo agregado. Os pagamentos (3 × 30)
  nunca se aproximam da dívida (200), por isso o limite também não é disputado. O bloqueio
  consultivo do cartão continua a ser disputado, portanto o teste ainda prova «não há erro
  5xx», mas não o invariante que anuncia.
- **Além disso:** nenhuma das operações toma os bloqueios na ordem cartão → linha
  (`recordCardRefund` com `purchaseTransactionId`, `payCardStatement` com
  `linkToTransactionId`), que é a ordem inversa de `cancel` (linha → cartão). O par do FIN-07
  não está neste teste, logo este «deadlock stress» não o pode apanhar.
- **Recomendação:** fixar uma data dentro do mesmo ciclo para compras, compra a cancelar e
  pagamentos; pôr os pagamentos a disputar o limite; acrescentar o par `cancel(compra)` contra
  `recordCardRefund(compra)`.

### FIN-T61 — «concurrent purchase and cancellation» não cancela nada
<!-- lote 10, identificador provisório L10-02 -->
- **Área:** testes. **Severidade:** baixa. **Estado:** confirmado.
- **Onde:** `it/concurrency.itest.ts:74-96`.
- **O quê:** o corpo só faz 8 compras concorrentes. A última asserção
  (`statements.some((s) => s.id === statementId)`) é sempre verdadeira: a fatura foi criada na
  preparação. O que o teste prova de facto (e bem) é a criação concorrente da mesma fatura nova e
  o recálculo; o nome engana quem procura cobertura de cancelamento.
- **Recomendação:** renomear, ou acrescentar o cancelamento concorrente; retirar a asserção trivial.

### FIN-T62 — A evolução de saldos do dashboard depende do relógio real e o ramo «hoje» fica por testar
<!-- lote 10, identificador provisório L10-03 -->
- **Área:** testes (finanças). **Severidade:** média. **Estado:** confirmado.
- **Onde:** `it/dashboard-balance-trend.itest.ts:14, 38-69`; código em
  `fin/dashboard/dashboard.controller.ts:98-117`.
- **O quê:** `balanceTrend` não usa o `reference` passado ao `summary`: lê
  `householdToday(this.prisma, householdId)` (relógio real) para filtrar meses e para o corte.
  ```ts
  const today = await householdToday(this.prisma, householdId);
  ...
  .filter((from) => from.getTime() <= today.getTime());
  const cutoff = end.getTime() > today.getTime() ? today : end;
  ```
  O teste passa `REFERENCE = 2026-11-15` e espera seis meses até `2026-11`, com a conta BRL
  aberta a 20/11 já contada em novembro. Isso só é verdade porque o relógio real está depois de
  30/11/2026. Não há `vi.useFakeTimers` (ao contrário de `accounts-current-balance.itest.ts`).
- **Cenário:** relógio a 16/11/2026 (o projeto já existia): corte = 16/11, a conta BRL (abertura
  20/11) fica de fora, a linha 65 falha. Depois de novembro passa sempre, mas os dois ramos que
  usam «hoje» (mês em curso com corte em hoje; meses ainda não começados excluídos) nunca correm.
- **Porque importa:** é exatamente a zona do FIN-08 (conversão dupla de «hoje»); nenhum teste
  deste lote a consegue apanhar. O `reference` do dashboard e o «hoje» do `balanceTrend` são duas
  fontes de tempo no mesmo resumo, e só uma é controlada pelo teste.
- **Recomendação:** congelar o relógio no teste e acrescentar os casos «mês em curso» e «mês
  futuro», com um agregado noutro fuso perto da meia-noite.

### FIN-T63 — Correção de transações: só um dos motivos de recusa é testado; revisão e rota sem cobertura
<!-- lote 10, identificador provisório L10-04 -->
- **Área:** testes (finanças). **Severidade:** média. **Estado:** confirmado. Alarga o FIN-T03.
- **Onde:** `it/transaction-correction.itest.ts` (todo); código em
  `fin/transactions/transactions.service.ts:1310-1369`.
- **O quê:** `assertCorrectable` tem oito condições (tipo, cancelada, fatura de cartão, parcela,
  `billId`, estorno, benefício, reembolsos ligados, conta de cartão ou benefício). O ficheiro só
  exercita «já cancelada» (l. 107-134). `grep` por `.correct(` e por `/correct` em `test/`: não há
  outro teste do serviço nem nenhum teste HTTP da rota `POST :id/correct`.
- **Lacunas concretas:**
  - recusas por cartão, parcela, reembolso ligado, estorno e benefício: uma mutação que retire
    qualquer delas passa a suite;
  - nenhuma asserção sobre `TransactionRevision` (I8 exige ligação ao estado anterior) nem sobre
    as postings do original ficarem intactas;
  - nenhuma corrida: `correct` contra `cancel`, contra `refunds.link` e contra outro `correct`
    (Standard §3.3, «operação contra o que a invalida»);
  - o caso do FIN-01 (despesa ligada a cobrança ou a pagamento de fatura) continua sem teste.
- **Asserções fracas:** l. 159 `rejects.toBeDefined()` aceita qualquer falha (as verificações de
  estado a seguir salvam o teste, mas o motivo da recusa não é provado); l. 102
  `JSON.stringify(corrected.changedFields).not.toContain('13.50')` não consegue falhar, porque
  `changedFields` é `Object.keys(expense)` (nomes de campos). O sítio onde um valor podia escapar
  é `reason`, que não é verificado.
- **Recomendação:** uma tabela de casos por motivo de recusa, asserção da revisão, e as três corridas.

### FIN-T64 — Idempotência concorrente: uma só ronda, sem o caso «mesma chave, outro conteúdo» em paralelo
<!-- lote 10, identificador provisório L10-05 -->
- **Área:** testes (finanças). **Severidade:** média. **Estado:** confirmado no lote; fora do lote por verificar.
- **Onde:** `it/idempotency-concurrent.itest.ts:1-10, 28-72, 147-188, 190-242`; código em
  `fin/transactions/transactions.service.ts:97-125, 1597-1610, 1637-1692`.
- **O quê:**
  - cada corrida corre uma vez (`Promise.all` de 3 ou de 2). O Standard §3.3 pede várias rondas
    e a frequência observada; `refunds.itest.ts` fá-lo (6 rondas), este ficheiro não;
  - o cabeçalho promete «third (different data) rejected», mas o caso com conteúdo diferente
    (l. 107-145) é sequencial. O ramo `replayOnKeyRace` → `replay()` → `ConflictException` (perdedor
    da corrida com conteúdo diferente) não é exercitado;
  - «depois de reiniciar a API» e «depois de a resposta se perder» (§3.3) não têm teste aqui;
  - só despesa e receita em conta. `createTransfer` com chave (linhas esperadas calculadas por
    `transferPostings`, com tarifa e duas moedas) e despesa em cartão com `originalAmount` não
    aparecem neste ficheiro;
  - o teste de isolamento (l. 190-242) só afirma `result1.id !== result2.id`. Consegue falhar (sem
    o prefixo por household a segunda escrita dava P2002 e o `replay` filtrado devolvia `null`), mas
    não verifica que cada household ficou com exatamente uma transação nem o saldo;
  - três títulos «RED:» (l. 28, 74, 107): confirma o FIN-T07.
- **Por verificar:** `grep idempotencyKey` encontra outros ficheiros fora do lote
  (`card-statements`, `card-foreign-purchase`, `review-findings`, `input-validation`,
  `http/write-isolation-http`, …) que não li; parte destas lacunas pode estar coberta lá
  (`card-statements.itest.ts:439` corre `recordCardRefund` três vezes em paralelo).
- **Recomendação:** rondas; par «mesma chave, montante diferente» em paralelo; transferência com
  tarifa e câmbio.

### FIN-T65 — Os 18 ficheiros chamam os serviços diretamente: validação de entrada, guards e papéis ficam fora
<!-- lote 10, identificador provisório L10-07 -->
- **Área:** testes. **Severidade:** média. **Estado:** confirmado no lote; cobertura HTTP fora do lote por verificar.
- **Onde:** todos os ficheiros do lote instanciam `connect()` e chamam `transactions.*`,
  `accounts.*`, `refunds.*`, etc. (`it/helpers.ts`).
- **O quê:** é o IMP-T08 aplicado a finanças. Os negativos de isolamento do lote passam um
  `householdId` errado ao serviço; provam o filtro do serviço, mas não que a rota tira o
  `householdId` da sessão, nem os DTO (`new Date(dto.date)`, `@Length`, formatos de dinheiro), nem
  o papel de só leitura, sessão revogada ou anónimo (I2, Standard §3.4). O `viewer` é sempre
  `{ role: 'OWNER', personId: null }`, exceto em `global-visibility.itest.ts`.
- **Confirmado:** a rota `POST finance/transactions/:id/correct` não tem nenhum teste HTTP
  (`grep "/correct" test/` vazio).
- **Por verificar:** existem `it/http/financial-http.itest.ts`, `transfers-refunds-http.itest.ts`
  e `write-isolation-http.itest.ts`, fora do lote, que não li.
- **Recomendação:** confirmar no lote de testes HTTP que cada rota de escrita deste lote tem um
  negativo de isolamento e um de papel; acrescentar a correção.

### FIN-T66 — Dinheiro comparado com `Number` e `toBeCloseTo`; oráculo tirado do próprio código
<!-- lote 10, identificador provisório L10-08 -->
- **Área:** testes. **Severidade:** baixa. **Estado:** confirmado.
- **Onde:** `it/concurrency.itest.ts:67, 71, 93-94, 190-192`; `it/budgets.itest.ts:193-204`;
  `it/refunds.itest.ts:104, 413`; `it/installment-purchase-recalc.itest.ts:46`.
- **O quê:** `it/helpers.ts` tem `sumAmounts` precisamente para «nunca `Number`» (ADR-0013), mas
  estes pontos somam e comparam com `Number`. Em `budgets.itest.ts:176-205` o esperado por mês é
  a soma das postings que o próprio `createInstallmentPurchase` gravou e a comparação é
  `toBeCloseTo(expected, 6)`: prova que o orçamento concorda com as postings, não que 100/3 dá
  33,33 + 33,33 + 33,34. O Standard §3.2 pede oráculo independente e exatidão ao cêntimo.
- **Cenário:** uma regressão na divisão que pusesse o resto na primeira parcela, ou que perdesse
  um cêntimo de forma consistente nas postings, passa este teste.
- **Recomendação:** `sumAmounts`/texto exato e valores esperados escritos à mão.

### FIN-T67 — «The database itself refuses»: três recusas sem dizer qual restrição
<!-- lote 10, identificador provisório L10-09 -->
- **Área:** testes. **Severidade:** baixa. **Estado:** confirmado.
- **Onde:** `it/refunds.itest.ts:708-720`.
- **O quê:** só a primeira asserção identifica a causa (`/Unique constraint/`). As outras três
  usam `rejects.toThrow()` (IMP-T04). As restrições existem
  (`prisma/migrations/20261126230000_refund_links/migration.sql:42-47`: `amount_positive`,
  `distinct`, `unlink_reason`, índice único parcial), mas qualquer erro faz o teste passar: por
  exemplo, a l. 716-718 quer provar `amount > 0` e passaria igualmente se a falha viesse de outra
  coluna. Retirar um dos CHECK numa migration futura pode não partir o teste se outro erro surgir.
- **Recomendação:** afirmar o nome da restrição na mensagem.

### FIN-T68 — «deleting a whole household still works with links in place» não apaga nenhum household
<!-- lote 10, identificador provisório L10-10 -->
- **Área:** testes. **Severidade:** baixa. **Estado:** confirmado.
- **Onde:** `it/refunds.itest.ts:803-811`.
- **O quê:** o teste faz `refundLink.deleteMany` e depois `transaction.deleteMany`, e afirma que
  não sobram ligações. Não chama nenhum apagamento de household nem exercita as chaves
  estrangeiras `NO ACTION` das ligações para transações; só prova que dois `deleteMany` na ordem
  certa funcionam.
- **Recomendação:** apagar o household (ou a rotina real de limpeza) ou renomear.

### FIN-T69 — Corridas de D13 e D17 com um só disparo e sem estado final
<!-- lote 10, identificador provisório L10-11 -->
- **Área:** testes. **Severidade:** baixa. **Estado:** confirmado.
- **Onde:** `it/decisions-d13-d17.itest.ts:150-156, 250-267`.
- **O quê:** em D13 o resultado do `Promise.allSettled` é descartado: não se afirma que as recusas
  são de negócio nem quantas alterações entraram, só que há duas versões em vigor. Em D17
  (`dismissCharge` contra `matchCharge`) corre-se uma vez e afirma-se «um ganhou»; não se verifica
  que o estado final é coerente (cobrança `DISMISSED` sem `expectedChargeId` na despesa, ou
  `MATCHED` com ele) nem que a recusa é um 409. O código usa `updateMany` condicional
  (`fin/recurring/recurring.service.ts:538-542, 820-824`) e está correto por leitura; o teste é
  que prova pouco.
- **Recomendação:** rondas, `expectCleanRefusals` como em `refunds.itest.ts`, e consulta do estado final.

### FIN-T70 — Visibilidade global: título promete escrita; isolamento com duas asserções
<!-- lote 10, identificador provisório L10-12 -->
- **Área:** testes. **Severidade:** baixa. **Estado:** confirmado.
- **Onde:** `it/global-visibility.itest.ts:119-123, 182-189`.
- **O quê:** «uma conta de outra pessoa abre-se e altera-se» só chama `assertVisible`; nenhuma
  escrita por um membro é feita. O teste final («outra casa não vê nada disto») só verifica
  `accounts.assertVisible` e `transactions.assertVisible`; listas, totais, dashboard, relatório,
  candidatos de reembolso e pares de transferência não têm negativo aqui (alguns têm noutros
  ficheiros do lote). Nota: com `seesEveryHolder` a devolver sempre `true`
  (`src/platform/visibility/holder-visibility.ts:23-25`), os ramos restritivos de
  `visibleAccountsWhere`, `hiddenAccountIds`, `noHiddenPostings` e `assertTransactionsVisible`
  são código sem execução e sem teste; é decisão do ADR-0050, mas se a política por titular voltar,
  volta sem rede.
- **Recomendação:** renomear o teste ou acrescentar a escrita; completar os negativos.

### FIN-T71 — Faturas: «from another provider» testa um id inexistente; sem negativo de outro household
<!-- lote 10, identificador provisório L10-13 -->
- **Área:** testes. **Severidade:** baixa. **Estado:** confirmado.
- **Onde:** `it/dashboard-reports-bills.itest.ts:221-228`; código em
  `fin/bills/bills.service.ts:386-412`.
- **O quê:** a segunda asserção usa `newId()` e recebe 404; o ramo
  `previous.providerId !== current.providerId` (400) nunca corre, apesar do título. Também não há
  teste com `previousBillId` de outro household (o código filtra por `householdId` na l. 388;
  confirmado por leitura, sem teste que o proteja).
- **Recomendação:** dois casos: fatura de outro fornecedor do mesmo household (400) e fatura de
  outro household (404).

### FIN-T72 — PRF-003 em três ficheiros com cenários repetidos, código morto e um teste que testa o Prisma
<!-- lote 10, identificador provisório L10-14 -->
- **Área:** testes. **Severidade:** baixa. **Estado:** confirmado.
- **Onde:** `it/installment-purchase-concurrency.itest.ts:25-37`;
  `it/installment-purchase-recalc.itest.ts:50-82`; `it/prf-003-installment-load.itest.ts:73-114`.
- **O quê:**
  - compras concorrentes de 120 parcelas em dois ficheiros (6 e 2 em paralelo); rollback por
    falha injetada em dois ficheiros (`recalculateCard` e `createTransactionsBatch`);
  - em `installment-purchase-concurrency` a função `one` mede tempo (`t0`, `performance.now()`) e
    devolve milissegundos que ninguém usa;
  - `prf-003…:99-114` adormece 6 s dentro da transação para provocar P2028 e afirma
    `code === 'P2028'`: prova que o Prisma tem um limite de 5 s e faz rollback, não um
    comportamento da aplicação, e fixa como contrato que o erro cru do Prisma chega ao chamador
    (que na API será um 500). Custa 6 s por execução;
  - nenhum dos três verifica, depois da concorrência, que os totais das faturas batem com as
    postings (o de `recalc` fá-lo, mas sem concorrência e com `Number`);
  - a etiqueta `'CONC'` é usada em dois ficheiros.
- **Recomendação:** juntar num ficheiro; decidir o que o cliente deve ver num P2028 e testar isso.

### FIN-T73 — Anos aleatórios sem semente
<!-- lote 10, identificador provisório L10-15 -->
- **Área:** testes. **Severidade:** baixa. **Estado:** confirmado.
- **Onde:** `it/budgets.itest.ts:21-25`; `it/concurrency.itest.ts:15-17`.
- **O quê:** `2100 + Math.floor(Math.random() * 7000)`. O comentário justifica com «para nada se
  misturar numa base partilhada», mas os dados já são isolados por um household novo por execução.
  A aleatoriedade não é registada (Standard §9 pede a semente) e leva os testes a datas até ao ano
  9099, onde uma falha dependente do ano (bissexto, dia da semana) não se reproduz.
- **Recomendação:** ano fixo por teste.

### FIN-T74 — Orçamentos: a corrida não verifica o valor final; limites de entrada por testar
<!-- lote 10, identificador provisório L10-16 -->
- **Área:** testes (finanças). **Severidade:** baixa. **Estado:** testes confirmado; defeito de produção plausível.
- **Onde:** `it/budgets.itest.ts:68-79, 95-111`; `fin/budgets/budgets.service.ts:148-157`.
- **O quê:** três `setLimit` simultâneos (100, 120, 130): afirma-se um orçamento, uma linha e três
  eventos, mas não que o valor final é o `new=` do último evento nem que os `previous=` encadeiam.
  Um bug que gravasse a auditoria com o `previous` lido antes do bloqueio passava.
  `setLimit` só verifica `> 0`: não chama `assertCurrencyPrecision` nem valida a moeda. Não há
  teste com `'100.001'`, com valor negativo, nem com moeda inválida.
- **Plausível:** `plannedAmount: '100.001'` em EUR é aceite pelo serviço. Falta ver o DTO do
  controlador de orçamentos (fora do lote). Toca no FIN-26.
- **Recomendação:** afirmar o encadeamento da auditoria; casos de precisão e moeda.

### FIN-T75 — Rede de segurança do livro: só o caminho unitário; o lote em bloco fica de fora
<!-- lote 10, identificador provisório L10-17 -->
- **Área:** testes. **Severidade:** baixa. **Estado:** confirmado.
- **Onde:** `it/ledger-safety-net.itest.ts:50-100`; `fin/ledger/ledger.service.ts:143-213`.
- **O quê:** os testes de desequilíbrio e de posse usam `createTransaction`. O caminho
  `createTransactionsBatch` (usado pelas parcelas, com `createMany` e validação «uma vez para o
  conjunto») não tem teste de desequilíbrio, de conta ou categoria de outro household, nem de
  lote misto. Hoje só é chamado com dados validados, por isso o risco é de regressão.
  O teste «the balance report» é o FIN-T05 (confirmo, l. 120-121).
- **Recomendação:** repetir os três casos sobre o lote.

### FIN-T76 — Casts `as never` que não fazem falta e escondem deriva de assinatura
<!-- lote 10, identificador provisório L10-18 -->
- **Área:** testes. **Severidade:** baixa. **Estado:** confirmado.
- **Onde:** `it/concurrency.itest.ts:33`; `it/opening-balance-merchant.itest.ts:132`;
  `it/decisions-d13-d17.itest.ts:308`; `it/list-cursor.itest.ts:137, 147`.
- **O quê:** `cards.create({... creditLimit ...} as never)`: `creditLimit?: string` existe na
  assinatura (`fin/cards/cards.service.ts:157`), o cast é desnecessário e desliga a verificação de
  tipos de todo o argumento. Em `calendar.createManual(... as never)` não confirmei a assinatura.
- **Recomendação:** retirar os casts; se o tipo não aceitar o objeto, o teste está a passar um
  campo que a produção ignora.

### FIN-T77 — Testes «I1» que usam um id inexistente: não conseguem falhar por quebra de isolamento
<!-- lote 11, identificador provisório L11-03 -->
- **Área:** testes. **Severidade:** médio. **Estado:** confirmado.
- **Onde:** `apps/api/test/integration/http/remaining-routes-http.itest.ts:244-251` («a outra casa não casa nem descarta uma cobrança alheia (I1)») e `277-279` («a outra casa não lê o extrato de um cartão alheio (I1)»); `apps/api/test/integration/http/transfers-refunds-http.itest.ts:205-210` (desligar reembolso como casa B com `randomUUID()`).
- **O quê:** os três usam `RANDOM`/`randomUUID()`, um id que não existe em casa nenhuma. O 404 sai igual para o dono. Se o filtro de `householdId` fosse retirado de `matchCharge`, do extrato do cartão ou de `refunds.unlink`, os testes continuavam verdes. O primeiro também não chama `dismiss`, apesar do título.
- **Porque importa:** contam como negativos de isolamento (I1, Standard §3.4) e o `INTEGRATION_TESTS.md` pede «um id de outra casa». O cabeçalho do ficheiro (linha 9) apresenta «não encontrado» e «outra casa» como equivalentes; não são.
- **Recomendação:** criar o recurso na casa A (cobrança gerada por uma recorrência, extrato de um cartão com compra, ligação de reembolso ativa), tentar com a sessão B, exigir 404 **e** estado inalterado na base.

### FIN-T78 — Testes HTTP cujo título promete mais do que o corpo faz
<!-- lote 11, identificador provisório L11-04 -->
- **Área:** testes. **Severidade:** médio (em conjunto). **Estado:** confirmado.
- **Onde e o quê** (`remaining-routes-http.itest.ts` salvo indicação):
  - `298-306` «recusa uma taxa não numérica»: o corpo envia `{ base, quote, rate, date }`, campos que o DTO não tem (os reais são `fromCurrency`, `toCurrency`, `referenceDate`, `source`; ver `audit-trail.itest.ts:170-176`). O 400 vem de `forbidNonWhitelisted` e dos obrigatórios em falta; `rate: 'seis'` aceite não faria o teste falhar. E «regista» nunca regista uma taxa válida.
  - `209-218` «ligar com movimentos inexistentes é recusado»: crédito e despesa são o mesmo `RANDOM`, por isso o 400 é `REFUND_SELF_REFERENCE` (`refunds.service.ts`, `ids.includes(input.creditTransactionId)`), não «inexistente».
  - `154-187` «…e o estorno de um cartão de benefício fica ligado à compra»: não há estorno nem cartão de benefício no corpo.
  - `283-296` «…e recusa uma regra sem texto»: não há pedido recusado.
  - `101-130`: `other` e `expense` vêm ambos de `categoryOf(a, 'EXPENSE')` (mesma linha), logo a «alteração de categoria» é um no-op.
  - `308-311` «recusa um período inválido»: testa uma data impossível; `TRANSFER_PERIOD_INVERTED` (`transfer-pairing.service.ts:156`) não tem teste em lado nenhum (grep por código em `test/` e `src/**/*.spec.ts`).
  - `transfers-refunds-http.itest.ts:131-148` «a casa B não emparelha, nem desfaz … (404, nada é alterado)»: B nunca chama `unpair` e nada verifica o estado dos movimentos de A.
- **Recomendação:** alinhar título e corpo; nos casos de recusa, afirmar o `messageCode`.

### FIN-T79 — Recusas de emparelhamento afirmadas só pela classe da exceção, com vários guardas a montante
<!-- lote 11, identificador provisório L11-05 -->
- **Área:** testes. **Severidade:** médio. **Estado:** confirmado.
- **Onde:** `apps/api/test/integration/review-findings.itest.ts:67-96`; `apps/api/test/integration/transfer-unpair.itest.ts:209-220`; `transfer-pairing.service.spec.ts:77-82`.
- **O quê:** nenhum teste do repositório nomeia `TRANSFER_BENEFIT_CARD_NOT_PAIRABLE`, `TRANSFER_REFUND_NOT_PAIRABLE`, `TRANSFER_REFUND_LINKED`, `TRANSFER_CARD_OUTFLOW_NOT_PAIRABLE`, `TRANSFER_FEE_OUT_OF_RANGE`, `TRANSFER_CHANGED_CONCURRENTLY`, `TRANSFER_UNPAIR_STATE_UNKNOWN`, `TRANSFER_STATEMENT_ONLY_CARD` nem `TRANSFER_FEE_NOT_ON_CARD_PAYMENT`.
  - «pairing never rewrites benefit card movements»: os dois casos são recusados antes pelo guarda de reembolso (`toItem`, linhas 268-270: o estorno tem `reversalOfId`, a compra tem estorno ativo). Retirar o guarda de `MEAL_BENEFIT` (279-281) não faz falhar nada; nunca se tenta emparelhar uma compra de benefício simples.
  - «refuses a fee that is not smaller than the debit»: débito 100, crédito 100, taxa 100. Sem a verificação de `TRANSFER_FEE_OUT_OF_RANGE` o capital fica 0 e `isPairable` devolve falso → continua `BadRequestException`. O teste não deteta a remoção da regra.
- **Recomendação:** `rejects.toMatchObject({ response: { messageCode: … } })` e um caso por guarda que só esse guarda possa recusar. Corresponde ao padrão IMP-T04.

### FIN-T80 — `test/integration/http/app.ts` já divergiu de `main.ts`
<!-- lote 11, identificador provisório L11-06 -->
- **Área:** testes (infraestrutura). **Severidade:** médio. **Estado:** confirmado (comparação linha a linha).
- **Onde:** `apps/api/test/integration/http/app.ts:50-69` contra `apps/api/src/main.ts:27-65`.
- **O quê:** o comentário diz «mesma configuração de `src/main.ts`». Faltam: `app.use(rejectExcessiveNesting)` (main.ts:44), `app.set('trust proxy', …)` (main.ts:34), `methods` do CORS (main.ts:51) e `setActiveLocale`. O filtro é sempre `new ProblemDetailsFilter(false)`: nenhum itest HTTP corre o filtro em modo produção (I7).
- **Porque importa:** a profundidade de JSON só tem teste unitário do middleware (`json-depth.middleware.spec.ts`), não a prova de que está montado; `trust proxy` muda `req.ip`, de que dependem os limites de tentativas. A cópia manual garante que a próxima alteração em `main.ts` volta a divergir.
- **Recomendação:** extrair de `main.ts` uma função `configureApp(app, config)` usada pelos dois; acrescentar um caso com `ProblemDetailsFilter(true)` a provar que um erro inesperado não devolve stack.

### FIN-T81 — `audit-round2.itest.ts`: asserções que quase não conseguem falhar, `Number` em dinheiro e datas aleatórias fora do intervalo da API
<!-- lote 11, identificador provisório L11-07 -->
- **Área:** testes. **Severidade:** médio. **Estado:** confirmado.
- **Onde:** `apps/api/test/integration/audit-round2.itest.ts`.
- **O quê:**
  - `15-17`: `YEAR = 2100 + Math.floor(Math.random() * 7000)`, datas entre 2100 e ~9110, sem semente registada. `isCivilDate` (`src/shared/validation.ts:17-26`) só aceita anos até 2999, precisamente porque a aritmética de ciclos falhava com anos altos. Os testes de cartão e parcelas correm assim em datas que a API recusa, diferentes em cada execução (Standard §9: semente).
  - `37-39`: `expect(r instanceof Error || moved === 898).toBe(true)`: passa com qualquer exceção (incluindo um `TypeError`) e compara dinheiro com `Number`.
  - `57`, `72`, `149`: `r instanceof Error` / `rejects.toThrow()` sem tipo nem código. O de «another household» (60-73) diz «accounts and categories» e só testa a conta de destino, sem verificar que nada foi escrito.
  - `109`, `136`, `150`: `Number(...)` sobre montantes, contra a regra do próprio `INTEGRATION_TESTS.md` («nunca `Number`»).
  - `20`: o oráculo é `ledger.accountBalance`, que não tem nenhum chamador em `src/` (FIN-22); o saldo que a aplicação mostra vem de `accounts.listWithBalances`.
  - `85`, `120`: `as never` no input de `cards.create` para fazer passar `creditLimit`.
- **Recomendação:** datas fixas em 2026, `refused()`/`refusalOf` com código, `fixedAmount` e `listWithBalances`.

### FIN-T82 — Guarda da base: o parâmetro `host` da query não é verificado; a guarda é opcional por ficheiro
<!-- lote 11, identificador provisório L11-12 -->
- **Área:** testes (infraestrutura). **Severidade:** baixo. **Estado:** plausível (não verifiquei no motor do Prisma se `?host=` substitui o anfitrião; é o comportamento documentado para sockets).
- **Onde:** `apps/api/test/integration/database-guard.ts:30-37`; `helpers.ts:32-34`.
- **O quê:** só `url.hostname` e o último segmento do caminho são verificados. `postgresql://127.0.0.1/homeerp_it?host=<outro>` passa a guarda; se o motor der prioridade a `host` da query, a ligação vai para outro sítio. Além disso a guarda só corre em quem chama `connect()`/`startApp()`: um itest que crie `new PrismaService()` diretamente usa o `DATABASE_URL` do ambiente sem verificação (hoje todos os itests com base passam por `helpers`/`app`; os dois que não importam, `orphan-scheduler` e `import-encoding-and-description`, não usam base).
- **Recomendação:** recusar URLs com `host` na query; pôr a guarda num `globalSetup`/`setupFiles` de `vitest.integration.config.ts` para valer para todos. `database-guard.spec.ts` não tem caso para `?host=` nem para credenciais com `@` no utilizador.
- **Nota:** o resto da guarda está bem (ver «O que está bem»).

### FIN-T83 — Estado global partilhado entre ficheiros de teste (`instanceSettings`)
<!-- lote 11, identificador provisório L11-13 -->
- **Área:** testes (infraestrutura). **Severidade:** baixo. **Estado:** confirmado (leitura); efeito noutros ficheiros não verificado.
- **Onde:** `review-round2.itest.ts:166-204`; `http/app.ts:121-127`.
- **O quê:** o teste «5 and 9» altera a linha única de `instanceSettings` e, no `finally`, grava `registrationOpen: true, adminUserId: null` em vez dos valores que encontrou. `openRegistration` deixa o registo aberto para sempre. A base é partilhada e os ficheiros correm em série (e em *shards* no CI), pelo que qualquer teste sobre «registo fecha depois do primeiro utilizador» ou sobre o administrador depende da ordem.
- **Recomendação:** guardar e repor os valores anteriores; documentar em `INTEGRATION_TESTS.md` que `instanceSettings` é estado global.

### FIN-T84 — Testes acoplados ao texto traduzido e ao `actorType` fixo
<!-- lote 11, identificador provisório L11-14 -->
- **Área:** testes. **Severidade:** baixo. **Estado:** confirmado.
- **Onde:** `audit-trail.itest.ts:73-79` (faz `reason.replace('Categoria: ', '').split(' → ')`), `139` (`actorType: 'HUMAN'`), `225-236`; `input-validation.itest.ts` (`/casas decimais/`, `/cart/i`); `review-round2.itest.ts:141` (`stringContaining('excede')`).
- **O quê:** a cadeia de auditoria da recategorização é verificada pelo texto pt-PT do motivo (FIN-04/FIN-25): mudar o idioma da instalação ou o texto parte o teste, e corrigir o FIN-04 (ids em vez de nomes) obriga a reescrevê-lo. O filtro `actorType: 'HUMAN'` fixa o FIN-16. O teste de arquivamentos concorrentes fixa como correto um evento `category.updated` para uma escrita que não mudou nada.
- **Recomendação:** afirmar por `messageCode`/campos estruturados; para a cadeia, guardar ids de/para no evento.

### FIN-T85 — Pormenores de qualidade nos testes
<!-- lote 11, identificador provisório L11-15 -->
- **Área:** testes. **Severidade:** baixo. **Estado:** confirmado.
- `review-findings.itest.ts:98-118`: corrida de `pair` com uma única ronda e sem afirmar que as recusas são 409/400 (um deadlock ou 500 passava). Standard §3.3 pede várias rondas e o par «operação contra o que a invalida»: não há teste de `pair` contra `cancel`/`correct` de um original, nem de dois pares a disputar a mesma perna.
- `review-round2.itest.ts:258` `rejects.toThrow()` sem tipo; `268` `expect(rule.id).toBeTruthy()` sem valor; `170` e-mail em `@exemplo.local` (a regra do projeto é `.test`/`.example`).
- `audit-trail.itest.ts:239-274`: o `describe` diz «accounts and cards» e só testa contas; `253` usa `new Date()` com hora como data civil.
- `input-validation.itest.ts:314-331`: os onze casos de plano recusado só exigem `BadRequestException`, sem código; o próprio comentário (328) reconhece o risco de «recusado pela razão errada».
- `financial-http.itest.ts:185-188`: «paginação por cursor» não usa cursor; `302-319` e `380-410` não verificam que o cartão/limite de A ficou igual; nenhum teste HTTP afirma um montante devolvido (só presença de ids por `JSON.stringify(...).toContain`).
- `transfers-refunds-http.itest.ts:80, 89, 162, 175`: `expect([200, 201, 204]).toContain(status)` em vez do código do contrato.
- `transfer-pairing.service.spec.ts:22-53`: mock que reimplementa o filtro de `householdId` (padrão IMP-T03); o negativo real existe por HTTP e em `transfer-unpair.itest.ts` só para `unpair`.
- `test/cross/input-validation.spec.ts:93-96`: sem caso positivo para `allocations`; a tabela de moedas (100-107) não inclui `CreateExpenseDto`, `CreateTransferDto.currency/receivedCurrency` nem `CreateRateDto.toCurrency`.
- `test/cross/quiescence.spec.ts:102`: espera fixa de 50 ms (potencial intermitência); diretórios de `mkdtemp` nunca removidos.
- `http/app.ts:38`: `const { prisma } = connect();` cria seis serviços só para validar a URL; bastava `assertDisposableDatabaseUrl`.
- `src/shared/error-catalog.ts:137` `useLocaleRegistryForTesting`: costura de teste exportada por código de produção.


### 4.2 Investimentos

### INV-T01 — `investments-access-reports-http.itest.ts`: título de I1 que testa outra coisa; relatórios só com código 200
<!-- lote 01, identificador provisório L01-T5 -->
- **Área:** testes. **Severidade:** baixo. **Estado:** confirmado.
- `:152-162`: «a outra casa não revoga um convite desta casa (I1)» espera 403 porque B não é administrador da instância; o filtro por household da revogação nunca é exercido (o próprio comentário o diz).
- `:184-204`: sete rotas de relatório e exportação verificadas só por `expect(200)`, sem um valor.
- `:31-66`: o percurso de investimentos verifica só códigos de estado (os valores estão no itest de serviço). Falta `reactivate` e as listagens no teste de isolamento HTTP, e não há papel só de leitura a tentar escrever.
- O ficheiro junta quatro áreas sem relação (investimentos, membros/convites, relatórios, instância).


### 4.3 Importação

### IMP-T09 — `csv-parser.spec.ts`: o teste de regressão do IMP-005 ao nível de `normalizeRows` não consegue falhar
<!-- lote 12, identificador provisório L12-09 -->
- **Área:** testes. **Severidade:** médio. **Estado:** confirmado.
- **Onde:** `fin/imports/csv-parser.spec.ts:344-356`.
```ts
if (result[0]!.errors.length === 0) {
  expect(result[0]!.amount).not.toBe('-1250.00');
}
```
- **O quê:** com o código atual a linha tem erro, logo nenhuma asserção corre. Se a regra se partisse («-12.50» com separador «,» lido como milhares), `readAmount` devolveria `-1250` (sem casas), que é diferente de `'-1250.00'`: o teste passava. O caso equivalente em `parseAmount` (linhas 182-198) está bem afirmado.
- **Recomendação:** `expect(errors).toHaveLength(1); expect(amount).toBeNull()`.

### IMP-T10 — `imports-file-readers.spec.ts`: três blocos não testam o defeito que o título nomeia
<!-- lote 12, identificador provisório L12-10 -->
- **Área:** testes. **Severidade:** médio. **Estado:** confirmado.
- **IMP-021 (linhas 70-101):** «should not be corrupted in Windows-1252» usa literais JavaScript; nenhum byte é descodificado. A descodificação está em `statementBytes` (`fin/imports/import-reading.ts:44-69`), que não tem spec unitário neste lote (existem `test/integration/import-original-bytes.itest.ts` e `import-encoding-and-description.itest.ts`, que não li).
- **IMP-017 (linhas 52-66):** todas as asserções estão dentro de `if (statement && statement.rows[0])`; se o detetor deixar de reconhecer o cabeçalho, passa sem afirmar nada.
- **IMP-022 (linhas 103-134):** «should not cause 400 errors» só chama `readCsv`/`toRows`, que nunca produzem 400.
- **Recomendação:** testar `statementBytes` com bytes Windows-1252 reais (e UTF-8 inválido, BOM UTF-16, `content` divergente); retirar os `if`.

### IMP-T11 — `import-preview.destinations.spec.ts`: o isolamento do movimento ligado é garantido pelo mock, não pela consulta
<!-- lote 12, identificador provisório L12-11 -->
- **Área:** testes. **Severidade:** médio. **Estado:** confirmado. Instância concreta do IMP-T03.
- **Onde:** spec linhas 31-43 (mock filtra `l.transaction.householdId === args.where.householdId`), 111-124 (caso `r8`), 137-139; produção `fin/imports/import-preview.ts:378-383`.
- **O quê:** a consulta real tem `transaction: { householdId }`. O mock aplica esse filtro por conta própria, sem ler `where.transaction`, e a asserção final só exige `householdId` e `importedRecordId`. Retirar a cláusula `transaction: { householdId }` do código deixa os 8 testes verdes.
- **Também:** os dois últimos casos de `getPreview` (linhas 173-197) apanham qualquer erro com `.catch(e => e)` e só afirmam `messageCode !== 'IMPORT_NOT_FOUND'`; um `TypeError` do stand-in satisfaz a asserção. O mock de `findFirst` implementa uma cláusula `OR[1].accountId.notIn` que nenhum teste exercita com efeito.
- **Recomendação:** afirmar o `where` completo e cobrir o isolamento num itest com dois households.

### IMP-T12 — Testes de `fingerprint` afirmam um mecanismo que não decide nada
<!-- lote 12, identificador provisório L12-12 -->
- **Área:** testes / importação. **Severidade:** baixo. **Estado:** confirmado (liga ao IMP-R13).
- **Onde:** `csv-parser.spec.ts:227-255`; `brazil-banks.spec.ts:55-58` («does not treat repeated transfers with different references as duplicates»); `brazil-csv.spec.ts:46-60`.
- **O quê:** a regra de duplicados é `duplicate-rule.ts` (`lineKey` = data, valor, moeda, texto; mais `externalId`). O `fingerprint` é gravado (`imports.service.ts:303-308`) e nunca comparado. Estes testes dão a entender que a deduplicação está coberta; o comentário em `imports.service.ts:236-237` («the per-record fingerprints still protect against duplicate transactions») é falso. Não verifiquei se a descrição do Banco do Brasil inclui o número do documento, que é o que a regra real precisaria para distinguir as duas linhas.
- **Recomendação:** reescrever com `duplicateRule` ou apagar com a coluna.

### IMP-T13 — Lacunas de cobertura nas zonas críticas dos specs unitários
<!-- lote 12, identificador provisório L12-13 -->
- **Área:** testes. **Severidade:** médio (conjunto). **Estado:** confirmado por leitura dos specs do lote; pode haver cobertura em itests que não li.
- **Separador decimal:** `statement-reader.spec.ts:265` fixa como comportamento esperado `'1.234'` com decimal «.» = `1.234` (três casas numa conta EUR). O teste consagra o IMP-R05 em vez de o apanhar; não há caso em que um valor com mais casas do que a moeda seja recusado ou assinalado.
- **Zero:** nenhum teste para `-0,00`/`0,00` na coluna única; `readAmount` devolve `-0.00` como valor válido (`csv-parser.ts:429-433`). Não verifiquei se a confirmação recusa zero.
- **Datas:** ano de dois dígitos só com 26 e 95; o pivô 69/70 (`csv-parser.ts:331`) não é testado. O sufixo de hora com fuso (`2026-10-01T23:30:00-03:00`) não é testado.
- **OFX (`ofx-reader.spec.ts`, `statement-rows.spec.ts`):** fixtures só ASCII e de um único extrato; sem entidades (`&amp;`), sem acentos em 1252, sem dois `STMTRS`/`CURDEF`, sem `CCSTMTRS`, sem FITID repetido. Confirma IMP-T02 e IMP-R10.
- **Regra de duplicados (`duplicate-rule.spec.ts`):** «never exceeds the number of lines» (linhas 37-41) afirma só uma das três linhas; não há caso de valores com escala textual diferente (`'-2.50'` contra `'-2.5'`; hoje funciona porque `ruleContent` usa `Decimal.toString()` dos dois lados, `import-reading.ts:29`, mas nada o fixa); nem linha com data nula (devolve `accepted: true`).
- **Confirmação em segundo plano (`imports-confirm-background.spec.ts`):** `confirm` é sempre mock; nenhum teste cobre reinício a meio seguido de novo arranque, nem duas instâncias. A recuperação (linhas 101-108) só afirma a forma do `updateMany`.
- **Pagamento de cartão (`import-card-payments.spec.ts`):** só as recusas antes da transação; o caminho que move dinheiro (`import-card-payments.ts:103-185`) não tem teste unitário. A asserção sobre `cardPaymentsFrom` (linhas 124-127) omite a janela de datas e o `NOT: holdsLineOf`.
- **Storage:** `orphan-collector.spec.ts` usa sempre blobs antigos, logo a passagem do relógio e da graça ao seletor não é verificada; `orphan-collection-scheduler.spec.ts` não testa a corrida que falha; a fronteira `>= graceMs` não é testada.

### IMP-T14 — Fixtures e asserções frágeis (pormenores)
<!-- lote 12, identificador provisório L12-14 -->
- **Área:** testes. **Severidade:** baixo. **Estado:** confirmado.
- `imports-link.spec.ts:26` usa `status: 'PREVIEW'`, que não existe em `ImportStatus` (`finance.prisma:214-220`); `:11` o `amount` falso tem `equals: () => true`, o que torna vazia qualquer comparação de valores; `:102` `rejects.toThrow()` sem tipo (IMP-T04).
- `brazil-banks.spec.ts:110-117` testa cabeçalhos com U+FFFD, que `createBatch` recusa antes do detetor (`import-reading.ts:84-91`, chamado em `imports.service.ts:179`, antes de `readStatement` na 185). Só a releitura de ficheiros antigos lá chega. O caso alcançável (mojibake «HistÃ³rico», que `norm` + a regex de `brazil-banks.ts:224-229` aceitam) não é testado.
- Testes por tempo de relógio: `csv-parser.spec.ts:328-335` (< 3 s), `statement-reader.spec.ts:210-216` (< 2 s), `brazil-banks.spec.ts:162-169` (< 2 s). Instáveis em CI lento.
- `imports-deduplication-exact.spec.ts:33` comentário «RED: … (already passes)»; `:99-108` «integration level» que chama a regra pura; `:110-111` dois `it.todo` (IMP-T05, FIN-T07).
- `orphan-collector.spec.ts:23` parâmetros `households` e `households_`; `filesystem-storage.spec.ts:59-60` `rejects.toThrow()` sem mensagem.
- `import-reading.ts:71` comentário JSDoc órfão por cima de outro; `:87` o U+FFFD está escrito como carácter literal no código-fonte.

### IMP-T15 — `import-encoding-and-description.itest.ts` não importa código de produção: quatro testes que não conseguem falhar
<!-- lote 13, identificador provisório L13-01 -->
- **Área:** testes. **Severidade:** médio. **Estado:** confirmado.
- **Onde:** `it/import-encoding-and-description.itest.ts:1-49` (ficheiro inteiro).
- **O quê:** o único `import` é `vitest`. Os testes afirmam que um literal contém um carácter que
  está no próprio literal (linhas 13-17), que `Buffer.from(x,'utf8').toString('utf8')` contém `x`
  (21-26) e que `a ?? b` devolve `a` (33-47). O cabeçalho admite-o («This file documents the
  expected behavior... for future CI integration»), mas o ficheiro corre na suite de integração e
  conta como cobertura de IMP-021 e TRC-021.
- **Cenário:** retirar `...(record.parsedDescription ? { description } : {})` de
  `fin/imports/import-card-payments.ts:163` ou a verificação de U+FFFD de
  `fin/imports/import-reading.ts:87-91` não faz falhar nenhum destes quatro testes.
- **Porque importa:** rastreabilidade falsa de dois defeitos do catálogo (Standard §3.1: o teste
  exerce o critério diretamente). A cobertura real está noutros ficheiros
  (`import-original-bytes.itest.ts`, `import-card-description.itest.ts`); a deteção de U+FFFD
  (`IMPORT_ENCODING_CORRUPTED`) não tem teste de integração neste lote.
- **Recomendação:** apagar o ficheiro (com aprovação expressa no PR, Standard §3.1) e acrescentar
  a `import-original-bytes.itest.ts` um caso de `content` com U+FFFD → 400 `IMPORT_ENCODING_CORRUPTED`.

### IMP-T16 — O substituto de `storage` desliga a releitura do original em 15 ficheiros; OFX e PDF nunca são relidos
<!-- lote 13, identificador provisório L13-02 -->
- **Área:** testes / importação. **Severidade:** médio. **Estado:** confirmado.
- **Onde:** substituto «nulo» (`put` não guarda, `get` devolve `Buffer.from('')`, `as never`):
  `it/import-atomic-confirmation.itest.ts:14-20`, `import-background-confirmation:13-19`,
  `import-card-description:7-13`, `import-concurrent-payment:19-25`, `import-declarations:12-18`,
  `import-duplicates:13-19`, `import-household-isolation:14-20`, `import-line-refusal:11-17`,
  `import-locks:15-21`, `import-manual-link:12-18`, `import-outcomes:13-19`, `import-pdf:15-21`,
  `import-quote-compat:15-21`, `import-safety-net:13-19`; `imports-pagination:11-17` (`get` rejeita).
  Produção: `fin/imports/import-preview.ts:418-456` (`rereadErrors`).
- **O quê:** com `get` a devolver bytes vazios, `createHash(...) !== file.sha256` (linha 438) e
  `rereadErrors` devolve sempre o mapa vazio. Os ficheiros desta lista que chamam `getPreview`
  (`import-declarations:363`, `import-duplicates:353`, `import-line-refusal:75`,
  `import-locks:319-320`, `import-safety-net:63`, `imports-pagination:144`) exercitam só o
  *fallback* `storedLineErrors`. A releitura verdadeira corre em três ficheiros
  (`import-preview.itest.ts`, `import-original-bytes.itest.ts:87`, `import-reader.itest.ts:90`),
  **todos CSV**. `import-ofx.itest.ts` tem um `storage` em memória que funciona (15-22) mas nunca
  chama `getPreview`; `import-pdf.itest.ts` usa o substituto nulo e também não relê.
- **Cenário:** IMP-R01 (reler lote OFX/PDF mostra erros falsos). Seguindo o código:
  `createBatch` guarda os bytes OFX originais e `columnMapping = CONVERTED_MAPPING`
  (`imports.service.ts:177, 255, 281-285`); `rereadErrors` passa o texto OFX bruto a
  `readStatement` com esse mapeamento (`import-preview.ts:447-451`) e devolve erros por
  `lineNumber` de um ficheiro que não é CSV. Nenhum teste do lote o vê.
- **Recomendação:** um `memoryStorage()` em `it/helpers.ts` que implemente `StoragePort` por
  inteiro (sem `as never`) e substitua as 20 cópias; em `import-ofx.itest.ts` e
  `import-pdf.itest.ts`, afirmar `errorsOf(getPreview) === errorsOf(createBatch)` como em
  `import-preview.itest.ts:70-75`. Esse teste deve falhar hoje (reproduz IMP-R01).

### IMP-T17 — `import-pdf.itest.ts`: duas recusas afirmadas sem olhar para a recusa; o PDF nunca chega ao livro
<!-- lote 13, identificador provisório L13-03 -->
- **Área:** testes. **Severidade:** médio. **Estado:** confirmado.
- **Onde:** `it/import-pdf.itest.ts:92-96` e `98-109`; `76-83`.
- **O quê:** os testes «PDF sem camada de texto» e «extensão .pdf que não é PDF» fazem
  `await refusalOf(upload(...))` e deitam fora o texto. `refusalOf` (`it/refusal-text.ts:10-17`)
  aceita qualquer exceção, HTTP ou não. A asserção seguinte (`importBatch.count === 0`) é
  verdadeira para qualquer falha, porque o lote é a última coisa a ser criada.
- **Cenário:** `await import('unpdf')` passa a falhar (dependência removida, erro de ESM) ou
  `extractText` rebenta com `TypeError`: o serviço responde 500 e os dois testes continuam verdes.
  O mesmo se `checkStatementFile` deixar de recusar `falso.pdf` e a recusa vier, mais tarde, de
  `IMPORT_NO_DATA_ROWS`.
- **Também:** nenhum teste confirma uma linha vinda de PDF (o teste 1 fica pela pré-visualização),
  nem recarrega o mesmo PDF para ver o veredicto `EXACT` (num PDF não há identificador: só a regra
  de conteúdo), nem relê o lote (IMP-T16).
- **Recomendação:** `rejects.toMatchObject({ status: 400 })` mais o `messageCode`
  (`IMPORT_PDF_NO_TEXT` ou `IMPORT_PDF_UNREADABLE`; `IMPORT_FORMAT_MISMATCH`); um caso
  carregar → confirmar → recarregar → `EXACT` → confirmar → `imported: 0`.

### IMP-T18 — `import-ofx.itest.ts`: «não as confirma duas vezes» nunca confirma a segunda vez
<!-- lote 13, identificador provisório L13-04 -->
- **Área:** testes. **Severidade:** baixo. **Estado:** confirmado.
- **Onde:** `it/import-ofx.itest.ts:147-161`; fixture `36-77`.
- **O quê:** o teste carrega de novo o extrato e afirma `verdict !== 'NEW'` para as duas linhas.
  Não chama `confirm` no segundo lote nem conta movimentos; `not.toBe('NEW')` aceita `PROBABLE`,
  que não impede a confirmação sem declaração do mesmo modo que `EXACT`.
- **Cenário:** uma regressão que faça a linha com FITID conhecido sair `PROBABLE` (sinal fraco)
  em vez de `EXACT` passa; a confirmação pediria `notRecordedMovement` em vez de descartar.
- **Em falta no ficheiro:** OFX sem `CURDEF` (`IMPORT_STATEMENT_CURRENCY_MISSING`), OFX 2.x (XML),
  OFX enviado em `contentBase64` com `windows-1252` (o cabeçalho da fixture declara `CHARSET:1252`
  mas é enviado como texto), confirmação da linha com data impossível (`IMPORT_LINE_UNREAD`),
  fixture com dois `STMTRS` (IMP-T02).
- **Recomendação:** `toBe('EXACT')` com `duplicateReason.code === 'IMPORT_REASON_IDENTIFIER_IMPORTED'`,
  confirmar o segundo lote e afirmar a soma da conta inalterada (o oráculo `netOf` já existe).

### IMP-T19 — Corridas com uma só ronda, recusas sem tipo e um resultado ignorado
<!-- lote 13, identificador provisório L13-06 -->
- **Área:** testes. **Severidade:** médio-baixo. **Estado:** confirmado.
- **Onde e o quê:**
  - `it/import-background-confirmation.itest.ts:88-98`: uma ronda; `refused.length <= 1` aceita
    zero recusas e qualquer motivo de rejeição (um 500 conta como «conflito»).
  - `it/import-integrity.itest.ts:42-58`: uma ronda (a mesma corrida tem 5 rondas em
    `import-outcomes.itest.ts:147-160`).
  - `it/import-duplicates.itest.ts:199-208`: uma ronda (8 em `import-locks.itest.ts:108-122`).
  - `it/import-locks.itest.ts:252-264`: `Promise.allSettled` de três chamadas, mas só se
    desestruturam duas (`[imported, manualRefund]`). O `benefits.topUp` concorrente pode rejeitar
    com 500 ou *deadlock* que o teste «finishes without deadlock» não repara. Também não se olha
    para `imported.value` (nenhuma asserção sobre a linha `TOP_UP`).
  - `it/import-background-confirmation.itest.ts:103-104` e `it/import-line-refusal.itest.ts:117`:
    `rejects.toThrow()` sem tipo (IMP-T04) em testes de isolamento: um `TypeError` passa.
  - `it/import-locks.itest.ts:136`: `moved === 1 + result.imported` é coerência entre a resposta e
    o livro, não um oráculo; o caso «a importação entrou primeiro e o pagamento manual também»
    (dois débitos de 100 para um pagamento real) passa por desenho, como o comentário diz.
- **Porque importa:** Standard §3.3: várias rondas, número de rondas e frequência registados,
  «passou uma vez não é prova».
- **Recomendação:** rondas (≥ 5) nas três corridas de uma ronda ou apagar as duplicadas (IMP-T22);
  afirmar o terceiro resultado no teste do benefício; trocar `toThrow()` por
  `toMatchObject({ status: 404 })`.

### IMP-T20 — Testes de isolamento que não conseguem falhar pela razão que anunciam; lacunas por identificador
<!-- lote 13, identificador provisório L13-07 -->
- **Área:** testes. **Severidade:** médio-baixo. **Estado:** confirmado (leitura de `import-linking.ts`).
- **Onde:** `it/import-household-isolation.itest.ts:125-139`; `it/import-manual-link.itest.ts:148-162`.
- **O quê:** em `import-household-isolation`, o movimento manual do `world()` é de 5 EUR
  (linhas 48-55) e a linha do extrato é de −7,00 (59). `linkRecord` filtra por
  `amount: record.parsedAmount` e por `accountId` do lote (`fin/imports/import-linking.ts:48-59`):
  a ligação seria recusada **dentro do mesmo household**. Retirar `householdId` da consulta não
  faz falhar o teste. Em `import-manual-link` os valores coincidem, mas o filtro por `accountId`
  (conta do lote do estranho) continua a recusar sozinho. Os dois testes só afirmam
  `errors.length`/`recordId`, não o código. Provam o resultado (nada foi escrito), não o controlo.
- **Lacunas por identificador de `confirm`** (o código de produção filtra todos; segui cada um):
  - `recordId` de **outro lote** (do mesmo household ou de outro): só há o caso de UUID
    inexistente (`it/import-outcomes.itest.ts:65`). Produção: `findFirst({ id, batchId })`
    (`imports.service.ts:570-572`).
  - `categoryId`: coberto e específico (`import-household-isolation:94-107`).
  - `paymentFromAccountId`, `statementId`, `reversalOfTransactionId`: sem caso neste lote; há
    casos fora dele (`it/card-statements.itest.ts:638-640`, `it/benefit-family.itest.ts:190-204`),
    que vi por `grep` e não li por inteiro.
  - HTTP (`it/http/imports-problems-http.itest.ts:157-163`): só `preview` e `confirm` com
    `selections: []`. Faltam `GET /:id/confirmation`, `POST /imports` com conta alheia, `GET /imports`.
  - Deduplicação: não há negativo «a mesma linha importada no household A não é `EXACT` no B»
    (produção filtra por `batch: { householdId, accountId }`, `import-ledger-guards.ts:141-145`;
    `import-safety-net.itest.ts:67-76` cobre só «outra conta do mesmo household»).
- **Recomendação:** no caso da ligação, afirmar `reason.code === 'IMPORT_LINK_UNLINKABLE'` e
  acrescentar o controlo positivo no mesmo teste (a mesma ligação dentro do household resulta);
  um caso `recordId` de outro lote → `IMPORT_LINE_NOT_FOUND` e a linha alheia fica `isImported: false`.

### IMP-T21 — Limites e ramos críticos sem nenhum teste
<!-- lote 13, identificador provisório L13-08 -->
- **Área:** testes. **Severidade:** médio. **Estado:** confirmado por `grep` em `test/` e `src/**/*.spec.ts`
  (códigos e textos do catálogo); não li os ficheiros fora do lote por inteiro.
- **Sem teste:**
  - `IMPORT_FILE_TOO_MANY_ROWS` (5000) e `IMPORT_FILE_TOO_MANY_LINES` (20 000):
    `imports.service.ts:181-183, 200-202`. Nenhum teste carrega 5001 linhas nem as 5000 (IMP-T06,
    IMP-R03: 5000 inserções sequenciais numa transação com o tempo limite por omissão).
  - `IMPORT_WARNING_PREVIOUS_LOAD` (`imports.service.ts:238-246, 337`): o aviso «este ficheiro já
    foi carregado nesta conta», a única deduplicação por ficheiro, não é afirmado em parte nenhuma;
    nem que o mesmo ficheiro noutra conta ou noutro household não avisa.
  - `IMPORT_CREDIT_KIND_REQUIRED` e `IMPORT_REFUND_PURCHASE_REQUIRED` (cartão de benefício sem
    escolha): `imports.service.ts:641-646`.
  - Contadores do lote: `duplicateRecords` (linha 328) nunca é lido por um teste; `summary` só em
    `import-safety-net.itest.ts:61`.
  - Número de `selections` sem limite (IMP-R14) e resposta 202 por HTTP (só em spec com *mocks*).
  - Blob com soma diferente da guardada (`import-preview.ts:438`) e falha da escrita na base
    depois do `put` com PostgreSQL real (só há o spec com *mocks* `imports-orphan-blob.spec.ts`).
- **Recomendação:** três testes baratos: 5000 linhas passam e 5001 dão 400 sem lote nem blob;
  segundo carregamento do mesmo ficheiro traz `IMPORT_WARNING_PREVIOUS_LOAD` e noutra conta não;
  crédito de benefício sem `benefitKind` é recusado com o código.

### IMP-T22 — Os mesmos cenários repetidos em vários ficheiros; cada um com a sua cópia do `world()` e do `storage`
<!-- lote 13, identificador provisório L13-12 -->
- **Área:** testes. **Severidade:** baixo. **Estado:** confirmado.
- **Onde:** IMP-009 em `import-concurrent-payment.itest.ts:96-124` e `import-locks.itest.ts:88-105`
  (o segundo é melhor: alterna a ordem); IMP-008 em `import-duplicates:199-208` e
  `import-locks:108-122`; IMP-014 em `import-atomic-confirmation:185-290` e
  `import-outcomes:120-145`; TRC-020 em `import-integrity:42-58` e `import-outcomes:147-160`;
  D9 em `import-duplicates:257-279` e `import-declarations:202-217`; ligação entre households em
  `import-household-isolation:125-139` e `import-manual-link:148-162`; reinício interrompido em
  `import-background-confirmation:59-86` e nos dois de IMP-014. Dentro de
  `import-atomic-confirmation`, os testes das linhas 64-95 e 97-131 são o mesmo caminho feliz.
- **Porque importa:** um só mantenedor; cada `world()` cria household, conta, cartão e compra, e a
  base partilhada nunca é limpa (o coletor de órfãos e `onModuleInit` percorrem tudo o que lá ficou).
- **Recomendação:** ficar com a versão mais forte de cada par e apagar `import-concurrent-payment`,
  `import-integrity` e os dois primeiros testes de `import-atomic-confirmation`.

### IMP-T23 — `imports-problems-http.itest.ts` escreve blobs no armazenamento por omissão e tem asserções vazias
<!-- lote 13, identificador provisório L13-13 -->
- **Área:** testes. **Severidade:** baixo. **Estado:** confirmado.
- **Onde:** `it/http/imports-problems-http.itest.ts:23-28, 180, 183-186, 4-9, 75-88, 102-131`;
  `it/http/app.ts:36-45`; `src/platform/storage/storage.module.ts:10`.
- **O quê:**
  - `startApp()` não define `STORAGE_DIR`; `StorageModule` cai em `resolve('data/files')`. Cada
    `POST /imports` deste ficheiro grava o CSV em `apps/api/data/files/<household>/<uuid>`, a pasta
    do ambiente de desenvolvimento, e nada o remove (`attachments-http.itest.ts:29` e
    `orphan-collector-audit.itest.ts:23` definem uma pasta temporária). Como esses households não
    existem na base de desenvolvimento, o coletor nunca os varre (IMP-T24).
  - Linha 180: `expect(res.body.status ?? 413).toBe(413)` é verdadeiro sem corpo; o «documento de
    problema» do título não é verificado.
  - Linhas 183-186: «nenhum erro contém pilha» testa um 400 de validação de outra rota
    (`transactions/expense`), que nunca teria pilha. Não prova I7 para um erro inesperado.
  - Cabeçalho (4-9) promete «conflito de unicidade (409 ou 400)»: não existe.
  - Linhas 75-88: a despesa é escolhida por `orderBy: { id: 'asc' }` e `records[0]`; depende de o
    UUIDv7 ser monótono dentro do mesmo milissegundo. Ordenar por `lineNumber`.
  - Linhas 102-131: «atomicidade e idempotência» é só a recusa `IMPORT_ALREADY_CONFIRMED` (400).
    O comentário da linha 104 fala em «deduplicação do household»; a regra é por conta.
  - A resposta de `confirm` nunca é lida (`imported`, `errors`).
- **Recomendação:** `STORAGE_DIR` temporário em `startApp()` por omissão; afirmar `content-type`
  `application/problem+json` e a forma do corpo; provocar um 500 real para o teste da pilha.

### IMP-T24 — Coletor de órfãos: asserção dependente da ordem, casos em falta e pastas de households ausentes da base
<!-- lote 13, identificador provisório L13-14 -->
- **Área:** testes / plataforma. **Severidade:** baixo. **Estado:** testes confirmado; o ponto de
  produção é plausível.
- **Onde:** `it/orphan-collection.itest.ts:76-83, 86-96`; `it/orphan-collector-audit.itest.ts:43-52`;
  `src/platform/storage/orphan-collector.ts:69-83`.
- **O quê:**
  - `expect(report.deleted).toBe(1)` (linha 82) vale porque este teste corre primeiro: o teste da
    manutenção (86-96) deixa um órfão antigo na mesma raiz temporária; qualquer teste acrescentado
    depois dele com `run()` passa a apagar dois. `run()` percorre todos os households da base
    partilhada, que nunca é limpa.
  - Sem teste com sistema de ficheiros real: `delete` a falhar (`failed += 1` e a linha de auditoria
    que fica); a ordem auditoria-antes-de-apagar; um blob na pasta do household A cuja chave é
    referida por um `FileObject` do household B (tem de ser apagado: referências são por household);
    `beginWork`/`done` em torno de cada household (o substituto da linha 91 devolve `() => {}`).
  - `orphan-collector-audit:52`: `reason` é uma constante; `not.toContain('ficticio')` não pode falhar.
  - Produção (plausível): `run()` itera `household.findMany`. Uma pasta de um household que já não
    existe na base (o schema tem `onDelete: Cascade` a partir de `Household`; não encontrei
    `household.delete` em `src/`) nunca é varrida e os extratos ficam em disco para sempre. Falta
    verificar se existe algum caminho de eliminação de household (CLI, restauro).
- **Recomendação:** raiz temporária por teste; os três casos em falta; decidir o que acontece às
  pastas sem household.

### IMP-T25 — Títulos, comentários e asserções que não correspondem ao que o teste faz
<!-- lote 13, identificador provisório L13-15 -->
- **Área:** testes. **Severidade:** baixo. **Estado:** confirmado.
- `it/import-atomic-confirmation.itest.ts:64, 97, 185`: títulos «REDtest»/«RED test» em testes que
  passam (FIN-T07); o título da linha 64, «confirms all lines or none», descreve o contrário do
  que o serviço faz (cada linha é atómica por si). Linhas 168 e 233: `expect(error).toBeDefined()`
  sobre uma variável iniciada a `null` (IMP-T04; salvam-se pelas asserções seguintes). `vi`
  importado e não usado (linha 7), `result1` não usado (227), `any` (160, 213, 226).
- `it/import-concurrent-payment.itest.ts:8-11`: o cabeçalho descreve o defeito como atual («confirm
  (expense) locks only accountId... they can proceed in parallel»). `PreviewRecord` é usado; em
  `import-card-description.itest.ts:3` não é.
- `it/import-declarations.itest.ts:219-235`: a coluna `before` da tabela é sempre `null`; o ramo
  `if (before)` é código morto.
- `it/import-duplicates.itest.ts:315`: «imports selected lines even when batch is closed after
  preview»: nada fecha o lote. Linha 297: `errors toHaveLength(0) // No error, but detected` não
  afirma a deteção (`verdict === 'PROBABLE'`, `linkCandidate`). Linhas 151 e 219:
  `not.toBe('EXACT')` aceita qualquer outro veredicto; na 151 o esperado é `PROBABLE` com
  `IMPORT_REASON_IDENTIFIER_IMPORTED_OTHER_VALUE`, que nenhum teste de integração afirma.
- `it/import-manual-link.itest.ts:75`: «and suggests no link without a match» sem caso negativo;
  linha 119: `errors.length + skippedLines.length > 0`; linha 181: «links nothing without a choice»
  confirma com `[]`, o que é trivial.
- `it/import-reader.itest.ts:173`: comentário «FIX: This should throw» num teste que já passa.
  Linha 94: a releitura afirma `date === null || amount === null`, não `errors.length > 0`.
- `it/import-pairing-limit.itest.ts`: não é um teste de importação (exercita
  `TransferPairingService`); o nome engana quem procura por módulo. Linha 235: «RED before the fix».
- `it/orphan-scheduler.itest.ts`: teste unitário com substitutos e relógio falso, sem base de
  dados, na suite de integração; repete `src/platform/storage/orphan-collection-scheduler.spec.ts`
  (sobreposição, reinício, paragem do temporizador).
- `it/import-quote-compat.itest.ts:110-115`: reescreve `fingerprint`, coluna que a regra de
  duplicados não lê (IMP-R13); a linha não contribui para o resultado.

### IMP-T26 — Dois testes fixam como esperado o comportamento de IMP-R07
<!-- lote 13, identificador provisório L13-16 -->
- **Área:** testes / importação. **Severidade:** baixo. **Estado:** confirmado.
- **Onde:** `it/import-duplicates.itest.ts:333-359`; `it/import-declarations.itest.ts:99-105`.
- **O quê:** a linha descartada como cópia de **outro** lote é esperada em `skippedLines` com
  `IMPORT_REASON_ALREADY_IMPORTED`, com `isImported: false` na base e
  `refusal: { kind: 'SKIPPED', reason: ALREADY_IMPORTED }` na releitura: a mensagem «já importada»
  para uma linha que este lote não importou. Nenhum dos dois lê o `status` do lote depois (por
  `imports.service.ts:841-848` fica `CONFIRMED` com `importedRecords = 0`).
- **Porque importa:** corrigir IMP-R07 obriga a alterar estas asserções; convém que o PR o diga
  (Standard §3.1, enfraquecer asserções). Acrescentar já `expect(status)` torna o defeito visível.


---

## 5. O que está bem

Notas de cada lote, tal como os subagentes as escreveram.

#### Lote 01

- Isolamento: todas as consultas do lote filtram por `householdId`; as escritas usam `updateMany` com `householdId` (e estado) no `WHERE`; cursores alheios devolvem página vazia sem ler. Investimentos, fornecedores e caixa de documentos têm testes negativos em PostgreSQL real.
- Investimentos: transições de estado condicionais (`status: from` no `WHERE`) com teste de corrida que conta os eventos de auditoria; P2002 traduzido em 409; CHECKs na base (BRL, ticker obrigatório) com teste que contorna a aplicação; regras por classe puras e testadas; teste que prova que o cadastro não toca no livro; data civil validada antes do `new Date`.
- Fornecedores: unicidade sem distinção de maiúsculas sob bloqueio consultivo, com três pares de corrida em 10 rondas; histórico paginado por cursor que só devolve nomes de campos (I6), com teste que procura os valores na resposta.
- Caixa de documentos: o texto bruto do QR nunca é guardado nem auditado (testado); montantes em `Decimal(20,6)` como texto de ponta a ponta; credencial de IA limitada a uma rota pelo guard, fail-closed; ator `AI`/`HUMAN` gravado; chave de idempotência na aprovação.
- Categorização: motor puro, sem regex do utilizador (sem ReDoS), com `default → false` para tipos desconhecidos; categoria verificada no household; regras filtradas pelo tipo da categoria na importação.
- `shared/like.ts`, `hash.ts`, `id.ts#newId`, `cursor-page.ts`: pequenos, com contrato escrito no comentário. O filtro de erros não envia stack traces e retira a query string do log.
- Nenhum `number`/`float` em cálculo monetário no lote; nenhum dado pessoal real nos testes (NIF e QR do exemplo da especificação).

#### Lote 02

- Eventos derivados calculados em cada leitura, sem escrita: os testes confirmam com `snapshot` antes e depois (`calendar.itest.ts:128-138,683-691`).
- Todas as consultas do calendário filtram por `householdId` (diretamente ou por `card`/`plan`/`rule`/`transaction`); as escritas bloqueiam a linha com `FOR UPDATE` já filtrado por agregado e validam e escrevem na mesma transação.
- Dinheiro sempre em `Decimal`/string; moedas nunca somadas (`totalsByCurrency`, `projectionRows`, `byCurrency`).
- Datas civis validadas por `IsCivilDate` e convertidas por `parseIso`; «hoje» no fuso do agregado; janela limitada a 400 dias; `days` dos alertas limitado a 60.
- `occurrences` trata fim de mês, ano bissexto e salto direto para a janela, com testes de fronteira bons.
- `paymentStatus`: só a evidência paga; a data só torna vencido. Testado nos limites (vence hoje não é vencido).
- CSV: neutralização de fórmulas e escape de `;`, aspas e quebras de linha; transferências identificadas por id de conta (FIN-003) com teste em qualquer ordem de linhas.
- Testes negativos de isolamento reais para leitura, escrita, remoção, fim de série, alertas e projeção do calendário.
- Restrições `CHECK` na base para montante com moeda, montante positivo e período ordenado.
- O catálogo fiscal é só estrutura, sem regra de cálculo nem texto, conforme o ADR-0036.

#### Lote 03

- `three-level-audit.ts` é puro, determinístico e sem `number` em dinheiro; cada achado leva os valores comparados.
- Versões de preço: bloqueio da linha do contrato antes de ler e escrever, índice único parcial por data, correção que marca `supersededAt` em vez de apagar, confirmação para datas passadas (ADR-0023 cumprido).
- Isolamento: todas as consultas do lote filtram por `householdId`, incluindo os `SELECT … FOR UPDATE` em SQL e os cursores (`billsOfContract`, `history`, `historyPage` verificam que o cursor pertence ao agregado e ao pai).
- Concorrência: ordem «movimentos, depois faturas» respeitada em `linkPayment`/`unlinkPayment`; fecho automático de alertas com `updateMany` condicional, que não pisa a decisão de uma pessoa.
- `sweep` em lotes por keyset com desempate por `id`, e recusa de `batchSize` inválido.
- Logs de falha só com ids, classe e código (`logReauditFailure`, `BillsController.reaudit`); `customerRef` mascarado e fora do rasto de auditoria.
- `documentUrl` limitado a http/https, sem credenciais, e nunca descarregado pelo servidor.
- Datas civis validadas por `IsCivilDate` estrito; «hoje» no fuso do agregado; aritmética de meses sem fusos.
- `AUTO_RESOLUTION` como código estável, com a frase histórica preservada e explicada.
- Specs de regras puras com oráculos escritos à mão (`three-level-audit`, `lock-in`, `allocations`, `contract-terms`) e textos fixados contra o catálogo.

#### Lote 04

- `refunds-contracts.itest.ts` e `settlement-races.itest.ts` (CON-001): valores esperados escritos à mão, invariante lido por SQL independente (`settlement-races.itest.ts:90-101`), três formas de retirar o dinheiro, e a corrida C7 exige exatamente um vencedor.
- `charge-settlement.itest.ts:70-83`: oráculo de liquidação lido das tabelas depois de cada ronda; `:93-108` conta vencedores e compara o livro antes e depois; M43 testa a fronteira exata da tolerância.
- `charge-lifecycle.itest.ts`: «hoje» fixo em todos os cenários, oráculo `expectOnePerMonth`, e o teste `:376-404` segura uma transação aberta para provar que a geração espera pela edição.
- `commitment-coherence.itest.ts`: calendário, orçamento e alertas comparados no mesmo cenário, com valores exatos e janelas diferentes.
- Paginação por cursor (`contracts-invites-paging`, `bills-list-pagination`): oráculo ordenado no teste, empates no critério de ordenação, cursor desconhecido, de outro contrato/fornecedor e de outra casa.
- `contracts-sweep-batches.itest.ts`: empates a atravessar lotes, idempotência, e alerta fechado pelo utilizador que não reabre.
- `fee-by-person.itest.ts`: verifica cada parcela por titular, não só o total.
- Produção: validar e escrever na mesma transação com bloqueio em `linkPayment`, `matchCharge`, `BillAdjustmentsService`, `contracts.update` (`FOR UPDATE`) contra `bills.create`/`recurring.create` (`FOR SHARE`); cursores validados contra o agregado antes de usar; `customerRef` mascarado e fora do histórico; dinheiro sempre em `Decimal`/texto.

#### Lote 05

- `answer` (`inbox.controller.ts:212-274`): validação e escrita na mesma transação, atualização condicional ao estado, 409 quando o alvo mudou, um evento de auditoria por alerta, e testes que provam que nenhum valor contabilizado muda.
- `subject-scope.ts`: referência polimórfica verificada por household, com falha fechada para tipos desconhecidos e teste contra PostgreSQL com duas casas.
- `divergence-context.ts`: número fixo de consultas, todas com `householdId` exceto a dos anexos; chave de grupo calculada no servidor.
- Paginação por cursor com ordem total e cursor validado contra o household, com teste da linha do cursor que sai do filtro.
- `benefit-expiry.ts` e `benefit-top-up-matching.ts`: funções puras, decimais exatos, datas civis sem fuso, datas inexistentes rejeitadas; valores esperados escritos à mão nos specs.
- `decideTopUpLink`: bloqueio das duas transações por ordem de `id` antes de validar, validação contra o estado bloqueado.
- `writeOnce`: repetição com a mesma chave e conteúdo diferente dá conflito, incluindo a validade.
- Dinheiro sempre como texto ou `Decimal`; não encontrei `number` em cálculo monetário no lote.
- Testes HTTP reais para `answer` com recusa entre casas; dados de teste sintéticos.

#### Lote 06

- Isolamento entre agregados testado em quase todos os ficheiros, com escrita e leitura, e com verificação de que
  o estado do agregado A não mudou (`benefit-cards.itest.ts:197-224`, `card-statements.itest.ts:195-210`,
  `cards-unassigned-pagination.itest.ts:130-161`, incluindo cursor de outro agregado e de outro cartão).
- `card-statements.itest.ts:256-320`: todas as permutações da ordem de registo com valores esperados escritos à
  mão; é um oráculo independente a sério para a regra C2-A.
- Idempotência com a mesma chave em paralelo, com outro conteúdo e noutro agregado
  (`benefit-cards.itest.ts:180-195`, `card-foreign-purchase.itest.ts:137-175`, `card-statements.itest.ts:435-446`).
- `benefit-cards.itest.ts:651-682`: a reverificação sob bloqueio é sincronizada por promessas e falha de facto se
  o `FOR UPDATE` for retirado.
- Testes de «nada foi escrito» depois de uma recusa (contagens antes e depois) e de atomicidade com falha forçada
  na base.
- `card-statement-status.itest.ts`: fronteiras do dia de fecho e de vencimento e prova de que a leitura não
  reescreve o que está guardado.
- Produção: `carryCredit` é uma função pura e curta; o bloqueio consultivo por cartão está documentado; os saldos
  são sempre derivados; `Decimal` em todo o cálculo de produção lido.

#### Lote 07

- **Dinheiro:** todas as colunas monetárias são `DECIMAL(20,6)` e as taxas e preços unitários `DECIMAL(24,12)`, no schema e no SQL, sem exceção (verifiquei as 43 colunas `Decimal` de `finance.prisma` contra as migrations). `variancePercent DECIMAL(6,2)` e `deltaPercent DECIMAL(10,4)` são percentagens. Nenhum `float`, `double` ou `real`. As validações de entrada (`^\d{1,14}(\.\d{1,6})?$`, taxa `^\d{1,12}(\.\d{1,12})?$`) cabem na precisão das colunas.
- **Schema ↔ migrations:** não encontrei nenhuma coluna, tipo, nulidade, default, índice, único ou regra `ON DELETE` declarado no Prisma que falte nas migrations, nem o inverso, para os modelos de `finance.prisma` e para os modelos de `core.prisma` criados neste lote. A única classe de divergência é a do FIN-120. O CI verifica isto em cada PR com `migrate diff --exit-code` sobre uma base criada por `migrate deploy`.
- **`multi_schema_split`:** move exatamente as 18 tabelas de `core`, as 39 de `finance` e os 30 enums que o schema declara (contei os três conjuntos, um a um). `ALTER … SET SCHEMA` leva consigo índices, CHECKs, FKs e defaults; não copia dados; não há triggers nem funções para perder. O SQL em bruto do código de finanças está qualificado com `finance.` (37 ocorrências verificadas por grep), e os scripts de backup e restauro já consultam `('core','finance')`. As migrations seguintes qualificam os esquemas.
- Migrations aditivas, comentadas com o porquê, com backfills determinísticos onde possível (pessoa com o id da pertença; `ownerMembershipId` preservado para verificação).
- `RESTRICT` onde importa mais: `postings.accountId`, `postings.categoryId`, `budget_lines.categoryId`, `categories.parentId`, `contracts.providerId`, `bills.providerId`.
- Anulação com data, autor e motivo em `RefundLink`, `BillAdjustment`, `TransferPair`, `ExpectedCharge`, `ContractPriceVersion` (`supersededAt`).
- Únicos de concorrência bem escolhidos: `(cardId, closingDate)`, `(ruleId, dueDate)`, `(planId, sequence)`, `(transactionId, revision)`, `(householdId, contentHash)`, `imported_record_links.importedRecordId`, `transactions.importedRecordId`.
- A validação de entrada chega antes dos CHECK nos casos que segui (desconto de contrato: `contracts.service.ts:80-88`), pelo que os CHECK funcionam como rede e não como caminho de erro 500.

#### Lote 08

- `shared/money.ts`: `Decimal` em todo o cálculo, arredondamento half-even explícito, tabela ISO 4217 de casas completa (0, 3 e 4 casas), `splitIntoInstallments` em unidades mínimas. `money.spec.ts` testa o meio exato e JPY/KWD/TND/BHD com valores escritos à mão.
- `statement-math.ts` é puro e pequeno; `statement-math.spec.ts` e `statement-status.spec.ts` usam oráculos calculados à mão e cobrem crédito transportado, sobrepagamento, dia de vencimento e estorno superior ao ciclo.
- `dates.ts` trata datas civis em UTC, sem depender do relógio; `dates.spec.ts` cobre 31 em fevereiro, bissextos, mudança de ano e o dia de fecho inclusive. `today.spec.ts` cobre a meia-noite em três fusos e a hora de verão.
- `cursor-page.spec.ts` percorre todas as páginas nos limites (35/36/37, 49/50/51, 200/201).
- `idempotent-write.spec.ts` cobre repetição, corrida ganha por outro, erro real e `isRace`.
- `budgets.levels.spec.ts` fixa os limiares 80 %/100 % sem divisões.
- `accounts.service.ts`: saldo sempre derivado, `updateMany` condicional no arquivo, bloqueio `FOR NO KEY UPDATE` antes de contar movimentos para o saldo inicial.
- DTO: montantes sempre `string` com regex que cabe em `Decimal(20,6)` (14+6) e taxa em `Decimal(24,12)` (12+12); datas com `IsCivilDate`; `ParseUUIDPipe` em todos os parâmetros; `forbidNonWhitelisted` global (`main.ts:55-62`).
- `seed-demo.itest.ts` corre o processo real do seed contra uma base guardada por `assertDisposableDatabaseUrl` (loopback e sufixo `_it`) e testa a recusa em produção e os quatro casos do administrador.

#### Lote 09

- `refund-amounts.spec.ts`, `refund-effects.spec.ts`, `end-plan.spec.ts`/`cancel-timing.spec.ts` e `due-dates.spec.ts` testam funções puras de produção com valores calculados à mão nos comentários (oráculo independente, Standard §3.2), incluindo arredondamento meio para cima e o resto no último pagador.
- `installment-purchase.spec.ts` usa as funções reais de ciclos e de divisão, afirma os `messageCode` das recusas, a soma exata ao cêntimo e que nada é gravado nas recusas; a base falsa do cartão respeita o `householdId`, por isso os dois testes de isolamento falham se o filtro sair.
- `commitments.spec.ts` cobre as duas fronteiras do período, regra pausada (D10), fatura de outra casa, de outro contrato, fora da janela e de crédito.
- `refunds.service.ts`: bloqueio das linhas por ordem de id antes de ler limites, escrita condicional no `unlink`, auditoria na mesma transação; `refund-guards.ts` e `charge-alerts.ts` leem sob o bloqueio do chamador e filtram sempre por casa.
- `refunds.controller.ts`: DTO com `ArrayMaxSize`, `IsObject({ each: true })` e `ValidateNested`; a falha da reauditoria é registada e não desfaz a ligação.
- `refund-reads.ts`: todas as leituras filtram `householdId` na ligação e nos dois lados; somas com decimal.
- `write-isolation-http.itest.ts` e `attachments-http.itest.ts` passam por HTTP real com duas casas; o de anexos verifica hash, tipo detetado, chave física, auditoria sem nome nem conteúdo, `nosniff` e `attachment`.
- `recurring.controller.spec.ts` cobre cursor e `limit` inválidos sem base de dados.

#### Lote 10

- `refunds.itest.ts` é o melhor ficheiro do lote: pares «operação contra o que a invalida»
  (ligar×cancelar despesa, ligar×cancelar crédito, ligar×emparelhar, ligar×estorno de benefício),
  6 rondas, `expectCleanRefusals` a exigir recusas de negócio, invariantes lidos por consulta
  independente, falha injetada na segunda escrita de auditoria para provar atomicidade (I2), e um
  negativo de isolamento completo (I1: ligar, desligar, detalhe, candidatos, mistura de ids).
- `opening-balance-merchant.itest.ts` (CON-014) orquestra a corrida de verdade: segura a
  transação do movimento, espera por um bloqueio em `pg_stat_activity` e só então liberta. Segui o
  código (`FOR SHARE` no livro contra `FOR NO KEY UPDATE` na conta): o teste falha se o bloqueio
  for retirado. Os ficheiros correm em série (`fileParallelism: false`), por isso não há ruído.
- `list-cursor.itest.ts`: empates totais de data e de `createdAt`, cursor cancelado ou
  recategorizado entre páginas, cursor de outro household igual a cursor desconhecido, e prova do
  `LIMIT` no SQL enviado.
- `accounts-current-balance.itest.ts` congela o relógio e usa um fuso com a meia-noite UTC já
  passada; os valores esperados são calculados à mão.
- `decisions-c11-d15.itest.ts` compara a mesma tarifa em seis leituras (dashboard, mensal, anual,
  orçamento, por pessoa, CSV), o que protege contra as «três definições de despesa» do FIN-21.
- `ledger-safety-net.itest.ts` testa o desequilíbrio de um cêntimo e da unidade mínima da coluna e
  verifica sempre «não escreveu nada» (transações, postings, auditoria).
- `budgets.itest.ts` e `dashboard-*.itest.ts` têm negativos de isolamento e de mistura de moedas
  com valores exatos em texto.
- `it/helpers.ts`: `connect()` recusa qualquer base que não seja de loopback terminada em `_it`;
  `sumAmounts` existe para oráculos exatos (falta usá-lo em todo o lado, FIN-T66).
- Produção, por leitura: `RefundsService.lock` (ordem por id, leitura depois do bloqueio),
  `replayOnKeyRace`/`idempotentWrite`, `upsertMerchant` com `skipDuplicates`, `lockBudget` com
  `ON CONFLICT`, e o cursor da lista com verificação de posse antes de o usar.

#### Lote 11

- `database-guard.ts`: duas condições obrigatórias, sem exceções, falha fechada; como `postgresql:` não é esquema especial, o anfitrião não é normalizado e variantes (`LOCALHOST`, listas de anfitriões) são recusadas. O spec cobre remoto, rede local, sufixo, query e protocolo.
- `http/app.ts` valida a base antes de tocar em `DATABASE_URL`, usa porta própria em loopback e dados sintéticos; `signUp` passa pela rota real.
- `transfer-unpair.itest.ts`: saldos antes/depois por consulta independente, contagem de revisões e de auditoria, segunda tentativa, corrida de dois `unpair`, negativo de outra casa com estado verificado, devolução das linhas importadas.
- `transfer-rows.itest.ts`: oráculo literal, contas com o mesmo nome para forçar a distinção por id, negativos de isolamento reais em lista e exportação.
- `input-validation.itest.ts`: o auxiliar `refused` exige classe, texto do catálogo e contagens inalteradas; o oráculo das parcelas é em cêntimos inteiros, independente do código.
- `audit-trail.itest.ts` (CON-012): 10 rondas, cadeia lida diretamente das tabelas.
- `financial-http.itest.ts`: negativos I1 de contas e movimentos com ids reais de outra casa e verificação do estado na base.
- `test/cross/input-validation.spec.ts`: tabela de datas inválidas abrangente (30/02, ano não bissexto, offsets, número), com casos válidos de controlo.
- `test/cross/quiescence.spec.ts`: servidor HTTP real e portões determinísticos em vez de mocks.
- Produção: `pair` bloqueia os dois originais por ordem de id e reverifica dentro da transação; `unpair` é atómico, nunca apaga e falha fechado quando não conhece o estado anterior (`TRANSFER_UNPAIR_STATE_UNKNOWN`); todas as consultas de `transfers/` filtram por `householdId`; dinheiro sempre em `Decimal`/texto.

#### Lote 12

- `filesystem-storage.ts`: validação por UUID dos dois segmentos antes de qualquer caminho, `wx` (nunca sobrescreve), limpeza do ficheiro parcial sem esconder o erro original, `list` que ignora nomes estranhos e entradas que desaparecem. O spec usa disco real e simula disco cheio com um gerador assíncrono.
- `orphan-collector.ts`: referências por household, graça, paragem em manutenção sem `await` entre a verificação e `beginWork`, auditoria antes de apagar, falha de auditoria impede o apagar. O spec cobre ordem, falhas parciais e o caso «mesma chave noutro household».
- `statement-reader.spec.ts`: o melhor spec do lote. Passa por `createBatch`, verifica o que é gravado, e `expectClosed` garante que cada linha física é registo ou tem motivo. Tabelas de valores e datas recusados/aceites com oráculo escrito à mão.
- `csv-parser.ts`/`readAmount`: nunca `number`, nada é descartado em silêncio, limites de `Decimal(20,6)`, datas validadas contra o mês real, DMY/MDY declarado e não adivinhado.
- `duplicate-rule.ts` é pura e contada (N linhas iguais permitem N cópias), com testes de identificador repetido e de dúvida.
- `startConfirm` reclama o lote com `updateMany` condicional (uma só corrida) e o teste afirma o `where` da reclamação.
- Fixtures declaradamente sintéticas em todos os specs; não encontrei dados pessoais reais.

#### Lote 13

- `it/import-safety-net.itest.ts:79-132`: a corrida é determinística (segura o *advisory lock* da
  conta até as duas confirmações estarem em fila, medido em `pg_locks`). É o modelo a seguir.
- `it/import-locks.itest.ts`: 8 rondas por corrida, household novo por ronda, ordem alternada, e o
  dinheiro verificado por consulta ao livro com valor calculado à mão (`'-279'`, linha 163).
- `it/refusal-text.ts`: `refusalOf` falha quando a chamada não recusa; a maior parte das recusas é
  afirmada pelo texto do catálogo.
- `it/import-preview.itest.ts`: releitura com armazenamento a sério e os três modos de falha
  (igual, ficheiro ausente, ficheiro que o leitor atual rejeita).
- `it/import-original-bytes.itest.ts` e `it/import-reader.itest.ts`: bytes e soma do original,
  contagem de todas as linhas físicas, 400 em vez de 500 para NUL e substituto isolado, moedas.
- `it/import-declarations.itest.ts`: fronteiras exatas das janelas (±3 dias, ±5 dias) dos dois lados.
- `it/import-household-isolation.itest.ts:63-64`: guarda contra «não encontrado pela razão errada».
- `it/imports-pagination.itest.ts`: cursores de outro lote e de outro household, empates por `id`.
- `it/orphan-collection.itest.ts`: PostgreSQL e sistema de ficheiros reais, com datas recuadas.
- Produção: a ordem dos bloqueios está escrita (`imports.service.ts:656-658`) e os testes de
  *deadlock* exercitam-na; todos os identificadores recebidos por `confirm` são filtrados por
  household ou por lote.


---

## 6. Relação com os achados do dia 1

### Correções e precisões ao documento do dia 1

O texto do dia 1 não foi alterado. Onde esta execução o corrige ou precisa:

- **FIN-14 (faturas sem validação).** Corrigido em parte: a ordem do período **é** validada
  (`fin/bills/bills.service.ts:201-203`). Continuam em falta a proteção contra duplicados, a soma
  das linhas contra o total e `dueDate` contra `issueDate`.
- **FIN-24 (moeda da conta de pagamento do cartão).** Precisão: o pagamento da fatura **verifica**
  a moeda (`fin/transactions/transactions.service.ts:669`). O que não é verificado é a conta de
  pagamento configurada no cartão, na criação e na edição (`fin/cards/cards.service.ts:171-180, 264-272`).
  A consequência descrita no dia 1 (pagamentos recusados depois) mantém-se.
- **FIN-22 (`Posting.baseAmount`/`baseCurrency` «nunca são escritos»).** Precisão: o livro tem
  código que os grava quando a entrada os traz (`fin/ledger/ledger.service.ts:107-108, 190-191`).
  A sessão principal confirmou por pesquisa que nenhum chamador os passa, pelo que na prática
  continuam sempre nulos.
- **IMP-R13 (`fingerprint` «nunca lido para decidir nada»).** Mantém-se: é lido em
  `fin/imports/import-preview.ts:318` só para ser transportado na resposta. `duplicateOfId`
  aparece como campo calculado da pré-visualização; a coluna não é escrita.
- **IMP-R18 (transferências «sem limite»).** Corrigido em parte: a análise tem limite de 2000
  movimentos por consulta, com `truncated` (confirmado também no `current-state`). O que não tem
  limite é o custo quadrático da comparação dentro desse corte, nem o intervalo `from`/`to`.
- **IMP-T07 (negativos de isolamento em `confirm`).** Corrigido em parte, com reserva:
  `paymentFromAccountId`, `statementId` e `reversalOfTransactionId` de outro agregado parecem ter
  cobertura noutros ficheiros, vista só por pesquisa pelo lote 13. Fica em falta o `recordId` de
  outro lote (IMP-T20).
- **FIN-28 (o livro e as restrições da base).** Confirmado e alargado por FIN-121: nenhuma das
  migrations tem trigger ou função; a soma a zero só existe na aplicação.
- **IMP-R12 (cascatas).** Alargado por FIN-124 a `postings`, `transaction_revisions`,
  `bill_payments` e `audit_events`.
- **IMP-R08 (confirmação em segundo plano).** O ponto «por verificar» do dia 1 fica respondido em
  IMP-R19: o ADR-0011 está aceite, mas não existe worker nem escrita na outbox, pelo que nada
  obriga hoje esse trabalho a passar por lá; o `current-state` regista essa ausência como dívida.
- **Ordem de bloqueios (ponto «não verificado» do dia 1).** O ADR-0032 só trata de pertenças,
  ligações de recuperação e sessões; não impõe ordem a movimentos. O ADR-0049 cita-o indevidamente
  (IMP-R30).

Nenhum achado do dia 1 foi contradito.

### Testes que fixam como esperado um comportamento reportado como defeito

Corrigir estes achados obriga a mudar o teste indicado:

- FIN-09: `apps/api/test/integration/dashboard-balance-trend.itest.ts:38-69`.
- FIN-15: `apps/api/test/integration/dashboard-reports-bills.itest.ts:230-241`.
- FIN-04: `apps/api/test/integration/audit-trail.itest.ts:106-113` (recategorizar um movimento cancelado).
- IMP-R05: `apps/api/test/integration/benefit-family.itest.ts:132-148` e
  `fin/imports/statement-reader.spec.ts:265`.
- IMP-R07: `apps/api/test/integration/import-duplicates.itest.ts:333-359`.

### Documentação desalinhada vista pela sessão principal

`docs/operations/01-current-state.md` foi lido por inteiro nesta execução (no dia 1 só por pesquisa):

- A secção «O que NÃO existe» diz «Importação OFX, XLSX, CAMT ou MT940 — só CSV», mas a `main`
  tem leitores OFX e PDF (`fin/imports/ofx-reader.ts`, `statement-rows.ts`) com testes de integração.
- O topo diz que o repositório é público (AGPL-3.0); a secção «Repositório» ainda diz «privado».
- A linha «Deduplicação» lista a «impressão digital» (já em IMP-R13).
- `bills.isPaid`, `transactions.billId` e o worker da outbox estão registados como dívida técnica
  conhecida: FIN-22, a coluna morta de FIN-75 e a parte «tabela sem consumidor» de IMP-R19 não são
  novidade para o proprietário, só a sua consequência.

### Notas por lote

#### Lote 01

- **FIN-02 (rotas de criação sem idempotência):** estende-se a `POST /finance/investments/assets` (INV-01), `POST /finance/categorization/rules` (FIN-52) e `POST /finance/providers` (protegido de facto pelo nome único). Contraponto: a aprovação de documentos usa chave (`inbox-<id>`), bem, mas não é atómica (FIN-30).
- **FIN-03 (linhas Prisma como resposta):** confirmado e alargado a investimentos (todas as leituras e criações) e a `providers.create`. Categorização e a listagem da pilha de documentos mapeiam para DTO.
- **FIN-16 (`actorType: 'HUMAN'` fixo):** confirmado em `assets.service.ts:166`, `portfolios.service.ts:159`, `providers.service.ts:67,91` e `categorization.service.ts:61,98,118`. A caixa de documentos é a exceção correta (ator vindo da credencial).
- **FIN-19 (categorias arquivadas):** as regras de categorização também as aceitam e continuam a sugeri-las (FIN-52).
- **FIN-22 (esquema/código morto):** acrescem `CategorizationRule.matchField` e `.version`, `isUuid`, e `fields.G ?? ''`.
- **FIN-25 (português fixo):** `description: \`Fatura ${item.documentNumber}\`` em `document-inbox.service.ts:138`.
- **FIN-26 (validação duplicada/inconsistente):** cursor/limite à mão no controller da pilha contra `PageQueryDto`; `@Max(200)` contra `PAGE_MAX`; listas de classes de ativo repetidas.
- **FIN-28 (comentários que não correspondem):** referência ao ADR-0027 nos fornecedores; comentário de `log-failure.ts` (FIN-46); comentário do esquema de `CategorizationRule`.
- **FIN-T06 (pares de corrida em falta):** confirmado na caixa de documentos (FIN-T14). Contraponto: fornecedores e investimentos têm testes de corrida bons.
- **IMP-T03 / IMP-T04:** mesmos padrões em `categorization.service.spec.ts`, `providers.service.spec.ts` e `document-inbox.service.spec.ts` (FIN-T15, T4, T6).
- **IMP-R03 / FIN-20:** nada a acrescentar; as listagens deste lote são pequenas ou paginadas.
- Nenhum achado do dia 1 é contradito por este lote.

#### Lote 02

- **FIN-02:** o calendário é exceção positiva (chave de idempotência em `createManual`, com corrida testada), mas a chave é opcional e a comparação é parcial (FIN-56).
- **FIN-03:** não se aplica a este lote: `getManual` e os relatórios devolvem formas próprias, não linhas Prisma.
- **FIN-08:** não se repete no calendário: `deadlineAlerts` e `events` calculam o «hoje» a partir do mesmo `now` com `todayIn`, uma só conversão (`calendar.service.ts:79,140-144`).
- **FIN-16:** confirmado também em `calendar.service.ts:805`.
- **FIN-20:** confirmado para `loadSchedules` (lê todas as regras e todas as faturas de contrato, `bill-substitution.ts:60-76`) e para `reports.balances` (`reports.service.ts:237-252`); estendido pela exportação (FIN-57) e pelos eventos manuais (FIN-58).
- **FIN-21:** nada a acrescentar; o calendário não define «despesa do mês».
- **FIN-25:** confirmado com dois locais novos (`calendar.service.ts:173,177`) e motivos de auditoria em texto (`:749,796`).
- **FIN-26:** a regex `MONEY` está outra vez duplicada em `calendar.controller.ts:25`.
- **FIN-T04:** confirmado: `household-today.itest.ts` afirma períodos e contagens, quase nunca o próprio «hoje». O teste equivalente do calendário (`calendar.itest.ts:108-116`) afirma `today: '2026-11-25'` diretamente.
- **FIN-T05:** `household-today.itest.ts:128` é do mesmo género (`toContain`).
- **FIN-T06:** confirmado para o calendário (FIN-T11).
- **IMP-T03 / IMP-T08:** mesma família em FIN-T10 e FIN-T11.
- Nenhum achado do dia 1 é contradito por este lote.

#### Lote 03

- **FIN-02 (confirma e alarga):** `POST finance/contracts` (`contracts.controller.ts:113-116`), `POST finance/bills` (`bills.controller.ts:88-106`) e `POST finance/bills/:id/adjustments` (114-124) não têm chave de idempotência. Não há unicidade de contrato por fornecedor e nome: uma resposta perdida seguida de repetição cria dois contratos. `linkPayment` é idempotente pelo único `(billId, transactionId)`; a auditoria é-o pela assinatura.
- **FIN-03 (confirma para faturas; não se aplica a contratos):** `BillsController.create` devolve a linha Prisma (`bills.service.ts:289` → `bills.controller.ts:105`). `ContractsService.list`, `history`, `billsOfContract` e `BillAdjustmentsService.detail` constroem a resposta à mão.
- **FIN-14 (corrige em parte):** a ordem do período **é** validada (`bills.service.ts:201-203`, `BILL_PERIOD_INVERTED`), por isso `periodDays` nunca é ≤ 0. Continuam em falta: duplicados (sem unicidade de `billNumber`), soma das linhas contra o total, `dueDate` contra `issueDate`.
- **FIN-16 (confirma):** `actorType: 'HUMAN'` fixo em `contract-audit.service.ts:560`, `contracts.service.ts:245,322`, `bill-adjustments.service.ts:73,102`, `bills.service.ts:281`. `revokeStaleAdjustments` usa `SYSTEM` (`bill-settlement.ts:161`).
- **FIN-04 (mesma forma):** `reason` da auditoria é texto montado (`contract-audit.service.ts:565`: `transaction=… amount=…`; `contracts.service.ts:330-336`: `campo: antes → depois` mais uma frase do catálogo). `history` devolve esse texto como `changes`.
- **FIN-22 (acrescenta):** `Bill.isPaid` morto (FIN-75).
- **FIN-25 (acrescenta):** `RangeError` em português (FIN-76). A frase em `debit-alerts.ts:16` é um valor guardado, justificado no comentário: não é defeito.
- **FIN-26 (confirma):** regex de dinheiro repetido em `contracts.controller.ts:17`, `bills.controller.ts:25`, `26` (`QUANTITY` idêntico a `MONEY`), `33` e `65`. `BillListQuery` (69-72) duplica `PageQueryDto`.
- **FIN-27 (confirma):** `unlinkPayment` sem motivo (`contract-audit.service.ts:175-186`; o `DELETE` não tem corpo).
- **FIN-28 (acrescenta):** comentário de `BillPayment.amount` (FIN-75).
- **FIN-17 (contraste, não repetição):** os alertas desta regra são deduplicados por assinatura dos valores sob bloqueio da fatura ou do movimento (`contract-audit.service.ts:233-234,387,429`), não por título traduzido.
- **FIN-15, FIN-20:** `analyseBill` e as leituras do dia 1 não estão neste lote; nada a acrescentar além do FIN-74.

#### Lote 04

- **FIN-01 / FIN-T03:** confirmados pela ausência. Nenhum ficheiro do lote chama `transactions.correct` sobre um débito ligado a fatura ou cobrança (FIN-T24).
- **FIN-T06:** confirmado e alargado em FIN-T24 (pares em falta) e FIN-T22 (pares existentes que podem passar em vazio).
- **FIN-13:** confirmado. `matchCharge` (`recurring.service.ts:788-909`) não escreve `auditEvent`; `charge-settlement.itest.ts` e `recurring-audit.itest.ts` não o exigem.
- **FIN-15:** confirmado. `bills.service.ts:675` sai da transação sem criar e `:728` devolve `discrepancies: 1`. `bills-variance-lines.itest.ts:93, 138, 151` nunca lê o valor devolvido. O limiar 15 está em `:657`.
- **FIN-14:** confirmado no que toca a duplicados e soma de linhas (`bills.service.ts:162-291`); a inversão de período é validada (`:201`). Os testes do lote criam várias faturas idênticas para o mesmo contrato e período sem recusa (`contracts-audit.itest.ts:208-209`).
- **FIN-02:** confirmado para `POST /finance/bills`, `POST /finance/contracts` e `POST /finance/recurring` (sem chave de idempotência nos DTO). Nota: `recurring.create` tem proteção de duplicados por nome (`assertNoDuplicate`), testada em `charge-lifecycle.itest.ts:280-331`.
- **FIN-12:** confirmado. `end-plan.ts:100` fixa 2 casas; os testes só usam EUR (`recurring-end-date.itest.ts:141, 194, 225`).
- **FIN-16:** confirmado em `contract-audit.service.ts:560`, `contracts.service.ts:245, 323`, `bill-adjustments.service.ts:73, 102`, `recurring.service.ts:262, 493, 548`. Exceção correta: `bill-settlement.ts:161` usa `SYSTEM`.
- **FIN-25:** confirmado e mais um caso: `recurring.service.ts:891` (`subiu`/`desceu` fixos no título) e `contract-audit.service.ts:204` (`RangeError` em português).
- **FIN-27:** confirmado. `BillAdjustmentsService.detail` (GET `bills/:id/settlement`) toma `FOR NO KEY UPDATE` (`bill-settlement.ts:104`); `unlinkPayment` não pede motivo.
- **FIN-03:** confirmado para `BillsService.create` (devolve a linha Prisma, `bills.service.ts:289`) e `RecurringService.create` (`:269`). `contracts.list`, `history`, `billsOfContract` e `historyPage` mapeiam para um contrato próprio.
- **FIN-06:** não contradito; o único teste HTTP de `resolve`/`snooze` não prova nada sobre estado nem isolamento (FIN-T20).
- **IMP-T04 / IMP-T08:** o mesmo padrão existe nesta área (FIN-T26, FIN-T23).
- **FIN-T07:** não encontrei testes intitulados «RED» neste lote.

#### Lote 05

- **FIN-02:** alarga-se a `POST /finance/benefit-cards`, `archive`, `reactivate` e `top-up-links`, sem chave (FIN-86).
- **FIN-03:** confirmado para `resolve` (`inbox.controller.ts:203`) e `snooze` (`:331`), que devolvem a linha `ReviewItem`. `list` não devolve a linha Prisma: monta o objeto à mão, mas passa o JSON de evidência em bruto (FIN-83). O controller de cartões devolve objetos montados ou `{ id }`; `archive`/`reactivate` devolvem o que `AccountsService` devolver (não segui).
- **FIN-05:** confirmado por leitura. A verificação de conflito (`benefit-cards.service.ts:753-761`) não olha para o estado do carregamento, e `benefitTopUpLink` só é usado em três sítios, nenhum deles no cancelamento.
- **FIN-06:** confirmado (`:177-205`, `:327-335`). `answer` faz o contrário e bem: atualização condicional ao estado (`:248-257`). FIN-80 acrescenta data passada e falta de auditoria.
- **FIN-11:** confirmado em `benefit-cards.service.ts:972`. É latente: `seesEveryHolder` devolve sempre `true` (FIN-81). Todas as rotas do controller do lote dependem desta função.
- **FIN-16:** confirmado (`inbox.controller.ts:195`, `:263`; `benefit-cards.service.ts:788`).
- **FIN-17:** confirmado (`:375-385`, `:430-442`). Acresce: mudar o nome do cartão muda o título e duplica o alerta de validade. FIN-39 é um defeito diferente (reaparece depois de dispensado; não fecha).
- **FIN-20:** confirmado para `movements` (`benefit-cards.service.ts:555-585`, sem paginação); FIN-82 acrescenta `loadLines`, `matchesWith` e `divergenceReads`.
- **FIN-22:** `divergence-context.ts:83`, `:97`, `:143` lê `Transaction.billId`. Se a coluna nunca é escrita, esses ramos são mortos. Não verifiquei quem passa `billId` a `ledger.service.ts:94/174`.
- **FIN-25:** confirmado no serviço fora do lote (`benefit-cards.service.ts:27`, `:188`, `:817`, `:837`, `:908`). Nos ficheiros do lote os textos já vêm do catálogo. `test/cross/moved-texts-benefit-cards.spec.ts:76-82` mostra outro caso do mesmo género: o estado «fechado automaticamente» é reconhecido por comparar uma frase em português guardada na base.
- **FIN-26:** confirmado (`benefit-cards.controller.ts:25-27`; `inbox.controller.ts:508-513`), e fixado por teste (FIN-T36).
- **FIN-T06 / IMP-T03 / IMP-T04 / IMP-R12 / IMP-R15:** os mesmos padrões aparecem em FIN-T34, FIN-T35, FIN-T38, FIN-89 e FIN-48.
- Não encontrei nada que contradiga achados do dia 1.

#### Lote 06

- **FIN-03 — confirmado.** `cards.create`/`update` devolvem a linha Prisma (`cards.service.ts:235`, `:308`) e
  `accounts.create`/`update` também (`accounts.service.ts:254`, `:361`). Os testes fixam essa forma como contrato
  (`account-card-management.itest.ts:44-47`, `:457`).
- **FIN-05 — não coberto.** Nenhum teste do lote cancela um carregamento ou a transferência com ligação
  confirmada (`benefit-cards.itest.ts:559-725`).
- **FIN-07 / FIN-T06 — confirmado como lacuna.** `card-statements.itest.ts:171-193` só cruza operações que tomam
  o bloqueio do cartão. Faltam os pares opostos: `assignMovement` contra `cancel`; pagamento com
  `linkToTransactionId` contra `cancel`/`correct` da despesa bancária; `recordCardRefund` contra `cancel` da compra;
  `decideTopUpLink` contra `cancel` do carregamento.
- **FIN-10 — confirmado e complementado.** Além do que foi registado, a comparação tem tolerância de 1 s
  (`accounts.service.ts:285-286`) e o teste espera 1100 ms para a contornar (FIN-T43).
- **FIN-11 — confirmado, e hoje sem efeito.** `benefit-cards.service.ts:969-976`: o `...{ id: { notIn } }`
  substituiria o `id`. Com o ADR-0050 `hidden` é sempre `[]`. Mesma classe: FIN-91.
- **FIN-16 — confirmado** em `cards.service.ts:227,298,348,662,672`, `accounts.service.ts:245,348,403`,
  `benefit-cards.service.ts:788`.
- **FIN-17 — confirmado.** `benefit-card-validity.itest.ts:137-163` fixa a deduplicação por título
  (`inbox.controller.ts:375-385`); o teste da linha 148 existe só para o título antigo.
- **FIN-20 — confirmado.** `movements` sem paginação (`benefit-cards.service.ts:555`). `listStatements` sem limite
  é deliberado e está fixado por `card-statements.itest.ts:1103-1116`.
- **FIN-23 — confirmado.** `transactions.service.ts:740` lê a despesa com `findUniqueOrThrow`, sem `FOR UPDATE`;
  `card-payment-bank-expense.itest.ts` só testa o caso sequencial.
- **FIN-24 — confirmado e delimitado.** `cards.service.ts:264-272` seleciona `currency` e não a compara (em
  `create`, 171-180, nem a seleciona). O pagamento em si verifica a moeda (`transactions.service.ts:669`), por isso
  o efeito é um cartão configurado com uma conta que depois não pode pagar. Sem teste.
- **FIN-25 — confirmado; os testes fixam o texto.** `card-statements.itest.ts:525` (`'fatura 2026-11-20'` no motivo
  de auditoria, `cards.service.ts:678-683`), `benefit-rules.itest.ts:133`, e as descrições geradas em
  `benefit-cards.service.ts:817,908` e `transactions.service.ts:748`.
- **FIN-26 — confirmado.** A regex de dinheiro repete-se em `benefit-cards.controller.ts:25-26`,
  `cards.controller.ts:14,25`, `transactions.controller.ts:11`.
- **FIN-27 — confirmado** quanto ao valor original: só `createExpense` o aceita (FIN-93).
- **FIN-T07 — confirmado.** `card-payment-bank-expense.itest.ts:108` («RED: …»).
- **IMP-T04 — confirmado** neste lote (FIN-T42).
- **IMP-T08 — confirmado** (FIN-T46).
- **IMP-R05 — o lote fixa o comportamento como decisão.** `benefit-family.itest.ts:132-148` espera o saldo
  `91.234000` depois de importar `1.234` («D8 is for what a person types»). Se o IMP-R05 for corrigido, este teste
  tem de mudar com decisão expressa.
- Nenhum achado do dia 1 é contradito por este lote.

#### Lote 07

- **FIN-18** (categorias sem validação, nomes repetidos): confirmo e acrescento a causa de base de dados (FIN-123): o único existente não cobre `parentId` nulo.
- **FIN-22** (esquema morto): confirmo `Transaction.billId`, `tags` (só `ledger.service.ts:88,168` com `input.tags ?? []`) e os estados nunca escritos. **Correção parcial:** `Posting.baseAmount`/`baseCurrency` não são colunas sem código: `ledger.service.ts:107-108,190` grava-as quando a entrada as traz; se nenhum chamador as passa, é o lote do ledger que o confirma. FIN-126 acrescenta tabelas e colunas que não estavam na lista.
- **FIN-28** (comentário do CHECK do livro): confirmo. Não existe CHECK nem trigger de soma zero em nenhuma migration (FIN-121).
- **FIN-14** (faturas sem proteção contra duplicados): confirmo do lado do schema; `bills` não tem nenhum único (por exemplo `(householdId, providerId, billNumber)`), só `bills_period_ordered`.
- **FIN-17** (deduplicação de alertas por verificar-depois-criar): do lado do schema não há índice nem único em `review_items ("subjectType","subjectId")` (FIN-129).
- **FIN-27** (`unlinkPayment` sem motivo): a tabela não tem onde o guardar (FIN-128).
- **FIN-20**: sem índices compostos em `postings` (FIN-129).
- **FIN-25**: uma migration depende de texto em português nas notas (FIN-130).
- **IMP-R12** (imutabilidade por convenção; cascatas apagam proveniência): confirmo e alargo (FIN-124). Hoje nenhum código apaga lotes nem transações.
- **IMP-R13** (esquema morto na importação): confirmo `ImportBatch.errorMessage` e `ImportedRecord.isDuplicate` (zero ocorrências). **Correção parcial:** `fingerprint` é escrito (`imports.service.ts:303`) e lido (`import-preview.ts:318`); `duplicateOfId` aparece em `import-preview.ts:40,113,129` como campo calculado da pré-visualização, não vi escrita na coluna. `imported_records` não tem único `(batchId, lineNumber)` nem FK em `duplicateOfId`.
- **IMP-R15** (agregado por via indireta): confirmo; é estrutural (FIN-122).
- Nenhuma contradição com os restantes.

#### Lote 08

- **FIN-02:** estendido por FIN-97 (contas, cartões, taxas).
- **FIN-03:** confirmado no lote. `accounts.controller.ts:68-71,73-83,85-108` devolvem a linha Prisma (com `institution` incluída e `iban`); `cards.service.ts:235,308` devolvem a linha `card`.
- **FIN-10:** confirmado, lado do DTO. `accounts.controller.ts:49` valida `expectedUpdatedAt` só com `@IsString()`; em `accounts.service.ts:282-289`, `new Date('abc')` dá `NaN`, `Math.abs(NaN) > 1000` é falso e a verificação é saltada. A tolerância de 1 s também deixa passar duas gravações no mesmo segundo. Sem teste (FIN-T48).
- **FIN-16:** confirmado em `accounts.service.ts:245,348,403`, `cards.service.ts:227,298,347`, `budgets.service.ts:185,220`, `exchange-rates.service.ts:42`, `ledger.service.ts:121,203`.
- **FIN-18:** confirmado (`categories.controller.ts:53-73`). Acresce que `tree()` (`:22-29`) só devolve dois níveis: uma categoria de 3.º nível, que a criação permite, desaparece da árvore.
- **FIN-22:** acrescentar `Budget.currency` (FIN-101).
- **FIN-24:** nuance. O pagamento da fatura verifica a moeda da conta de origem (`transactions.service.ts:669`, só li essa linha e as vizinhas). O que não é verificado é a conta de pagamento **configurada** no cartão: `cards.service.ts:171-180` (create) e `:264-272` (update, que seleciona `currency: true` em `:267` e nunca a usa). Convém confirmar em que caminho o FIN-24 foi observado.
- **FIN-25:** `money.ts:168,180` e `dates.ts:35,157` lançam `Error` com texto do catálogo; `money.spec.ts:184-189` afirma a frase em português. No fluxo de parcelas a regra está duplicada antes (`transactions.service.ts:868-872`), pelo que esse `Error` não deve chegar ao cliente.
- **FIN-26:** confirmado. `budgets.controller.ts:13` (`IsCurrencyCode`) contra `:21` (`/^[A-Za-z]{3}$/`); regex de dinheiro repetida em `accounts.controller.ts:27,46`, `budgets.controller.ts:14`, `cards.controller.ts:14,25`; DTO de página repetido (FIN-104).
- **FIN-27:** confirmado que `createTransactionsBatch` não grava `originalAmount`/`originalCurrency` (`ledger.service.ts:159-178` contra `:98-99`).
- **FIN-T01:** confirmado. `shared/ledger.spec.ts:13-75` testa `isBalanced`, definida no próprio spec; `LedgerService.assertBalanced` (`ledger.service.ts:221-252`) não é exercitada por este ficheiro. O resto do ficheiro (`:77-192`) exercita funções reais.
- **FIN-T05:** mesma classe em FIN-T48 (`Number(...)` sobre dinheiro).
- **IMP-T03 / IMP-T04:** mesma classe em FIN-T47 e FIN-T48.
- Nada no lote contradiz os restantes identificadores.

#### Lote 09

- **FIN-T02** (`recategorize.spec.ts` mock à mão): confirmado e detalhado em FIN-T56.
- **FIN-T07** (testes intitulados «RED»): confirmado em `recategorize.spec.ts:92` (comentário) e `test/integration/idempotency-concurrent.itest.ts:28,74,107` (fora do lote, vi só os títulos).
- **FIN-T03** (correção sem caso de fatura/cobrança): nenhum spec do lote cobre `correct`; não contradiz.
- **FIN-01**: confirmado por leitura de `assertCorrectable` (`transactions.service.ts:1356`, `existing.billId`), sem novidade.
- **FIN-02**: confirmado para parcelamentos (`createInstallmentPurchase` sem chave) e pagamento de cartão sem `allowExcess`. Para `POST /finance/refunds/links` também não há chave, mas a repetição é recusada com 409 (`REFUND_CREDIT_ALREADY_LINKED`, mais a restrição única que o `refunds.itest.ts:708` testa): o efeito não duplica; a resposta perdida vira um 409 no cliente.
- **FIN-03**: confirmado em `RecurringService.create`, que devolve a linha Prisma (`recurring.service.ts:269`).
- **FIN-04**: confirmado (`recategorize` atualiza a linha, auditoria com nomes em texto fixo «Categoria: … → …», que o spec fixa na linha 65).
- **FIN-12**: confirmado; `proportionalAmount` arredonda sempre a 2 casas e nenhum spec usa outra moeda.
- **FIN-13**: confirmado (`matchCharge` não escreve `auditEvent` nem recebe `actorId`).
- **FIN-16**: confirmado em recorrências, reembolsos, transações e anexos (`actorType: 'HUMAN'` fixo).
- **FIN-22**: `tags` continua a ser aceite em `createExpense` e não existe no DTO.
- **FIN-23**: confirmado (`payCardStatementInTx` chama `cancelInTx` em `:740-741` sem `FOR UPDATE` na despesa).
- **FIN-25**: confirmado em `recurring.service.ts:891` e `transactions.service.ts:748, 1502`; `refund-guards.spec.ts:73` fixa `"12,50"` (formato pt) no texto de auditoria.
- **FIN-26**: confirmado (regex de dinheiro repetido; ver FIN-111).
- **IMP-T04**: mesmo padrão em `match-charge.spec.ts:42` e, em versão mais branda, em FIN-T55.
- **IMP-T03**: não se aplica a `commitments.spec.ts` nem a `installment-purchase.spec.ts` (as bases falsas filtram por casa de modo que um filtro em falta muda o resultado). Aplica-se em parte a `recategorize.spec.ts` (FIN-T56).
- Verificado e **não é defeito**: `refunds.controller.ts:85` passa o id do crédito a `reauditAfterRefundChange` no `unlink` e os ids das despesas no `link`. `contract-audit.service.ts:345-355` resolve as despesas a partir do crédito (sem filtrar `unlinkedAt`), por isso os dois caminhos reauditam as mesmas faturas.

#### Lote 10

- **FIN-01:** confirmo no código (`transactions.service.ts:1356` testa `billId`; não há verificação
  de `expectedChargeId` nem de pagamento de fatura; `cancelInTx` chama `releaseCharge` na l. 1267).
  O lote não tem teste que o apanhe (FIN-T63).
- **FIN-02:** confirmo: `createInstallmentPurchase` não aceita chave (l. 836-852) e
  `payCardStatement` aceita-a como opcional (l. 622-624). Acrescento a rota de correção (FIN-113).
- **FIN-07:** confirmo as duas ordens: `cancel` bloqueia a linha (l. 1211) e depois o cartão
  (`recalculateStatement` → `lockCard`, `cards.service.ts:516`); `recordCardRefund` bloqueia o
  cartão (`resolveStatement`) e depois as linhas (`linkInTx` → `lock`). O teste de carga do lote
  não inclui este par (FIN-T60).
- **FIN-08:** nem confirmo nem contradigo; os testes do lote passam sempre `reference` à
  meia-noite UTC e não congelam o relógio, por isso não exercitam a conversão (FIN-T62).
- **FIN-09:** `it/dashboard-balance-trend.itest.ts:38-69` afirma a omissão antes de
  `openingBalanceDate` como comportamento desejado («only from the opening date»). Ou o FIN-09 é
  uma decisão por tomar, ou o teste cimenta o defeito; em qualquer caso as três leituras divergem (FIN-47).
- **FIN-10:** confirmo por leitura (`accounts.service.ts:282-289`): `new Date('x')` dá `NaN`,
  `Math.abs(NaN) > 1000` é falso e a verificação é saltada; a comparação está fora da transação.
  Nenhum teste do lote passa `expectedUpdatedAt`.
- **FIN-15:** `it/dashboard-reports-bills.itest.ts:230-241` exige que as quatro chamadas
  concorrentes e a repetida devolvam `discrepancies === 1` com uma só linha criada. O teste fixa o
  comportamento que o FIN-15 reporta; corrigir o FIN-15 obriga a mudar este teste.
- **FIN-16:** confirmo `actorType: 'HUMAN'` fixo em `ledger.service.ts:121, 203`,
  `refunds.service.ts:407`, `refund-guards.ts`, `budgets.service.ts:185, 220`, `accounts.service.ts`.
- **FIN-20:** confirmo: `monthFlows` faz `posting.findMany` sem limite (`dashboard.controller.ts:169`)
  e corre 7 vezes por resumo (mês + 6 da tendência).
- **FIN-23:** confirmo (`transactions.service.ts:738-741`: `findUniqueOrThrow` e `cancelInTx` sem
  `FOR UPDATE`). Sem teste de corrida no lote.
- **FIN-25:** confirmo dois casos: `Pagamento de fatura — ${card.name}` (l. 748) e
  `Categoria: … → …` (l. 1502).
- **FIN-27:** confirmo «batch sem `originalAmount`» (`ledger.service.ts:158-178`).
- **FIN-28:** `grep` nas migrations por `CONSTRAINT TRIGGER`/`balanced` não devolveu nada; não li
  as migrations. O lote só testa a verificação da aplicação (FIN-T75), coerente com o FIN-28.
- **FIN-T03:** confirmo e alargo (FIN-T63). **FIN-T05:** confirmo (`ledger-safety-net.itest.ts:120-121`).
  **FIN-T06:** confirmo; pares em falta neste lote: `correct`×`cancel`, `correct`×`link`,
  `cancel`×`recordCardRefund`, `payCardStatement(linkTo…)`×`cancel`. **FIN-T07:** confirmo
  (`idempotency-concurrent.itest.ts:28, 74, 107`).
- **IMP-T04 / IMP-T08:** o mesmo padrão existe em finanças (FIN-T63, FIN-T67, FIN-T65).
- Nenhum achado do dia 1 é contradito por este lote.

#### Lote 11

- **IMP-R18** (transferências: N+1, análise sem limite, `unpair` não devolve linhas ligadas depois): confirmo o N+1 (`cardPaymentOptions` por candidato, `transfer-pairing.service.ts:184-191`, e carrega todos os extratos do cartão). **Correção:** a análise tem limite (`ANALYSIS_LIMIT = 2000` por consulta, três consultas, linhas 35 e 88-107); o que não tem limite é o custo quadrático de `findTransferCandidates` (até ~6000 itens, dois `Decimal` por comparação, síncrono) e o intervalo `from`/`to`. FIN-31 e FIN-32 são defeitos novos do mesmo `unpair`.
- **IMP-R16** (janelas ±3/±5 duplicadas): confirmo mais uma cópia em `transfer-pairing.service.ts:313`.
- **FIN-02** (rotas sem chave de idempotência): `POST /finance/transfers/pair` e `/unpair` não têm chave, mas uma repetição é recusada pelo estado (400/409), sem segundo efeito. Não acrescenta risco.
- **FIN-04** (`recategorize` reescreve linha lançada): `audit-trail.itest.ts:106-113` exige que recategorizar e cancelar em simultâneo sejam ambos `fulfilled`, ou seja, fixa como comportamento aceite recategorizar um movimento já cancelado. Confirma o FIN-04 e mostra que há um teste a protegê-lo.
- **FIN-07** (duas ordens de bloqueio cartão/linha): `pair` toma linhas de movimento e depois o bloqueio do cartão (`cancelInTx` → `recalculateStatement`, depois `payCardStatementInTx` → `lockCard`). É mais um caminho na ordem «linha → cartão»; não verifiquei o caminho inverso.
- **FIN-16** (`actorType: 'HUMAN'` fixo): confirmo em `transfer-pairing.service.ts:433, 506, 532`; `audit-trail.itest.ts:139` depende disso.
- **FIN-22** (código morto): confirmo que `ledger.accountBalance` não tem chamadores em `src/`; é o oráculo de `audit-round2.itest.ts`. O guarda de `t.billId` em `unpair` (linha 476) lê a coluna morta.
- **FIN-25** (texto pt fora do catálogo): confirmo `Pagamento de fatura — ${card.name}` em `transactions.service.ts:748`.
- **FIN-T06** (pares de corrida em falta): confirmo para transferências (FIN-T85, primeiro ponto).
- **IMP-T03 / IMP-T04**: mesmos padrões em `transfer-pairing.service.spec.ts` e nas recusas de FIN-T79/FIN-T81.
- **IMP-T08** (itests chamam o serviço diretamente): aplica-se a `review-findings`, `review-round2`, `audit-round2`, `audit-trail` (instancia controllers sem pipes nem guards) e `input-validation.itest`.
- Nenhum achado do dia 1 foi contradito por este lote.

#### Lote 12

- **IMP-R08:** confirmado (`imports.service.ts:412-415`) e alargado: é desvio direto ao ADR-0011 (IMP-R19) e há uma segunda promise solta, a reauditoria (IMP-R20).
- **IMP-R01:** confirmado na raiz: lote e ficheiro gravados sempre como CSV (IMP-R22).
- **IMP-R05:** confirmado, e `statement-reader.spec.ts:265` fixa o comportamento como esperado (IMP-T13).
- **IMP-R10 / IMP-T02:** confirmados (fixtures OFX ASCII, de um só extrato).
- **IMP-R13:** confirmado para `fingerprint`; acresce que três specs o testam como se decidisse (IMP-T12).
- **IMP-R16:** confirmado (comentário falso em `imports.service.ts:236-237`; JSDoc órfão em `import-reading.ts:71`).
- **IMP-T03:** confirmado com mutação concreta que não é apanhada (IMP-T11). Outros mocks «mirrors the household filter»: `imports-link.spec.ts:44-53`, `imports-reimport.spec.ts:22-25`, `imports-confirm-background.spec.ts:17-24`. O de `imports-reimport.spec.ts:72` é o único que também afirma o `where`.
- **IMP-T04:** confirmado (IMP-T09, IMP-T10, IMP-T14).
- **IMP-T05 / FIN-T07:** confirmados em `imports-deduplication-exact.spec.ts`.
- **IMP-T07:** parcialmente contradito: `imports-link.spec.ts:79-84, 100-103` tem negativos de isolamento em `confirm`, mas garantidos por mock (IMP-T03), logo o achado mantém-se na substância.
- **FIN-07:** nada de novo; ver IMP-R30.
- **IMP-R14:** confirmado de passagem (`confirmationTotal: selections.length` sem limite, `imports.service.ts:404`).

#### Lote 13

- **IMP-T01** (nenhum teste relê lote OFX/PDF): **confirmado**, com precisão em IMP-T16: a releitura
  real só é exercitada com CSV, em três ficheiros.
- **IMP-T02** (fixtures OFX de um só extrato): **confirmado** (`import-ofx.itest.ts:48-75`).
- **IMP-T04** (asserções que não falham): **confirmado** neste lote em
  `import-atomic-confirmation:168, 233`, `import-background-confirmation:103-104`,
  `import-line-refusal:117`; **acrescento** `import-pdf:94, 100` (IMP-T17) e
  `imports-problems-http:180` (IMP-T23).
- **IMP-T05**: não há `it.todo` no lote; IMP-T15 é mais grave do que «chama regra pura» (não chama nada).
- **IMP-T06** (limites não exercitados): **confirmado** (IMP-T21). O único limite tocado é o corpo
  de 1 MB por HTTP, com asserção fraca.
- **IMP-T07** (negativos de isolamento em falta em `confirm`): **corrigido em parte**. Neste lote
  estão `batchId`, `categoryId` e `linkToTransactionId` (este último sem conseguir falhar pela causa,
  IMP-T20); `paymentFromAccountId`/`statementId` e `reversalOfTransactionId` parecem cobertos fora
  do lote (`card-statements.itest.ts:638-640`, `benefit-family.itest.ts:190-204`, vistos por `grep`).
  Continua em falta: `recordId` de outro lote, e tudo por HTTP além de `preview`/`confirm`.
- **IMP-T08** (itests chamam o serviço diretamente): **confirmado**: 22 dos 23 ficheiros de
  importação instanciam `ImportsService`; DTO, guard, 202 e a reauditoria do controller só passam
  por `imports-problems-http` (quatro testes) e por specs com *mocks*.
- **FIN-T06** (pares de corrida): neste lote existem confirmação × confirmação (mesmo lote e dois
  lotes), × pagamento manual, × compra manual, × despesa manual, × cancelamento do alvo de uma
  ligação, × estorno e carregamento de benefício. Não vi confirmação × arquivar a conta,
  × reconciliar/desfazer par de transferência, nem `createBatch` × `createBatch`.
- **FIN-T07** (títulos «RED»): **confirmado** em `import-atomic-confirmation` (IMP-T25).
- **IMP-R01**: o caminho lido em IMP-T16 é coerente com o achado; IMP-R22 aponta a causa (formato não guardado).
- **IMP-R03**: `imports-pagination.itest.ts` afirma só a saída das páginas (cada página reanalisa
  o lote inteiro); 250 linhas é o maior lote criado em todo o lote de testes.
- **IMP-R04**: `import-safety-net.itest.ts:52-65` fixa «o identificador decide sozinho, mesmo com
  data e texto diferentes»; não há teste com FITID regenerado.
- **IMP-R07**: fixado por testes (IMP-T26).
- **IMP-R08**: `import-background-confirmation:59-86` simula a interrupção lançando no *callback*
  de progresso e pondo `RUNNING` à mão; o ciclo real da promise solta não é exercitado.
- **IMP-R13**: `import-quote-compat:110` escreve `fingerprint` sem efeito; `duplicateRecords` nunca é lido (IMP-T21).
- **IMP-R14**: `import-outcomes:60-66` cobre o `recordId` repetido na mesma confirmação (a segunda
  ocorrência sai «já importada» e a linha, que foi lançada, fica anotada `SKIPPED`,
  `imports.service.ts:825-835`); não há limite nem teste de tamanho.
- **IMP-R18**: `import-pairing-limit.itest.ts` mostra um limite de análise de 2000 com
  `truncated`/`analysisNote` (`transfer-pairing.service.ts:92-104, 194-198`, vistos por `grep`).
  Se «análise sem limite» se refere a `candidates`, este lote **contradiz**; não li o serviço por inteiro.
- **FIN-22**: `ledger.accountBalance` é o oráculo de `import-manual-link.itest.ts:70`; em `src/`
  não tem outro chamador.
- **FIN-25**: `description: record.parsedDescription ?? 'Movimento importado'`
  (`imports.service.ts:756`) é texto fixo e inalcançável (a linha 609 já recusou descrição vazia).
- **FIN-16**: os testes de auditoria do lote (`import-declarations:142-170`) não leem `actorType`.


---

## 7. Contestação de ADR

Escolhas cobertas por ADR não foram contadas como defeitos. São propostas de revisão, para decisão
do proprietário, tal como cada lote as escreveu.

#### Lote 01

- **ADR-0036:** o estado é «Proposto», mas a adenda de 21/12 descreve código já integrado («estado implementado nesta branch»): o documento mistura decisão por aceitar com estado atual, e «nesta branch» deixou de ser verdade na `main`. Os pontos 1 e 4 decidem usar o i18next também no servidor e «não criar um motor de tradução próprio»; a API não depende do i18next e `error-catalog.ts` tem interpolação e carregamento próprios. A escolha parece razoável (uma função de 5 linhas, sem dependência nova na imagem), mas o ADR devia dizê-lo em vez de o contrariar. O ponto 4 (idioma explícito por pedido, sem global) foi invertido pela nota do ADR-0048; ficaria mais claro reescrito do que anotado.
- **ADR-0015:** o §8 ainda diz «titular opcional por carteira, como nas contas (`ownerMembershipId`)», a tabela de aprovações diz que o campo não é criado, e a atualização de 26/11 cria `holderPersonId`. O leitor tem de reconciliar três versões; a D1 aponta para um ficheiro removido. O código segue a versão mais recente (sem defeito). O ADR chama-lhe «módulo novo `investments`»; o código é um submódulo de `finance` que lê `institution` diretamente, o que é coerente com o incremento 1 mas não com a letra do ADR.
- **ADR-0012:** sem contestação. Nota: a regra «a posse de um identificador nunca é autorização» está respeitada em todo o lote (todas as leituras por id levam `householdId`).
- **ADR-0037 (fora do lote, lido para julgar a caixa):** «Não verificado nesta entrega: testes de integração com PostgreSQL» já não é verdade em parte (existe `document-inbox.itest.ts`), e a parte que continua verdadeira (duplicados e corrida reais) não está assinalada como pendente em lado nenhum.

#### Lote 02

- **ADR-0033, ponto 4:** dar a `countsInTotal` dois significados («está dentro de outra linha» e «já não se deve») foi a causa direta do FIN-29, risco que o próprio ADR aponta para consumidores externos. Sugiro separar os dois conceitos (por exemplo um campo `excludedBecause`) em vez de depender de cada consumidor ler `status` primeiro.
- **ADR-0050:** `seesEveryHolder` devolve sempre `true`, pelo que todo o código de `hidden` no calendário e nos relatórios é hoje código sem efeito e sem teste que o exercite. Não é defeito (está decidido), mas é complexidade mantida para uma política que «exige nova decisão».

#### Lote 03

- **ADR-0023, ponto 4** («As colunas do contrato guardam os valores da última versão»). Com `priceEffectiveFrom` no futuro, as colunas do contrato e o `contractedAmount` devolvido por `list` (`contracts.service.ts:181`) passam a ser um preço que ainda não está em vigor, enquanto `expectedToday` (165) mostra o correto. São duas fontes para o mesmo valor. Sugestão: as colunas (ou só a resposta da API) refletirem a versão em vigor hoje, ou a API deixar de expor `contractedAmount` a favor de `expectedToday` e `priceHistory`. Não é defeito: o código cumpre o ADR.
- **ADR-0023, ponto 3** («nunca anterior… ao início do contrato»). `contracts.service.ts:440` aceita uma data anterior ao início quando coincide com a última versão (correção de uma versão criada antes de o início ser movido). Desvio pequeno e defensável; convinha estar escrito.
- **ADR-0024:** nada neste lote o contradiz. D14 a D16 vivem em ficheiros de outros lotes.

#### Lote 04

Nenhuma. Nota sem contestar: a base de 30 dias para o mês em `end-plan.ts:24-33` está marcada no código como acordada com o proprietário e o teste `recurring-end-date.itest.ts:124` afirma-a (21/30 de 15,99 = 11,19); não procurei o registo dessa decisão.

#### Lote 05

- **ADR-0039 §5** («Não se repete enquanto o item estiver por resolver ou adiado»): lido à letra, permite que o alerta de validade volte na verificação seguinte depois de o utilizador o resolver ou dispensar, enquanto o saldo estiver na janela. Sugiro decidir que um alerta dispensado para o mesmo cartão e dia não volta, e que fecha sozinho quando o saldo datado chega a zero ou a data passa.
- **ADR-0039 §3** (consumo primeiro do que expira mais cedo): o ADR já o declara pressuposto. Duas consequências que não refere: (a) saldo já expirado continua dentro do saldo do cartão e é «consumido» primeiro pelas compras seguintes; não há fluxo para o abater; (b) a implementação diverge do texto para dinheiro sem validade (FIN-40).
- **ADR-0017, riscos aceites** (pedidos sem chave duplicam): a API continua a aceitar pedidos sem chave; tornar a chave obrigatória nas três rotas de movimento custa pouco e fecha o risco.

#### Lote 06

**ADR-0047.** A decisão central (lançar o valor faturado, guardar o original como informação) é sólida e o código
segue-a. Dois pontos merecem revisão do texto, não da decisão:
1. A regra «só em compras com cartão» não diz o que é uma compra com cartão. O código decide pelo campo `cardId`
   do pedido, não pela conta, e por isso recusa o valor original numa compra lançada na conta do cartão (FIN-92).
2. O caminho mais comum para uma compra estrangeira chegar ao sistema é a importação do extrato do cartão, e esse
   caminho não tem onde guardar o valor original. O ADR devia registar isso como limite conhecido (FIN-93).

#### Lote 07

- **ADR-0052, regra 6 e secção 6.** A execução não cumpre o que o ADR decide (FIN-119). Se a intenção é manter `attachments` e `ActorType` como estão, o ADR deve dizê-lo como exceção; como está escrito, a promessa «extrair uma aplicação é uma operação sobre um esquema» é falsa para o Financeiro.
- **ADR-0052, secção 6:** «A relação inversa … em `Household` é a única linha que uma aplicação acrescenta em `core.prisma`». `Person` e `HouseholdMembership` já têm relações inversas para modelos do Financeiro (`core.prisma:100, 122-128`). É inevitável com o Prisma; o texto do ADR devia admitir `Person`.
- **ADR-0013** (Decimal): cumprido. Não contesto.

#### Lote 09

Nenhuma. ADR-0050 (visibilidade global) torna `hiddenAccountIds` sempre vazio; os ramos de contas ocultas nos ficheiros do lote (`refund-reads.ts:32`, `commitments.ts:29`, `visibleRulesWhere`) são código sem efeito hoje, mantido por decisão registada. O único teste que os exercita no lote é `commitments.spec.ts:212-219`.

#### Lote 10

Nenhuma. Nota: não li o ADR-0050; o FIN-T70 limita-se a registar que os ramos restritivos de
`holder-visibility.ts` ficaram sem execução nem teste.

#### Lote 12

- **ADR-0011 (Aceite, 08/08/2026):** quatro meses depois não tem implementação, e o ADR-0052 §8 (na `main`) descreve outro desenho (fila em `platform/jobs`, processo worker separado, biblioteca «a escolher») declarando que «não substitui nenhum ADR». Os dois não podem estar ambos em vigor. Proposta: o proprietário decide qual vale; se for o 0052, marcar o 0011 como substituído e apagar `outbox_events` e `platform/jobs` até haver primeiro utilizador.
- **ADR-0010:** mistura estado e intenção (pipeline «previsto», quarentena, «estado de processamento e de retenção por ficheiro», hash «para deduplicação»). Nada disso existe: `FileObject` não tem colunas de estado nem de retenção, e o mesmo ficheiro é guardado de novo a cada importação. A porta tem seis métodos, não cinco. Convém separar o que é regra em vigor do que é plano.
- **ADR-0032:** continua «Proposto / Aprovador: Pendente» com data de 13/12; não verifiquei (fora do lote) se o código de autenticação já o aplica. O ADR-0049 cita-o como se estivesse em vigor e fosse aplicável a movimentos.
- **ADR-0049:** o cabeçalho diz «Fase 1 aceite e implementada» mas a secção continua intitulada «Decisão (proposta)» e «Verificação prevista (se aceite)».

#### Lote 13

Nenhuma. (Não abri `docs/decisions/`; as referências a ADR-0010, 0012, 0013, 0036 e 0050 vêm dos
comentários do código.)


---

## 8. Cobertura

### Lista de trabalho

A lista saiu da secção 6 do documento do dia 1, confirmada contra `git ls-tree -r origin/main`:
todos os ficheiros de `apps/api/src/modules/finance/`, `apps/api/src/shared/`, `apps/api/prisma/`
e `apps/api/test/` foram enumerados (423), e entrou num lote tudo o que não constava como «lido por
inteiro» no dia 1 e pertence à área. Acrescentaram-se `apps/api/src/platform/storage`,
`apps/api/src/platform/jobs` e os doze ADR em falta.

**Resultado: 352 de 352 ficheiros da lista de trabalho lidos por inteiro; nenhum ficou por ler.**
Cada subagente devolveu a lista do que leu por inteiro e do que não leu; os treze declararam o
lote completo. O lote 07 leu dezanove migrations pequenas com `cat -n` (saída completa) em vez da
ferramenta de leitura. A sessão principal não tem forma de provar a leitura integral para além
dessa declaração e da densidade dos achados por ficheiro.

A sessão principal leu ainda por inteiro `docs/operations/01-current-state.md` e o documento do
dia 1, e releu os trechos dos cinco achados que verificou.

### Fora da lista de trabalho (não lido nesta execução)

- **Ficheiros que o dia 1 declarou lidos por inteiro** (serviços e controllers de transações,
  cartões, contas, reembolsos, relatórios, câmbios, recorrências, faturas, orçamentos, dashboard,
  categorias, cartões de benefício, livro, todo o código de `fin/imports/` e `fin/transfers/`, e
  os utilitários de `shared/`): não foram relidos de forma sistemática. Vários foram reabertos
  por inteiro pelos subagentes para julgar os testes (por exemplo `transactions.service.ts`,
  `refunds.service.ts`, `ledger.service.ts`, `recurring.service.ts`), mas isso não foi o objetivo.
- **De outros dias:** em `apps/api/test/`, os testes de autenticação, acessos, tokens, OAuth,
  backup, CLI, manutenção, pessoas, convites, idioma da instância, `price-tracking` e
  `game-deals`; em `apps/api/prisma/`, as dez migrations e os três ficheiros `.prisma` fora de
  finanças (`instance_settings`, `credential_failures`, `api_readonly_sessions`,
  `household_roles_without_admin`, `instance_language`, `oauth_remote_mcp`, `mail_accounts`,
  `user_avatars`, `game_deals_free_offer_catalog`, `price_tracking_init`). Por isso as colunas de
  `core.prisma` que dependem dessas migrations (OAuth, `InstanceSettings`, `CredentialFailure`,
  campos de API em `Session`) não foram confrontadas com o SQL.
- **Frontend** (`apps/web`): só trechos pontuais abertos por subagentes (por exemplo
  `CalendarPage.tsx:706-727` em FIN-29 e `ExpenseForm.tsx:32-59` em FIN-93). Fica para o dia 3.
- **Restante `platform/`** (anexos, visibilidade, HTTP, auth): só o que os subagentes abriram
  para seguir caminhos.

### Não verificado

- O comportamento em execução de qualquer achado (nada foi executado).
- Todos os achados marcados «plausível» no próprio bloco; cada um diz o que falta seguir.
- Os achados médios e baixos não relidos pela sessão principal (todos exceto FIN-29 a FIN-32 e FIN-41).
- As afirmações do tipo «nenhum teste cobre X» assentam em pesquisa nos ficheiros de teste, não
  em execução com cobertura.
- Se o smoke de isolamento e os E2E cobrem parte das lacunas HTTP apontadas (dia 4).
- Continuam por verificar os pontos do dia 1 que dependem de execução ou de dados reais: FITID
  dos bancos usados (IMP-R04), 5000 linhas em 5 s (IMP-R03), `unpdf` com espaços (IMP-R11),
  linhas antigas com `transactions.billId` (FIN-01), escritas por MCP ou token de API (FIN-16, dia 2).

### Ficheiros da lista de trabalho

| Ficheiro | Lote | Estado |
| --- | --- | --- |
| `apps/api/prisma/core.prisma` | 07 | Lido por inteiro |
| `apps/api/prisma/finance.prisma` | 07 | Lido por inteiro |
| `apps/api/prisma/migrations/20260808161251_init/migration.sql` | 07 | Lido por inteiro |
| `apps/api/prisma/migrations/20260808161500_financial_invariants/migration.sql` | 07 | Lido por inteiro |
| `apps/api/prisma/migrations/20261105090000_account_owner/migration.sql` | 07 | Lido por inteiro |
| `apps/api/prisma/migrations/20261121090000_reporting_rates/migration.sql` | 07 | Lido por inteiro |
| `apps/api/prisma/migrations/20261121100000_exchange_rate_unique_with_rate/migration.sql` | 07 | Lido por inteiro |
| `apps/api/prisma/migrations/20261122120000_budget_lines_per_currency/migration.sql` | 07 | Lido por inteiro |
| `apps/api/prisma/migrations/20261122190145_investments_registry/migration.sql` | 01, 07 | Lido por inteiro |
| `apps/api/prisma/migrations/20261126110000_meal_benefit_cards/migration.sql` | 05, 07 | Lido por inteiro |
| `apps/api/prisma/migrations/20261126150000_contract_terms/migration.sql` | 03, 07 | Lido por inteiro |
| `apps/api/prisma/migrations/20261126180000_people_profiles/migration.sql` | 07 | Lido por inteiro |
| `apps/api/prisma/migrations/20261126200000_bill_payments/migration.sql` | 07 | Lido por inteiro |
| `apps/api/prisma/migrations/20261126210000_financial_calendar/migration.sql` | 02, 07 | Lido por inteiro |
| `apps/api/prisma/migrations/20261126230000_refund_links/migration.sql` | 07 | Lido por inteiro |
| `apps/api/prisma/migrations/20261126240000_access_control/migration.sql` | 07 | Lido por inteiro |
| `apps/api/prisma/migrations/20261126250000_card_credit_carry/migration.sql` | 07 | Lido por inteiro |
| `apps/api/prisma/migrations/20261126260000_bill_adjustments/migration.sql` | 03, 07 | Lido por inteiro |
| `apps/api/prisma/migrations/20261126270000_dismissed_charges/migration.sql` | 07 | Lido por inteiro |
| `apps/api/prisma/migrations/20261126280000_contract_price_versions/migration.sql` | 03, 07 | Lido por inteiro |
| `apps/api/prisma/migrations/20261126290000_imported_record_links/migration.sql` | 07 | Lido por inteiro |
| `apps/api/prisma/migrations/20261217100000_document_inbox/migration.sql` | 01, 07 | Lido por inteiro |
| `apps/api/prisma/migrations/20261219100000_benefit_load_validity/migration.sql` | 05, 07 | Lido por inteiro |
| `apps/api/prisma/migrations/20261219100000_import_line_refusal/migration.sql` | 07 | Lido por inteiro |
| `apps/api/prisma/migrations/20261219110000_statement_original_encoding/migration.sql` | 07 | Lido por inteiro |
| `apps/api/prisma/migrations/20261219120000_card_purchase_original_amount/migration.sql` | 07 | Lido por inteiro |
| `apps/api/prisma/migrations/20261219120000_contract_document_url/migration.sql` | 03, 07 | Lido por inteiro |
| `apps/api/prisma/migrations/20261219120000_inbox_review_answer/migration.sql` | 05, 07 | Lido por inteiro |
| `apps/api/prisma/migrations/20261219130000_bill_reading_kind/migration.sql` | 03, 07 | Lido por inteiro |
| `apps/api/prisma/migrations/20261222100000_benefit_top_up_links/migration.sql` | 05, 07 | Lido por inteiro |
| `apps/api/prisma/migrations/20261222171222_transfer_pairs/migration.sql` | 07 | Lido por inteiro |
| `apps/api/prisma/migrations/20261222200000_import_confirmation_state/migration.sql` | 07 | Lido por inteiro |
| `apps/api/prisma/migrations/20261223100000_recurring_billing_timing/migration.sql` | 07 | Lido por inteiro |
| `apps/api/prisma/migrations/20261223220000_multi_schema_split/migration.sql` | 07 | Lido por inteiro |
| `apps/api/prisma/schema.prisma` | 07 | Lido por inteiro |
| `apps/api/prisma/seed.ts` | 08 | Lido por inteiro |
| `apps/api/src/modules/finance/accounts/accounts.controller.ts` | 08 | Lido por inteiro |
| `apps/api/src/modules/finance/accounts/accounts.module.ts` | 08 | Lido por inteiro |
| `apps/api/src/modules/finance/accounts/accounts.service.spec.ts` | 08 | Lido por inteiro |
| `apps/api/src/modules/finance/benefit-cards/benefit-cards.controller.ts` | 05 | Lido por inteiro |
| `apps/api/src/modules/finance/benefit-cards/benefit-cards.module.ts` | 05 | Lido por inteiro |
| `apps/api/src/modules/finance/benefit-cards/benefit-cards.service.spec.ts` | 05 | Lido por inteiro |
| `apps/api/src/modules/finance/benefit-cards/benefit-expiry.spec.ts` | 05 | Lido por inteiro |
| `apps/api/src/modules/finance/benefit-cards/benefit-expiry.ts` | 05 | Lido por inteiro |
| `apps/api/src/modules/finance/benefit-cards/benefit-top-up-matching.spec.ts` | 05 | Lido por inteiro |
| `apps/api/src/modules/finance/benefit-cards/benefit-top-up-matching.ts` | 05 | Lido por inteiro |
| `apps/api/src/modules/finance/bills/bill-texts.spec.ts` | 03 | Lido por inteiro |
| `apps/api/src/modules/finance/bills/bills.controller.spec.ts` | 03 | Lido por inteiro |
| `apps/api/src/modules/finance/bills/bills.controller.ts` | 03 | Lido por inteiro |
| `apps/api/src/modules/finance/bills/bills.module.ts` | 03 | Lido por inteiro |
| `apps/api/src/modules/finance/bills/bills.variance.spec.ts` | 03 | Lido por inteiro |
| `apps/api/src/modules/finance/bills/consumption-series.spec.ts` | 03 | Lido por inteiro |
| `apps/api/src/modules/finance/bills/consumption-series.ts` | 03 | Lido por inteiro |
| `apps/api/src/modules/finance/budgets/budgets.controller.ts` | 08 | Lido por inteiro |
| `apps/api/src/modules/finance/budgets/budgets.levels.spec.ts` | 08 | Lido por inteiro |
| `apps/api/src/modules/finance/budgets/budgets.module.ts` | 08 | Lido por inteiro |
| `apps/api/src/modules/finance/budgets/budgets.paging.spec.ts` | 08 | Lido por inteiro |
| `apps/api/src/modules/finance/calendar/calendar.controller.ts` | 02 | Lido por inteiro |
| `apps/api/src/modules/finance/calendar/calendar.module.ts` | 02 | Lido por inteiro |
| `apps/api/src/modules/finance/calendar/calendar.service.ts` | 02 | Lido por inteiro |
| `apps/api/src/modules/finance/calendar/calendar.spec.ts` | 02 | Lido por inteiro |
| `apps/api/src/modules/finance/calendar/events.ts` | 02 | Lido por inteiro |
| `apps/api/src/modules/finance/calendar/fiscal-catalogue.spec.ts` | 02 | Lido por inteiro |
| `apps/api/src/modules/finance/calendar/fiscal-catalogue.ts` | 02 | Lido por inteiro |
| `apps/api/src/modules/finance/calendar/occurrences.ts` | 02 | Lido por inteiro |
| `apps/api/src/modules/finance/cards/cards.controller.ts` | 08 | Lido por inteiro |
| `apps/api/src/modules/finance/cards/cards.create.spec.ts` | 08 | Lido por inteiro |
| `apps/api/src/modules/finance/cards/cards.list.spec.ts` | 08 | Lido por inteiro |
| `apps/api/src/modules/finance/cards/cards.management.spec.ts` | 08 | Lido por inteiro |
| `apps/api/src/modules/finance/cards/cards.module.ts` | 08 | Lido por inteiro |
| `apps/api/src/modules/finance/cards/statement-math.spec.ts` | 08 | Lido por inteiro |
| `apps/api/src/modules/finance/cards/statement-status.spec.ts` | 08 | Lido por inteiro |
| `apps/api/src/modules/finance/categories/categories-order.spec.ts` | 08 | Lido por inteiro |
| `apps/api/src/modules/finance/categories/categories.module.ts` | 08 | Lido por inteiro |
| `apps/api/src/modules/finance/categorization/categorization.controller.ts` | 01 | Lido por inteiro |
| `apps/api/src/modules/finance/categorization/categorization.module.ts` | 01 | Lido por inteiro |
| `apps/api/src/modules/finance/categorization/categorization.service.spec.ts` | 01 | Lido por inteiro |
| `apps/api/src/modules/finance/categorization/categorization.service.ts` | 01 | Lido por inteiro |
| `apps/api/src/modules/finance/categorization/rule-matcher.spec.ts` | 01 | Lido por inteiro |
| `apps/api/src/modules/finance/categorization/rule-matcher.ts` | 01 | Lido por inteiro |
| `apps/api/src/modules/finance/contracts/allocations.spec.ts` | 03 | Lido por inteiro |
| `apps/api/src/modules/finance/contracts/auto-resolution.spec.ts` | 03 | Lido por inteiro |
| `apps/api/src/modules/finance/contracts/bill-adjustments.service.spec.ts` | 03 | Lido por inteiro |
| `apps/api/src/modules/finance/contracts/bill-settlement.spec.ts` | 03 | Lido por inteiro |
| `apps/api/src/modules/finance/contracts/contract-audit.service.ts` | 03 | Lido por inteiro |
| `apps/api/src/modules/finance/contracts/contract-display.spec.ts` | 03 | Lido por inteiro |
| `apps/api/src/modules/finance/contracts/contract-terms.spec.ts` | 03 | Lido por inteiro |
| `apps/api/src/modules/finance/contracts/contract-terms.ts` | 03 | Lido por inteiro |
| `apps/api/src/modules/finance/contracts/contract-texts.spec.ts` | 03 | Lido por inteiro |
| `apps/api/src/modules/finance/contracts/contracts.controller.ts` | 03 | Lido por inteiro |
| `apps/api/src/modules/finance/contracts/contracts.module.ts` | 03 | Lido por inteiro |
| `apps/api/src/modules/finance/contracts/contracts.service.spec.ts` | 03 | Lido por inteiro |
| `apps/api/src/modules/finance/contracts/contracts.service.ts` | 03 | Lido por inteiro |
| `apps/api/src/modules/finance/contracts/debit-alerts.spec.ts` | 03 | Lido por inteiro |
| `apps/api/src/modules/finance/contracts/document-url.spec.ts` | 03 | Lido por inteiro |
| `apps/api/src/modules/finance/contracts/lock-in.spec.ts` | 03 | Lido por inteiro |
| `apps/api/src/modules/finance/contracts/lock-in.ts` | 03 | Lido por inteiro |
| `apps/api/src/modules/finance/contracts/three-level-audit.spec.ts` | 03 | Lido por inteiro |
| `apps/api/src/modules/finance/contracts/three-level-audit.ts` | 03 | Lido por inteiro |
| `apps/api/src/modules/finance/dashboard/dashboard.module.ts` | 08 | Lido por inteiro |
| `apps/api/src/modules/finance/documents/document-inbox-review.spec.ts` | 01 | Lido por inteiro |
| `apps/api/src/modules/finance/documents/document-inbox.controller.ts` | 01 | Lido por inteiro |
| `apps/api/src/modules/finance/documents/document-inbox.module.ts` | 01 | Lido por inteiro |
| `apps/api/src/modules/finance/documents/document-inbox.service.spec.ts` | 01 | Lido por inteiro |
| `apps/api/src/modules/finance/documents/document-inbox.service.ts` | 01 | Lido por inteiro |
| `apps/api/src/modules/finance/documents/qr-fiscal.spec.ts` | 01 | Lido por inteiro |
| `apps/api/src/modules/finance/documents/qr-fiscal.ts` | 01 | Lido por inteiro |
| `apps/api/src/modules/finance/exchange-rates/exchange-rates.controller.ts` | 08 | Lido por inteiro |
| `apps/api/src/modules/finance/exchange-rates/exchange-rates.module.ts` | 08 | Lido por inteiro |
| `apps/api/src/modules/finance/exchange-rates/exchange-rates.paging.spec.ts` | 08 | Lido por inteiro |
| `apps/api/src/modules/finance/exchange-rates/rate-policy.spec.ts` | 08 | Lido por inteiro |
| `apps/api/src/modules/finance/exchange-rates/rate-policy.ts` | 08 | Lido por inteiro |
| `apps/api/src/modules/finance/imports/brazil-banks.spec.ts` | 12 | Lido por inteiro |
| `apps/api/src/modules/finance/imports/brazil-csv.spec.ts` | 12 | Lido por inteiro |
| `apps/api/src/modules/finance/imports/card-lines.spec.ts` | 12 | Lido por inteiro |
| `apps/api/src/modules/finance/imports/csv-parser.spec.ts` | 12 | Lido por inteiro |
| `apps/api/src/modules/finance/imports/duplicate-rule.spec.ts` | 12 | Lido por inteiro |
| `apps/api/src/modules/finance/imports/import-card-payments.spec.ts` | 12 | Lido por inteiro |
| `apps/api/src/modules/finance/imports/import-page-query.spec.ts` | 12 | Lido por inteiro |
| `apps/api/src/modules/finance/imports/import-preview.destinations.spec.ts` | 12 | Lido por inteiro |
| `apps/api/src/modules/finance/imports/imports-brazil.spec.ts` | 12 | Lido por inteiro |
| `apps/api/src/modules/finance/imports/imports-confirm-background.spec.ts` | 12 | Lido por inteiro |
| `apps/api/src/modules/finance/imports/imports-controller-confirm.spec.ts` | 12 | Lido por inteiro |
| `apps/api/src/modules/finance/imports/imports-deduplication-exact.spec.ts` | 12 | Lido por inteiro |
| `apps/api/src/modules/finance/imports/imports-file-readers.spec.ts` | 12 | Lido por inteiro |
| `apps/api/src/modules/finance/imports/imports-link.spec.ts` | 12 | Lido por inteiro |
| `apps/api/src/modules/finance/imports/imports-orphan-blob.spec.ts` | 12 | Lido por inteiro |
| `apps/api/src/modules/finance/imports/imports-reimport.spec.ts` | 12 | Lido por inteiro |
| `apps/api/src/modules/finance/imports/imports.module.ts` | 12 | Lido por inteiro |
| `apps/api/src/modules/finance/imports/millennium-bcp.spec.ts` | 12 | Lido por inteiro |
| `apps/api/src/modules/finance/imports/ofx-reader.spec.ts` | 12 | Lido por inteiro |
| `apps/api/src/modules/finance/imports/reason.spec.ts` | 12 | Lido por inteiro |
| `apps/api/src/modules/finance/imports/reconciliation.spec.ts` | 12 | Lido por inteiro |
| `apps/api/src/modules/finance/imports/statement-reader.spec.ts` | 12 | Lido por inteiro |
| `apps/api/src/modules/finance/imports/statement-rows.spec.ts` | 12 | Lido por inteiro |
| `apps/api/src/modules/finance/inbox/divergence-context.isolation.spec.ts` | 05 | Lido por inteiro |
| `apps/api/src/modules/finance/inbox/divergence-context.spec.ts` | 05 | Lido por inteiro |
| `apps/api/src/modules/finance/inbox/divergence-context.ts` | 05 | Lido por inteiro |
| `apps/api/src/modules/finance/inbox/inbox.controller.ts` | 05 | Lido por inteiro |
| `apps/api/src/modules/finance/inbox/inbox.module.ts` | 05 | Lido por inteiro |
| `apps/api/src/modules/finance/inbox/moved-texts-inbox.spec.ts` | 05 | Lido por inteiro |
| `apps/api/src/modules/finance/inbox/subject-scope.ts` | 05 | Lido por inteiro |
| `apps/api/src/modules/finance/investments/asset-rules.spec.ts` | 01 | Lido por inteiro |
| `apps/api/src/modules/finance/investments/asset-rules.ts` | 01 | Lido por inteiro |
| `apps/api/src/modules/finance/investments/assets.service.ts` | 01 | Lido por inteiro |
| `apps/api/src/modules/finance/investments/investments.controller.ts` | 01 | Lido por inteiro |
| `apps/api/src/modules/finance/investments/investments.module.ts` | 01 | Lido por inteiro |
| `apps/api/src/modules/finance/investments/portfolios.service.ts` | 01 | Lido por inteiro |
| `apps/api/src/modules/finance/ledger/ledger.archived.spec.ts` | 08 | Lido por inteiro |
| `apps/api/src/modules/finance/ledger/ledger.module.ts` | 08 | Lido por inteiro |
| `apps/api/src/modules/finance/providers/changed-provider-fields.spec.ts` | 01 | Lido por inteiro |
| `apps/api/src/modules/finance/providers/providers.controller.ts` | 01 | Lido por inteiro |
| `apps/api/src/modules/finance/providers/providers.module.ts` | 01 | Lido por inteiro |
| `apps/api/src/modules/finance/providers/providers.service.spec.ts` | 01 | Lido por inteiro |
| `apps/api/src/modules/finance/providers/providers.service.ts` | 01 | Lido por inteiro |
| `apps/api/src/modules/finance/recurring/cancel-timing.spec.ts` | 09 | Lido por inteiro |
| `apps/api/src/modules/finance/recurring/charge-alerts.spec.ts` | 09 | Lido por inteiro |
| `apps/api/src/modules/finance/recurring/commitments.spec.ts` | 09 | Lido por inteiro |
| `apps/api/src/modules/finance/recurring/due-dates.spec.ts` | 09 | Lido por inteiro |
| `apps/api/src/modules/finance/recurring/end-plan.spec.ts` | 09 | Lido por inteiro |
| `apps/api/src/modules/finance/recurring/match-charge.spec.ts` | 09 | Lido por inteiro |
| `apps/api/src/modules/finance/recurring/recurring-contract-term.spec.ts` | 09 | Lido por inteiro |
| `apps/api/src/modules/finance/recurring/recurring-update.spec.ts` | 09 | Lido por inteiro |
| `apps/api/src/modules/finance/recurring/recurring.controller.spec.ts` | 09 | Lido por inteiro |
| `apps/api/src/modules/finance/recurring/recurring.module.ts` | 09 | Lido por inteiro |
| `apps/api/src/modules/finance/refunds/refund-amounts.spec.ts` | 09 | Lido por inteiro |
| `apps/api/src/modules/finance/refunds/refund-effects.spec.ts` | 09 | Lido por inteiro |
| `apps/api/src/modules/finance/refunds/refund-guards.spec.ts` | 09 | Lido por inteiro |
| `apps/api/src/modules/finance/refunds/refund-reads.ts` | 09 | Lido por inteiro |
| `apps/api/src/modules/finance/refunds/refunds-candidates.spec.ts` | 09 | Lido por inteiro |
| `apps/api/src/modules/finance/refunds/refunds.controller.ts` | 09 | Lido por inteiro |
| `apps/api/src/modules/finance/refunds/refunds.module.ts` | 09 | Lido por inteiro |
| `apps/api/src/modules/finance/reports/acceptance-month.spec.ts` | 02 | Lido por inteiro |
| `apps/api/src/modules/finance/reports/annual-report.spec.ts` | 02 | Lido por inteiro |
| `apps/api/src/modules/finance/reports/annual-report.ts` | 02 | Lido por inteiro |
| `apps/api/src/modules/finance/reports/balances.spec.ts` | 02 | Lido por inteiro |
| `apps/api/src/modules/finance/reports/conversion-policy.spec.ts` | 02 | Lido por inteiro |
| `apps/api/src/modules/finance/reports/export-csv.spec.ts` | 02 | Lido por inteiro |
| `apps/api/src/modules/finance/reports/export-csv.ts` | 02 | Lido por inteiro |
| `apps/api/src/modules/finance/reports/reports.controller.ts` | 02 | Lido por inteiro |
| `apps/api/src/modules/finance/reports/reports.module.ts` | 02 | Lido por inteiro |
| `apps/api/src/modules/finance/reports/reports.spec.ts` | 02 | Lido por inteiro |
| `apps/api/src/modules/finance/transactions/idempotency.spec.ts` | 09 | Lido por inteiro |
| `apps/api/src/modules/finance/transactions/installment-purchase.spec.ts` | 09 | Lido por inteiro |
| `apps/api/src/modules/finance/transactions/prisma-client-fresh.spec.ts` | 09 | Lido por inteiro |
| `apps/api/src/modules/finance/transactions/recategorize.spec.ts` | 09 | Lido por inteiro |
| `apps/api/src/modules/finance/transactions/transaction-validation.spec.ts` | 09 | Lido por inteiro |
| `apps/api/src/modules/finance/transactions/transactions-owner-filter.spec.ts` | 09 | Lido por inteiro |
| `apps/api/src/modules/finance/transactions/transactions.dto.spec.ts` | 09 | Lido por inteiro |
| `apps/api/src/modules/finance/transactions/transactions.module.ts` | 09 | Lido por inteiro |
| `apps/api/src/modules/finance/transactions/transfer-exchange-rate.spec.ts` | 09 | Lido por inteiro |
| `apps/api/src/modules/finance/transfers/transfer-pairing.service.spec.ts` | 11 | Lido por inteiro |
| `apps/api/src/modules/finance/transfers/transfer-pairing.spec.ts` | 11 | Lido por inteiro |
| `apps/api/src/modules/finance/transfers/transfers.module.ts` | 11 | Lido por inteiro |
| `apps/api/src/platform/jobs/in-memory-job-queue.ts` | 12 | Lido por inteiro |
| `apps/api/src/platform/jobs/job-queue.spec.ts` | 12 | Lido por inteiro |
| `apps/api/src/platform/jobs/retry-policy.spec.ts` | 12 | Lido por inteiro |
| `apps/api/src/platform/jobs/retry-policy.ts` | 12 | Lido por inteiro |
| `apps/api/src/platform/storage/filesystem-storage.spec.ts` | 12 | Lido por inteiro |
| `apps/api/src/platform/storage/filesystem-storage.ts` | 12 | Lido por inteiro |
| `apps/api/src/platform/storage/orphan-collection-scheduler.spec.ts` | 12 | Lido por inteiro |
| `apps/api/src/platform/storage/orphan-collection-scheduler.ts` | 12 | Lido por inteiro |
| `apps/api/src/platform/storage/orphan-collection.module.ts` | 12 | Lido por inteiro |
| `apps/api/src/platform/storage/orphan-collector.spec.ts` | 12 | Lido por inteiro |
| `apps/api/src/platform/storage/orphan-collector.ts` | 12 | Lido por inteiro |
| `apps/api/src/platform/storage/orphan-files.spec.ts` | 12 | Lido por inteiro |
| `apps/api/src/platform/storage/orphan-files.ts` | 12 | Lido por inteiro |
| `apps/api/src/platform/storage/storage.module.ts` | 12 | Lido por inteiro |
| `apps/api/src/platform/storage/storage.port.ts` | 12 | Lido por inteiro |
| `apps/api/src/shared/cursor-page.spec.ts` | 08 | Lido por inteiro |
| `apps/api/src/shared/dates.spec.ts` | 08 | Lido por inteiro |
| `apps/api/src/shared/error-catalog.ts` | 01 | Lido por inteiro |
| `apps/api/src/shared/hash.spec.ts` | 01 | Lido por inteiro |
| `apps/api/src/shared/hash.ts` | 01 | Lido por inteiro |
| `apps/api/src/shared/id.ts` | 01 | Lido por inteiro |
| `apps/api/src/shared/idempotent-write.spec.ts` | 08 | Lido por inteiro |
| `apps/api/src/shared/ledger.spec.ts` | 08 | Lido por inteiro |
| `apps/api/src/shared/like.ts` | 01 | Lido por inteiro |
| `apps/api/src/shared/log-failure.spec.ts` | 01 | Lido por inteiro |
| `apps/api/src/shared/log-failure.ts` | 01 | Lido por inteiro |
| `apps/api/src/shared/money-input.spec.ts` | 08 | Lido por inteiro |
| `apps/api/src/shared/money.spec.ts` | 08 | Lido por inteiro |
| `apps/api/src/shared/page-query.dto.ts` | 01 | Lido por inteiro |
| `apps/api/src/shared/today.spec.ts` | 08 | Lido por inteiro |
| `apps/api/test/cross/error-catalog.spec.ts` | 11 | Lido por inteiro |
| `apps/api/test/cross/input-validation.spec.ts` | 11 | Lido por inteiro |
| `apps/api/test/cross/moved-texts-benefit-cards.spec.ts` | 05 | Lido por inteiro |
| `apps/api/test/cross/quiescence.spec.ts` | 11 | Lido por inteiro |
| `apps/api/test/cross/user-text-codes.spec.ts` | 11 | Lido por inteiro |
| `apps/api/test/integration/account-card-management.itest.ts` | 06 | Lido por inteiro |
| `apps/api/test/integration/accounts-current-balance.itest.ts` | 10 | Lido por inteiro |
| `apps/api/test/integration/attachments-http.itest.ts` | 09 | Lido por inteiro |
| `apps/api/test/integration/audit-round2.itest.ts` | 11 | Lido por inteiro |
| `apps/api/test/integration/audit-trail.itest.ts` | 11 | Lido por inteiro |
| `apps/api/test/integration/benefit-card-validity.itest.ts` | 06 | Lido por inteiro |
| `apps/api/test/integration/benefit-cards.itest.ts` | 06 | Lido por inteiro |
| `apps/api/test/integration/benefit-family.itest.ts` | 06 | Lido por inteiro |
| `apps/api/test/integration/benefit-report-volume.itest.ts` | 06 | Lido por inteiro |
| `apps/api/test/integration/benefit-rules.itest.ts` | 06 | Lido por inteiro |
| `apps/api/test/integration/bill-without-contract-payment.itest.ts` | 04 | Lido por inteiro |
| `apps/api/test/integration/bills-consumption.itest.ts` | 04 | Lido por inteiro |
| `apps/api/test/integration/bills-history-variance.itest.ts` | 04 | Lido por inteiro |
| `apps/api/test/integration/bills-list-pagination.itest.ts` | 04 | Lido por inteiro |
| `apps/api/test/integration/bills-variance-lines.itest.ts` | 04 | Lido por inteiro |
| `apps/api/test/integration/budgets.itest.ts` | 10 | Lido por inteiro |
| `apps/api/test/integration/calendar.itest.ts` | 02 | Lido por inteiro |
| `apps/api/test/integration/card-foreign-purchase.itest.ts` | 06 | Lido por inteiro |
| `apps/api/test/integration/card-payment-bank-expense.itest.ts` | 06 | Lido por inteiro |
| `apps/api/test/integration/card-statement-status.itest.ts` | 06 | Lido por inteiro |
| `apps/api/test/integration/card-statements.itest.ts` | 06 | Lido por inteiro |
| `apps/api/test/integration/cards-unassigned-pagination.itest.ts` | 06 | Lido por inteiro |
| `apps/api/test/integration/charge-lifecycle.itest.ts` | 04 | Lido por inteiro |
| `apps/api/test/integration/charge-settlement.itest.ts` | 04 | Lido por inteiro |
| `apps/api/test/integration/commitment-coherence.itest.ts` | 04 | Lido por inteiro |
| `apps/api/test/integration/concurrency.itest.ts` | 10 | Lido por inteiro |
| `apps/api/test/integration/contract-document-url.itest.ts` | 04 | Lido por inteiro |
| `apps/api/test/integration/contracts-audit.itest.ts` | 04 | Lido por inteiro |
| `apps/api/test/integration/contracts-invites-paging.itest.ts` | 04 | Lido por inteiro |
| `apps/api/test/integration/contracts-sweep-batches.itest.ts` | 04 | Lido por inteiro |
| `apps/api/test/integration/dashboard-balance-trend.itest.ts` | 10 | Lido por inteiro |
| `apps/api/test/integration/dashboard-reports-bills.itest.ts` | 10 | Lido por inteiro |
| `apps/api/test/integration/dashboard-scope.itest.ts` | 10 | Lido por inteiro |
| `apps/api/test/integration/database-guard.spec.ts` | 11 | Lido por inteiro |
| `apps/api/test/integration/database-guard.ts` | 11 | Lido por inteiro |
| `apps/api/test/integration/decisions-c11-d15.itest.ts` | 10 | Lido por inteiro |
| `apps/api/test/integration/decisions-d13-d17.itest.ts` | 10 | Lido por inteiro |
| `apps/api/test/integration/decorator-helpers.setup.ts` | 11 | Lido por inteiro |
| `apps/api/test/integration/document-inbox.itest.ts` | 01 | Lido por inteiro |
| `apps/api/test/integration/fee-by-person.itest.ts` | 04 | Lido por inteiro |
| `apps/api/test/integration/global-visibility.itest.ts` | 10 | Lido por inteiro |
| `apps/api/test/integration/helpers.ts` | 11 | Lido por inteiro |
| `apps/api/test/integration/household-today.itest.ts` | 02 | Lido por inteiro |
| `apps/api/test/integration/http/app.ts` | 11 | Lido por inteiro |
| `apps/api/test/integration/http/benefits-bills-calendar-http.itest.ts` | 06 | Lido por inteiro |
| `apps/api/test/integration/http/contracts-lock-in-http.itest.ts` | 04 | Lido por inteiro |
| `apps/api/test/integration/http/contracts-recurring-misc-http.itest.ts` | 04 | Lido por inteiro |
| `apps/api/test/integration/http/document-inbox-http.itest.ts` | 01 | Lido por inteiro |
| `apps/api/test/integration/http/financial-http.itest.ts` | 11 | Lido por inteiro |
| `apps/api/test/integration/http/imports-problems-http.itest.ts` | 13 | Lido por inteiro |
| `apps/api/test/integration/http/inbox-answer-http.itest.ts` | 05 | Lido por inteiro |
| `apps/api/test/integration/http/inbox-answer-rules-http.itest.ts` | 05 | Lido por inteiro |
| `apps/api/test/integration/http/investments-access-reports-http.itest.ts` | 01 | Lido por inteiro |
| `apps/api/test/integration/http/remaining-routes-http.itest.ts` | 11 | Lido por inteiro |
| `apps/api/test/integration/http/transfers-refunds-http.itest.ts` | 11 | Lido por inteiro |
| `apps/api/test/integration/http/write-isolation-http.itest.ts` | 09 | Lido por inteiro |
| `apps/api/test/integration/idempotency-concurrent.itest.ts` | 10 | Lido por inteiro |
| `apps/api/test/integration/import-archived.itest.ts` | 13 | Lido por inteiro |
| `apps/api/test/integration/import-atomic-confirmation.itest.ts` | 13 | Lido por inteiro |
| `apps/api/test/integration/import-background-confirmation.itest.ts` | 13 | Lido por inteiro |
| `apps/api/test/integration/import-card-description.itest.ts` | 13 | Lido por inteiro |
| `apps/api/test/integration/import-concurrent-payment.itest.ts` | 13 | Lido por inteiro |
| `apps/api/test/integration/import-declarations.itest.ts` | 13 | Lido por inteiro |
| `apps/api/test/integration/import-duplicates.itest.ts` | 13 | Lido por inteiro |
| `apps/api/test/integration/import-encoding-and-description.itest.ts` | 13 | Lido por inteiro |
| `apps/api/test/integration/import-household-isolation.itest.ts` | 13 | Lido por inteiro |
| `apps/api/test/integration/import-integrity.itest.ts` | 13 | Lido por inteiro |
| `apps/api/test/integration/import-line-refusal.itest.ts` | 13 | Lido por inteiro |
| `apps/api/test/integration/import-locks.itest.ts` | 13 | Lido por inteiro |
| `apps/api/test/integration/import-manual-link.itest.ts` | 13 | Lido por inteiro |
| `apps/api/test/integration/import-ofx.itest.ts` | 13 | Lido por inteiro |
| `apps/api/test/integration/import-original-bytes.itest.ts` | 13 | Lido por inteiro |
| `apps/api/test/integration/import-outcomes.itest.ts` | 13 | Lido por inteiro |
| `apps/api/test/integration/import-pairing-limit.itest.ts` | 13 | Lido por inteiro |
| `apps/api/test/integration/import-pdf.itest.ts` | 13 | Lido por inteiro |
| `apps/api/test/integration/import-preview.itest.ts` | 13 | Lido por inteiro |
| `apps/api/test/integration/import-quote-compat.itest.ts` | 13 | Lido por inteiro |
| `apps/api/test/integration/import-reader.itest.ts` | 13 | Lido por inteiro |
| `apps/api/test/integration/import-safety-net.itest.ts` | 13 | Lido por inteiro |
| `apps/api/test/integration/imports-pagination.itest.ts` | 13 | Lido por inteiro |
| `apps/api/test/integration/inbox-answer.itest.ts` | 05 | Lido por inteiro |
| `apps/api/test/integration/inbox-divergence-context.itest.ts` | 05 | Lido por inteiro |
| `apps/api/test/integration/inbox-subject-scope.itest.ts` | 05 | Lido por inteiro |
| `apps/api/test/integration/inbox-uncategorized-pagination.itest.ts` | 05 | Lido por inteiro |
| `apps/api/test/integration/input-validation.itest.ts` | 11 | Lido por inteiro |
| `apps/api/test/integration/installment-purchase-concurrency.itest.ts` | 10 | Lido por inteiro |
| `apps/api/test/integration/installment-purchase-recalc.itest.ts` | 10 | Lido por inteiro |
| `apps/api/test/integration/investments-registry.itest.ts` | 01 | Lido por inteiro |
| `apps/api/test/integration/ledger-safety-net.itest.ts` | 10 | Lido por inteiro |
| `apps/api/test/integration/list-cursor.itest.ts` | 10 | Lido por inteiro |
| `apps/api/test/integration/migration-replay.ts` | 11 | Lido por inteiro |
| `apps/api/test/integration/opening-balance-merchant.itest.ts` | 10 | Lido por inteiro |
| `apps/api/test/integration/orphan-collection.itest.ts` | 13 | Lido por inteiro |
| `apps/api/test/integration/orphan-collector-audit.itest.ts` | 13 | Lido por inteiro |
| `apps/api/test/integration/orphan-scheduler.itest.ts` | 13 | Lido por inteiro |
| `apps/api/test/integration/pagination-charges-inbox.itest.ts` | 05 | Lido por inteiro |
| `apps/api/test/integration/prf-003-installment-load.itest.ts` | 10 | Lido por inteiro |
| `apps/api/test/integration/provider-history.itest.ts` | 01 | Lido por inteiro |
| `apps/api/test/integration/provider-names.itest.ts` | 01 | Lido por inteiro |
| `apps/api/test/integration/recurring-audit.itest.ts` | 04 | Lido por inteiro |
| `apps/api/test/integration/recurring-end-date.itest.ts` | 04 | Lido por inteiro |
| `apps/api/test/integration/refunds-contracts.itest.ts` | 04 | Lido por inteiro |
| `apps/api/test/integration/refunds.itest.ts` | 10 | Lido por inteiro |
| `apps/api/test/integration/refusal-text.ts` | 11 | Lido por inteiro |
| `apps/api/test/integration/review-findings.itest.ts` | 11 | Lido por inteiro |
| `apps/api/test/integration/review-round2.itest.ts` | 11 | Lido por inteiro |
| `apps/api/test/integration/seed-demo.itest.ts` | 08 | Lido por inteiro |
| `apps/api/test/integration/settlement-races.itest.ts` | 04 | Lido por inteiro |
| `apps/api/test/integration/transaction-correction.itest.ts` | 10 | Lido por inteiro |
| `apps/api/test/integration/transfer-rows.itest.ts` | 11 | Lido por inteiro |
| `apps/api/test/integration/transfer-unpair.itest.ts` | 11 | Lido por inteiro |
| `docs/decisions/ADR-0010-filesystem-storage-adapter.md` | 12 | Lido por inteiro |
| `docs/decisions/ADR-0011-postgres-outbox-worker.md` | 12 | Lido por inteiro |
| `docs/decisions/ADR-0012-uuidv7-identifiers.md` | 01 | Lido por inteiro |
| `docs/decisions/ADR-0015-investments-brazil-ledger-integration.md` | 01 | Lido por inteiro |
| `docs/decisions/ADR-0017-meal-benefit-cards.md` | 05 | Lido por inteiro |
| `docs/decisions/ADR-0023-contract-prices-and-informative-items.md` | 03 | Lido por inteiro |
| `docs/decisions/ADR-0024-commitments-fees-and-provenance.md` | 03 | Lido por inteiro |
| `docs/decisions/ADR-0032-ordem-de-bloqueios-recuperacao-e-acesso.md` | 12 | Lido por inteiro |
| `docs/decisions/ADR-0036-textos-e-codigos-de-erro.md` | 01 | Lido por inteiro |
| `docs/decisions/ADR-0039-validade-saldo-cartoes-alimentacao.md` | 05 | Lido por inteiro |
| `docs/decisions/ADR-0047-compra-cartao-moeda-estrangeira.md` | 06 | Lido por inteiro |
| `docs/decisions/ADR-0049-desemparelhamento-reversivel-e-proveniencia.md` | 12 | Lido por inteiro |
