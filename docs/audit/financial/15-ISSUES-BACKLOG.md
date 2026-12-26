# 15 — Catálogo de issues

Fonte central das issues desta auditoria. Referência: `origin/main` em `0f8d6547`.

## Convenções

- Caminhos de backend relativos a `apps/api/` (por exemplo `src/modules/finance/…`); os de frontend
  começam por `apps/web/`.
- **Evidência**: `EXECUÇÃO` = confirmado por execução nesta auditoria (ver
  [06](06-FINANCIAL-INTEGRITY-REVIEW.md), secção 8, e [12](12-TEST-COVERAGE-REVIEW.md));
  `ESTÁTICA` = confirmado por análise estática; `RISCO` = risco potencial;
  `VALIDAR` = necessita validação funcional.
- **Esforço** relativo: S (horas), M (um a dois dias), L (vários dias).
- As issues P1 e P2 têm todos os campos por extenso. As P3 e P4 têm os mesmos campos em forma
  compacta: «Atual → esperado» junta comportamento atual, esperado e causa raiz; «Impacto» junta
  impacto técnico, financeiro e risco de regressão da correção.
- Nenhuma issue é P0.

## Resumo

| Severidade | Quantidade | Issues |
| --- | --- | --- |
| P0 | 0 | — |
| P1 | 3 | FIN-001, FIN-002, FIN-046 |
| P2 | 10 | FIN-003 a FIN-008, FIN-047 a FIN-050 |
| P3 | 30 | FIN-009 a FIN-029, FIN-051 a FIN-059 |
| P4 | 17 | FIN-030 a FIN-045, FIN-060 |
| **Total** | **60** | |

## Estado das correções

O catálogo descreve o código em `0f8d6547`. Esta tabela regista o que mudou depois, e só isso.
Estado em 26/12/2026: as 60 issues foram tratadas. As dos PR #690 e #691 já estão na `main`; as do
PR #695 estão por integrar. «Corrigida em parte» indica o que falta.

| Issue | Estado | Onde | O que ficou por fazer |
| --- | --- | --- | --- |
| FIN-001 | Integrada na `main` | PR #690 | O responsável, as etiquetas e os anexos do movimento original não passam para o corrigido |
| FIN-002 | Integrada na `main` | PR #690 | O mês da primeira fatura não é comparado na repetição |
| FIN-003 | Integrada na `main` | PR #691 | — |
| FIN-004 | Integrada na `main` | PR #691 | Fornecedor, contrato e moeda não se alteram: anula-se e regista-se de novo |
| FIN-005 | Integrada na `main` | PR #691 | A moeda da linha não é comparada com a da conta na base; linhas antigas não verificadas |
| FIN-006 | Integrada na `main` | PR #691 | — |
| FIN-007 | Integrada na `main` | PR #691 | Só compara com despesas da mesma conta ou cartão, do mesmo valor, até 3 dias |
| FIN-008 | Integrada na `main` | PR #691 | — |
| FIN-009 | Corrigida | PR #695 | As rotas protegidas por estado não exigem chave |
| FIN-010 | Corrigida | PR #695 | As categorias de topo continuam por moeda original |
| FIN-011 | Corrigida | PR #695 | A página dos cartões de benefícios ainda inclui movimentos futuros no saldo |
| FIN-012 | Corrigida | PR #695 | — |
| FIN-013 | Corrigida | PR #695 | — |
| FIN-014 | Corrigida em parte | PR #695 | Cobranças semanais com identificador constante continuam dadas como duplicadas; mudar isso enfraquecia a deteção de reimportações |
| FIN-015 | Corrigida | PR #695 | — |
| FIN-016 | Corrigida em parte | PR #695 | Sem limite à descompressão do PDF nem formato de um banco real |
| FIN-017 | Corrigida | PR #695 | — |
| FIN-018 | Corrigida | PR #695 | — |
| FIN-019 | Corrigida | PR #695 | — |
| FIN-020 | Corrigida | PR #695 | — |
| FIN-021 | Corrigida | PR #695 | Sem valores antes/depois em eventos de calendário, investimentos, anexos, caixa de entrada e acertos de fatura; nenhum ecrã os mostra |
| FIN-022 | Corrigida | PR #695 | A atualização pára se houver categorias principais com o mesmo nome |
| FIN-023 | Corrigida | PR #695 | Outros módulos (fornecedores, investimentos) ainda devolvem a linha gravada |
| FIN-024 | Corrigida | PR #695 | As contas existentes não são verificadas |
| FIN-025 | Corrigida | PR #695 | Só para linhas novas ou alteradas (`NOT VALID`) |
| FIN-026 | Corrigida | PR #695 | Um `.env` sem `NODE_ENV` deixa de arrancar |
| FIN-027 | Corrigida | PR #695 | Os valores `SCHEDULED` e `PAID` continuam na base, sem uso |
| FIN-028 | Corrigida | PR #695 | Cobertura tecla a tecla só no formulário de recorrências; matriz de idempotência não auditada rota a rota |
| FIN-029 | Corrigida | PR #695 | Nada foi medido; agregações de histórico inteiro e exportação inalteradas |
| FIN-030 | Corrigida em parte | PR #695 | Enumerações e tabelas sem uso (pedem migration) e código inativo por decisão (ADR-0050) |
| FIN-031 | Corrigida | PR #695 | — |
| FIN-032 | Corrigida | PR #695 | — |
| FIN-033 | Corrigida em parte | PR #695 | O invariante I13 diz que as migrations não correm no arranque e o `entrypoint` corre-as; falta decidir a redação |
| FIN-034 | Corrigida em parte | PR #695 | Só documentado: a API tem de correr numa única instância |
| FIN-035 | Corrigida | PR #695 | — |
| FIN-036 | Corrigida em parte | PR #695 | Um lote fecha como confirmado com linhas por tratar; não há prazo de retenção de lotes abandonados |
| FIN-037 | Corrigida | PR #695 | Um `status` desconhecido devolve lista vazia, sem 400 |
| FIN-038 | Corrigida em parte | PR #695 | A exportação é feita em memória e não inclui notas, etiquetas nem comerciante |
| FIN-039 | Corrigida | PR #695 | — |
| FIN-040 | Corrigida | PR #695 | — |
| FIN-041 | Corrigida | PR #695 | — |
| FIN-042 | Corrigida em parte | PR #695 | Falta o ecrã de detalhe da fatura |
| FIN-043 | Corrigida em parte | PR #695 | A comparação na API continua a devolver 0%; o ecrã já não mostra percentagem |
| FIN-044 | Corrigida | PR #695 | Valores já gravados e não reenviados não são verificados |
| FIN-045 | Corrigida | PR #695 | 4 avisos de lint |
| FIN-046 | Integrada na `main` | PR #690 | Sem `ErrorBoundary`: um erro de render noutro ecrã ainda derruba a aplicação |
| FIN-047 | Integrada na `main` | PR #691 | — |
| FIN-048 | Integrada na `main` | PR #691 | — |
| FIN-049 | Integrada na `main` | PR #691 | Todas as consultas ficam desatualizadas após qualquer escrita |
| FIN-050 | Corrigida | PR #695 | — |
| FIN-051 | Corrigida | PR #695 | — |
| FIN-052 | Corrigida | PR #695 | — |
| FIN-053 | Corrigida | PR #695 | — |
| FIN-054 | Corrigida | PR #695 | — |
| FIN-055 | Corrigida | PR #695 | As descrições das linhas de fatura continuam no código; são dados gravados |
| FIN-056 | Corrigida | PR #695 | — |
| FIN-057 | Corrigida | PR #695 | — |
| FIN-058 | Corrigida | PR #695 | O teste compara só respostas, não pedidos, com o relógio fixo; há campos declarados que nunca chegam com valor (lista no teste) |
| FIN-059 | Corrigida | PR #695 | — |
| FIN-060 | Corrigida | PR #695 | Três invólucros de formulário continuam separados; `ImportPage.tsx` com 584 linhas |

Verificação do PR #695 com tudo junto: `pnpm typecheck`, `pnpm -r lint`, `pnpm lint`,
`pnpm format:check` e a verificação de textos passam; 2306 testes unitários da API, 1243 de
integração, 1459 do web, 70 do servidor MCP e 314 do agente de backup passam. A atualização de uma
base descartável com os dados de demonstração para o esquema novo passou. Nem todos os testes foram
vistos a falhar antes da correção. Nada foi verificado num browser e os E2E não correram.

| Categoria | Issues |
| --- | --- |
| Duplicação e idempotência | FIN-001, 002, 006, 007, 009, 014, 057 |
| Regras de negócio e transições de estado | FIN-004, 012, 018, 019, 022, 024, 027, 040, 043 |
| Integridade na base de dados | FIN-005, 025 |
| Robustez e tratamento de erros | FIN-003, 026, 046, 047, 048, 053 |
| Consistência de relatórios e de ecrã | FIN-010, 011, 049, 052, 054 |
| Concorrência | FIN-015, 017, 034 |
| Importação (leitura de ficheiros) | FIN-013, 016, 036 |
| Auditoria e rastreabilidade | FIN-021, 037, 038 |
| Contratos de API e integrações | FIN-008, 020, 023, 042, 050, 051, 058 |
| Testes | FIN-028 |
| Desempenho | FIN-029 |
| Manutenibilidade, documentação e processo | FIN-030, 031, 032, 033, 035, 039, 041, 044, 045, 055, 056, 059, 060 |

---

# P1 — Alto

## FIN-001 — Corrigir uma despesa importada liberta a linha do extrato; reimportar regista a despesa duas vezes

- **Severidade:** P1. **Categoria:** duplicação / integridade entre correção e importação.
- **Evidência:** EXECUÇÃO. **Confiança:** alta.
- **Ficheiros e linhas:** `src/modules/finance/transactions/transactions.service.ts:1342-1376` (`correct`),
  `:1378-1406` (`assertCorrectable`), `:1254-1333` (`cancelInTx`);
  `src/modules/finance/imports/imported-lines.ts:6-13` (`standingLines`), `:21-45` (`carryImportedLines`);
  `src/modules/finance/imports/imports.service.ts:729`, `:761-773`, `:816`, `:922-934`;
  `src/modules/finance/imports/import-preview.ts:158`, `:170-183`;
  `apps/web/src/modules/finance/pages/ImportPage.tsx:192` (pré-seleção de linhas `NEW`).
- **Classe/método:** `TransactionsService.correct`.
- **Funcionalidade afetada:** correção de despesa; deteção de duplicados na importação de extratos.
- **Descrição:** `correct` cancela o movimento original e cria um novo, manual, na mesma transação. O
  novo movimento não recebe `importedRecordId`, nem `ImportedRecordLink`, nem passa por
  `carryImportedLines`. Uma linha importada só «está de pé» enquanto o seu movimento (próprio ou
  ligado) não estiver cancelado. Depois da correção, a linha do banco deixa de contar para a regra de
  duplicados. Ficam também no movimento cancelado o responsável, as etiquetas e os anexos.
- **Evidência no código:** `const created = await this.createExpenseInTx(tx, householdId, expense, actorId);`
  sem transporte de linhas, contra o emparelhamento de transferências, que chama `carryImportedLines`
  («so that loading either statement again finds them»).
- **Comportamento atual:** reimportar o mesmo extrato depois de corrigir o montante dá veredicto `NEW`
  e a confirmação cria um segundo movimento. Corrigir só a descrição ou a categoria dá `PROBABLE`
  (protegido pelo sinal fraco de mesmo montante a ±3 dias).
- **Comportamento esperado:** o movimento corrigido herda a linha do banco; a reimportação dá `EXACT`
  e não importa nada.
- **Causa raiz:** a correção é «cancelar + criar» e «cancelar liberta a linha» é intencional; as
  relações do movimento não são transportadas.
- **Cenário:** extrato com «Mercado −10,00» a 03/11, importado. O utilizador corrige o montante para
  12,00. Mais tarde carrega um extrato que se sobrepõe a esse período. A linha vem `NEW`, o ecrã
  pré-seleciona-a, e ao confirmar a conta fica com −12,00 e −10,00. **Observado na execução:**
  `{"imported":1,"skipped":0}` e duas despesas ativas.
- **Impacto técnico:** perde-se o rasto do movimento corrigido até à linha do banco.
- **Impacto financeiro:** despesa em duplicado; saldo da conta, relatórios e orçamento errados, sem
  aviso, num fluxo normal (corrigir e voltar a importar um período sobreposto).
- **Risco de regressão:** médio; toca no fluxo de correção e na regra de duplicados.
- **Solução recomendada:** em `correct`, dentro da mesma transação, chamar
  `carryImportedLines(tx, householdId, [id], created.id)` e copiar `responsiblePersonId`, etiquetas e
  anexos; em alternativa, recusar a correção de movimentos com linha importada.
- **Exemplo de correção:**
  ```ts
  const created = await this.createExpenseInTx(tx, householdId, expense, actorId);
  await carryImportedLines(tx, householdId, [id], created.id);
  ```
- **Testes:** importar, corrigir o montante, reimportar: veredicto `EXACT`, `imported: 0`. Repetir para
  correção de data (mais de 3 dias) e de conta. Cancelar o movimento corrigido volta a libertar a linha.
- **Critérios de aceitação:** depois de qualquer correção, o mesmo ficheiro nunca cria movimento novo;
  o movimento corrigido mantém responsável e anexos.
- **Dependências:** nenhuma. **Esforço:** S a M.

## FIN-002 — Compra parcelada sem chave de idempotência: um pedido repetido cria um segundo plano completo

- **Severidade:** P1. **Categoria:** idempotência / duplicação.
- **Evidência:** EXECUÇÃO (duplicação) e ESTÁTICA (ausência da chave e erro silencioso no ecrã).
  **Confiança:** alta.
- **Ficheiros e linhas:** `src/modules/finance/transactions/transactions.controller.ts:94-105`
  (`CreateInstallmentDto`), `:252-263`; `src/modules/finance/transactions/transactions.service.ts:860-1008`
  (`createInstallmentPurchase`); `apps/web/src/modules/finance/pages/InstallmentForm.tsx:32-46`, `:59`;
  `apps/web/src/lib/idempotency.ts:16-40`.
- **Funcionalidade afetada:** compra parcelada em cartão de crédito.
- **Descrição:** despesa, receita, transferência, pagamento de fatura e reembolso em cartão aceitam
  chave de idempotência e o web envia-a sempre. A compra parcelada não tem o campo no DTO (e o
  `forbidNonWhitelisted` recusaria quem o enviasse), o serviço não o aceita e o formulário não o envia.
  No ecrã, uma falha de rede não mostra nenhuma mensagem
  (`error={mutation.error instanceof ApiError ? mutation.error.problem : null}`) e um 503
  `TRANSACTION_TIMEOUT` é traduzido como «Serviço em manutenção. Tente novamente» (ver FIN-047).
- **Comportamento atual:** cada `POST` cria um `InstallmentPlan`, N `Installment` e N movimentos.
- **Comportamento esperado:** a mesma chave produz um só plano; com dados diferentes, 409 (padrão de
  engenharia, §3.3).
- **Causa raiz:** o mecanismo de idempotência está preso a `Transaction.idempotencyKey` e não é de
  plataforma; a rota ficou de fora.
- **Cenário:** compra de 1200,00 em 12×. O pedido é gravado e a resposta perde-se. O ecrã não diz
  nada; o utilizador volta a submeter. **Observado na execução** com duas chamadas iguais ao serviço:
  2 planos, 24 movimentos, dívida do cartão `2400.000000`.
- **Impacto técnico:** duplicação silenciosa em três tabelas; é o fluxo mais lento do módulo (até 120
  movimentos numa transação), logo o mais exposto a tempos limite.
- **Impacto financeiro:** dívida do cartão, faturas futuras, despesa por categoria e orçamento
  inflacionados durante todo o plano. Não existe anulação de plano: desfazer são N cancelamentos.
- **Risco de regressão:** baixo; a alteração é aditiva.
- **Solução recomendada:** `idempotencyKey` no DTO; guardá-la no plano (coluna nova, única por
  household) ou na primeira transação; replay que compara cartão, total, número de parcelas e data;
  o formulário gera a chave e mostra sempre o erro.
- **Testes:** mesma chave em sequência e em paralelo cria um plano; mesma chave com outro total dá 409;
  a mesma chave noutro household não colide; teste de componente com falha de rede e com 503.
- **Critérios de aceitação:** `installmentPlan.count = 1` depois de três pedidos iguais; nenhuma falha
  do pedido fica sem mensagem.
- **Dependências:** FIN-047 (mensagens). Coluna nova exige migration aditiva. **Esforço:** M.

## FIN-046 — Formulário de recorrências lança durante o render ao escrever um valor decimal

- **Severidade:** P1. **Categoria:** robustez / funcionalidade essencial quebrada.
- **Evidência:** EXECUÇÃO em teste de componente (jsdom); o aspeto no browser não foi observado.
  **Confiança:** alta.
- **Ficheiros e linhas:** `apps/web/src/modules/finance/pages/RecurringPage.tsx:300`, `:314`;
  `apps/web/src/lib/amount.ts:72`, `:175-179`; `apps/web/src/main.tsx:38` (router sem `errorElement`).
- **Componente:** formulário de regra recorrente (criar e editar).
- **Descrição:** `toApiDecimal` é chamado no corpo do componente e lança `UnreadableAmountError`
  quando o texto não é um número completo. O padrão `PLAIN = /^(\d+)(?:[.,](\d+))?$/` exige dígitos
  depois do separador. O campo entrega o texto tal como é escrito. Não existe `ErrorBoundary` nem
  `errorElement`.
- **Comportamento atual:** ao escrever «45,» (passo obrigatório para chegar a «45,00») o render lança
  e o formulário é desmontado. **Observado na execução:** com «45» e «45,0» o formulário mantém-se;
  com «45,» e «abc» deixa de estar montado.
- **Comportamento esperado:** texto intermédio mostra a nota de erro do campo e nada lança, como em
  `CardPaymentForm.tsx:16-22`.
- **Causa raiz:** conversão que pode lançar, feita durante o render em vez de na submissão.
- **Cenário:** nova regra «Internet», valor «45,00» escrito à mão: ao terceiro carácter o ecrã é
  substituído e o que foi preenchido perde-se. Colar o valor completo funciona, e é isso que todos os
  testes fazem (`fireEvent.change` e `.fill('45,00')`).
- **Impacto técnico:** qualquer erro de render derruba a aplicação inteira.
- **Impacto financeiro ou operacional:** não corrompe dados; impede a escrita normal de valores com
  casas decimais neste formulário.
- **Risco de regressão:** baixo.
- **Solução recomendada:** ler com `readField` e só acrescentar o parâmetro quando a leitura for
  válida; calcular `endEstimate` dentro da submissão; acrescentar `errorElement` ao router.
- **Testes:** escrever «4», «45», «45,», «45,0» em sequência e verificar que o formulário continua
  montado; e2e com escrita tecla a tecla.
- **Critérios de aceitação:** nenhum texto intermédio num campo de valor desmonta um formulário.
- **Dependências:** nenhuma. **Esforço:** S.

---

# P2 — Médio

## FIN-003 — Cartão alimentação com saldo inicial negativo faz falhar a visão geral e as verificações da inbox

- **Severidade:** P2. **Categoria:** robustez. **Evidência:** EXECUÇÃO. **Confiança:** alta.
- **Ficheiros e linhas:** `src/modules/finance/benefit-cards/benefit-expiry.ts:155-178` (`validityOfBalance`);
  `src/modules/finance/benefit-cards/benefit-cards.service.ts:309-313`, `:385-386`;
  `src/modules/finance/benefit-cards/benefit-cards.controller.ts:27`, `:46` (edição aceita saldo com sinal);
  `src/modules/finance/inbox/inbox.controller.ts:378`.
- **Funcionalidade afetada:** `GET /finance/benefit-cards`; verificações da caixa de entrada.
- **Descrição:** quando o saldo inicial é negativo e maior em módulo do que os carregamentos, o total
  creditado é negativo; o consumo calculado passa a ser negativo e `assertAmount` lança um `Error`
  simples, que a API devolve como 500.
- **Comportamento atual:** a visão geral falha para o household inteiro (o ciclo percorre todos os
  cartões). **Observado:** `Error: Valor inválido: -10,00 não pode ser negativo`.
- **Comportamento esperado:** um saldo negativo nunca falha; nada é mostrado como a expirar.
- **Causa raiz:** o ramo assume total creditado ≥ 0; o teste unitário de saldo negativo não passa o
  argumento do crédito fora de carregamentos.
- **Cenário:** cartão sem movimentos; edição com `openingBalance: "-10.00"`; compra de 3,00. A partir
  daí o ecrã de benefícios não abre e o saldo inicial já não pode ser corrigido (tem movimentos); a
  saída é cancelar a compra.
- **Impacto técnico:** um cartão derruba um ecrã e as verificações.
- **Impacto financeiro ou operacional:** indisponibilidade; sem corrupção de dados. Probabilidade
  baixa, mas a API aceita o valor de propósito.
- **Risco de regressão:** baixo.
- **Solução recomendada:** limitar o consumo a `max(0, min(gasto, total das parcelas))`; decidir se um
  cartão alimentação pode ter saldo inicial negativo.
- **Testes:** `validityOfBalance([], '-13', hoje, 30, '-10')` devolve resumo vazio; integração com
  cartão de saldo inicial negativo e uma compra responde 200.
- **Critérios de aceitação:** nenhum estado de um cartão faz falhar a lista.
- **Dependências:** nenhuma. **Esforço:** S.

## FIN-004 — Uma fatura de serviço não pode ser corrigida, anulada nem eliminada, e as duplicadas não são detetadas

- **Severidade:** P2. **Categoria:** funcionalidade em falta com efeito nos totais.
- **Evidência:** ESTÁTICA (ausência de rota e de escrita; confirmada por pesquisa). **Confiança:** alta.
- **Ficheiros e linhas:** `src/modules/finance/bills/bills.controller.ts` (rotas);
  `src/modules/finance/bills/bills.service.ts:166-295` (`create`);
  `src/modules/finance/calendar/calendar.service.ts:262-339`; `prisma/finance.prisma` (modelo `Bill`,
  só índices por household e por fornecedor).
- **Funcionalidade afetada:** contas a pagar (faturas de fornecedor), calendário, comprometido.
- **Descrição:** não existe nenhuma escrita sobre uma fatura depois de criada (`bill.update`,
  `updateMany`, `delete`, `deleteMany` não ocorrem em `src`). `create` não verifica se já existe uma
  fatura com o mesmo fornecedor, número ou período.
- **Comportamento atual:** uma fatura com valor ou data errados, ou criada duas vezes, fica para sempre
  no calendário como vencida e conta no total por pagar.
- **Comportamento esperado:** poder anular, com motivo e auditoria, uma fatura sem pagamentos ligados.
- **Causa raiz:** o fluxo de correção nunca foi implementado; as regularizações só existem sobre
  dinheiro devolvido (ADR-0022).
- **Cenário:** fatura de eletricidade registada com 142,30 em vez de 42,30; liga-se o débito real de
  42,30; ficam 100,00 em dívida, vencidos, indefinidamente.
- **Impacto técnico:** estado sem saída pela aplicação.
- **Impacto financeiro ou operacional:** total por pagar, prazos e comprometido do orçamento errados de
  forma permanente; alertas falsos. Sem efeito no livro.
- **Risco de regressão:** médio (toca em liquidação, calendário e auditoria).
- **Solução recomendada:** anulação lógica com motivo e autor, recusada enquanto houver pagamentos ou
  regularizações ativas; leituras ignoram anuladas; aviso de possível duplicado na criação.
- **Testes:** fatura anulada sai do calendário, dos prazos e do comprometido e fica no histórico;
  anular com débito ligado é recusado; isolamento entre households.
- **Critérios de aceitação:** um erro de registo de fatura é corrigível sem SQL.
- **Dependências:** decisão de produto sobre a forma (anular ou editar). **Esforço:** M.

## FIN-005 — Soma zero, moeda da conta e imutabilidade do livro existem só na aplicação

- **Severidade:** P2. **Categoria:** integridade / persistência.
- **Evidência:** ESTÁTICA (ausência); o dano é RISCO. **Confiança:** alta quanto à ausência.
- **Ficheiros e linhas:** `prisma/migrations/20260808161500_financial_invariants/migration.sql:1-73`;
  `src/modules/finance/ledger/ledger.service.ts:19-23`, `:227-258`, `:337-375`;
  `scripts/test-upgrade.mjs:76`.
- **Funcionalidade afetada:** livro (`Transaction` + `Posting`), saldos.
- **Descrição:** nenhuma das 50 migrations cria triggers. A base de dados garante só «um alvo por
  linha», «valor não zero» e moeda em maiúsculas. Não garante soma zero por transação e moeda, moeda do
  lançamento igual à da conta, posse, nem que um lançamento contabilizado não é alterado ou apagado.
  Além disso `assertBalanced` não limita a escala: com três ou mais linhas de 7 casas, a soma pode ser
  zero em memória e deixar de o ser depois do arredondamento do `numeric(20,6)`.
- **Comportamento atual:** correto, porque toda a escrita passa pelo `LedgerService` e os montantes da
  API têm no máximo 6 casas.
- **Comportamento esperado:** a base de dados recusa o estado inválido, venha de onde vier (a própria
  migration de invariantes abre com «uma regra que dependa apenas de disciplina no código acaba
  violada»).
- **Causa raiz:** invariantes multi-linha exigem trigger, que nunca foi escrito.
- **Cenário:** um caminho novo (rateio, script de manutenção, restauro parcial) grava
  `3,3333334 + 3,3333334 − 6,6666668`, que fica `3,333333 + 3,333333 − 6,666667`: desequilíbrio de
  0,000001 sem erro.
- **Impacto técnico:** sem rede de segurança para a regra central; nenhuma verificação em produção.
- **Impacto financeiro:** nenhum hoje; saldos divergentes sem erro se ocorrer.
- **Risco de regressão:** médio para o trigger (afeta escritas em lote e restauro); baixo para o limite
  de escala.
- **Solução recomendada:** (a) recusar em `assertBalanced` linhas com mais casas do que a escala;
  (b) `CONSTRAINT TRIGGER … DEFERRABLE INITIALLY DEFERRED` em `finance.postings` para soma zero por
  `(transactionId, currency)`; (c) trigger `BEFORE UPDATE` que só deixe mudar `categoryId`; (d) no
  mínimo, uma verificação periódica com a consulta de `scripts/test-upgrade.mjs`.
- **Testes:** inserção direta por SQL de par desequilibrado recusada no commit; `UPDATE postings SET
  amount` recusado; lote de 120 parcelas continua a passar.
- **Critérios de aceitação:** nenhum estado desequilibrado é persistível por SQL.
- **Dependências:** (b) e (c) alteram o modelo de dados: aprovação do proprietário e ADR.
  **Esforço:** S para (a) e (d); M para (b) e (c).

## FIN-006 — Linha igual com outro identificador bancário só levanta dúvida e confirma sem declaração

- **Severidade:** P2. **Categoria:** duplicados (falso negativo). **Evidência:** RISCO; a existência de
  um banco suportado que regenere identificadores precisa de VALIDAR. **Confiança:** média.
- **Ficheiros e linhas:** `src/modules/finance/imports/duplicate-rule.ts:125`, `:138-146`;
  `src/modules/finance/imports/import-ledger-guards.ts:163-189`;
  `src/modules/finance/imports/imports.service.ts:729-773`.
- **Funcionalidade afetada:** importação de extratos (OFX e CSV com coluna de identificador).
- **Descrição:** quando a linha traz identificador fiável, as cópias de igual conteúdo com identificador
  diferente ficam só como dúvida (`PROBABLE`). Na confirmação a linha é aceite sem declaração
  `separateMovement`.
- **Comportamento atual:** escolha registada em teste unitário. **Esperado:** exigir declaração
  explícita quando já existe cópia de igual conteúdo de pé.
- **Causa raiz:** a regra confia no identificador como prova de que são movimentos distintos.
- **Cenário:** banco que gera identificador novo a cada descarga. O segundo ficheiro vem todo
  `PROBABLE`; o ecrã não pré-seleciona, mas se o utilizador selecionar tudo, entra tudo em duplicado.
- **Impacto financeiro:** duplicação em massa dependente de um gesto do utilizador.
- **Risco de regressão:** baixo a médio (duas compras iguais reais passam a pedir declaração).
- **Solução recomendada:** exigir `separateMovement` na confirmação nesse caso.
- **Testes:** dois ficheiros iguais com identificadores diferentes; confirmar sem declaração é recusado.
- **Critérios de aceitação:** nenhuma linha com cópia de igual conteúdo entra sem declaração.
- **Dependências:** nenhuma. **Esforço:** S.

## FIN-007 — Aprovar um documento fiscal cria despesa sem verificar movimento igual já existente

- **Severidade:** P2 (também dúvida de produto). **Categoria:** duplicados entre origens.
- **Evidência:** RISCO. **Confiança:** média.
- **Ficheiros e linhas:** `src/modules/finance/documents/document-inbox.service.ts:129-192`.
- **Funcionalidade afetada:** documentos fiscais por QR (ADR-0037).
- **Descrição:** `approve` cria a despesa com `createExpenseInTx` sem procurar movimento de igual
  montante e data próxima na conta.
- **Comportamento atual → esperado:** cria sempre → mostrar candidatos e permitir ligar o documento a
  um movimento existente.
- **Cenário:** o extrato já trouxe a compra; o utilizador aprova depois a fatura lida por QR: duas
  despesas. Na ordem inversa, a importação só apanha o caso com o mesmo montante e a ±3 dias.
- **Impacto financeiro:** despesa em duplicado. **Risco de regressão:** baixo.
- **Solução recomendada:** reutilizar a lógica de proximidade da importação na aprovação.
- **Testes:** aprovar documento depois de o extrato trazer a mesma compra.
- **Critérios de aceitação:** o utilizador é avisado antes de criar um segundo movimento igual.
- **Dependências:** decisão de produto. **Esforço:** M.

## FIN-008 — Três ferramentas MCP de leitura chamam rotas que a credencial de API não pode usar

- **Severidade:** P2. **Categoria:** integração / defeito funcional. **Evidência:** ESTÁTICA (confirmada
  por pesquisa do decorador). **Confiança:** alta.
- **Ficheiros e linhas:** `apps/mcp-server/src/tools.ts:167-207`;
  `src/modules/finance/calendar/calendar.controller.ts:84-87`;
  `src/modules/finance/recurring/recurring.controller.ts:85-88`;
  `src/modules/finance/investments/investments.controller.ts:67-70`, `:102`;
  `src/platform/auth/session.guard.ts:76-81`.
- **Funcionalidade afetada:** `list_calendar`, `list_recurring_rules`, `list_investments`.
- **Descrição:** as rotas chamadas não têm `@ApiReadOnlyAllowed()`; o guard recusa qualquer leitura não
  marcada para uma credencial de API.
- **Comportamento atual → esperado:** as três devolvem sempre 403 → ou funcionam, ou não são
  anunciadas. **Causa raiz:** os testes do MCP usam um cliente simulado e não exercitam o guard.
- **Impacto:** 3 de 12 ferramentas mortas. Falha fechada, sem exposição de dados.
- **Risco de regressão:** baixo; alargar a lista de rotas é uma decisão de segurança.
- **Solução recomendada:** decidir rota a rota; marcar as aprovadas e atualizar o teste, ou retirar as
  ferramentas.
- **Testes:** teste de contrato que, para cada ferramenta, afirma que as rotas chamadas estão marcadas.
- **Critérios de aceitação:** nenhuma ferramenta anunciada devolve 403 com um token válido.
- **Dependências:** decisão do proprietário. **Esforço:** S.

## FIN-047 — `translateError` substitui as mensagens do servidor nos formulários de movimento

- **Severidade:** P2. **Categoria:** tratamento de erros. **Evidência:** ESTÁTICA. **Confiança:** alta.
- **Ficheiros e linhas:** `apps/web/src/lib/idempotency.ts:16-40`;
  `apps/web/src/modules/finance/pages/FormShell.tsx:40`, `:59`; usado por `ExpenseForm`, `IncomeForm`,
  `TransferForm`, `InstallmentForm`, `CorrectExpenseForm`.
- **Descrição:** a função decide por código HTTP e por palavras do `detail` em português, ignorando
  `messageCode` e os erros por campo: qualquer 409 diz «chave já usada com dados diferentes»; o 503
  `TRANSACTION_TIMEOUT` diz «serviço em manutenção», quando o texto do catálogo diz para confirmar na
  lista antes de repetir.
- **Comportamento esperado:** usar `problemMessage`, como os restantes ecrãs.
- **Cenário:** despesa numa conta entretanto arquivada: a API responde 409 com a razão; o ecrã fala de
  chave reutilizada.
- **Impacto:** o utilizador não sabe o que corrigir e, no 503, é incentivado a repetir. Nos formulários
  com chave a repetição é segura; em prestações e correção não (FIN-002).
- **Risco de regressão:** baixo. **Solução:** trocar por `problemMessage` e manter só a distinção do
  409 de idempotência por código, como `CardPaymentForm.tsx:112`.
- **Testes:** `messageCode` conhecido, 503 `TRANSACTION_TIMEOUT`, erro por campo.
- **Critérios de aceitação:** a mensagem mostrada é a do catálogo para o código recebido.
- **Dependências:** nenhuma. **Esforço:** S.

## FIN-048 — Falhas de rede silenciosas e texto bruto do servidor em vários formulários

- **Severidade:** P2. **Categoria:** tratamento de erros. **Evidência:** ESTÁTICA. **Confiança:** alta.
- **Ficheiros e linhas:** `apps/web/src/modules/finance/pages/AccountsPage.tsx:59,97,263,283,338,362`;
  `UtilitiesPage.tsx:141,159,403-409,551,584`; `TransactionsPage.tsx:113`; `TransferPairingPage.tsx:66`;
  `ImportBatchLines.tsx:75-79`; `ReportPage.tsx:115`.
- **Descrição:** padrão repetido `x.error instanceof ApiError ? x.error.problem : null` seguido de
  `error.detail ?? error.title`: uma falha de rede não mostra nada e o texto não vem do catálogo.
- **Cenário:** criar conta ou registar fatura de fornecedor sem ligação: o botão volta ao normal sem
  aviso; o utilizador não sabe se gravou.
- **Impacto:** repetição às cegas em escritas sem chave (conta, fornecedor, fatura; ver FIN-004).
- **Risco de regressão:** baixo. **Solução:** `ErrorAlert error={mutation.error}` nesses pontos.
- **Testes:** um caso de falha de rede por formulário (modelo em `import-network-errors.test.tsx`).
- **Critérios de aceitação:** toda a falha de uma escrita produz uma mensagem visível.
- **Dependências:** nenhuma. **Esforço:** S.

## FIN-049 — Invalidação de cache incompleta e desigual entre ecrãs

- **Severidade:** P2. **Categoria:** estado / consistência no ecrã. **Evidência:** ESTÁTICA para as
  listas de chaves; o tempo durante o qual o valor antigo fica visível precisa de VALIDAR.
  **Confiança:** média-alta.
- **Ficheiros e linhas:** `apps/web/src/modules/finance/pages/ContractsPage.tsx:31-48`;
  `BillSettlement.tsx:23`, `:29`; `DocumentInboxPage.tsx:103-106`; `CalendarPage.tsx:308-311`;
  `UtilitiesPage.tsx:248-250`; `TransactionsPage.tsx:109-146`; `ImportCategoryForm.tsx:58`;
  `RecurringPage.tsx:47`; `DashboardPage.tsx:41`. Tabela completa mutação → chaves em
  [09](09-FRONTEND-REVIEW.md), secção 5.
- **Descrição:** cada ecrã mantém a sua lista de chaves a invalidar; a mesma consulta
  (`/finance/categories/flat`) tem três chaves. `staleTime` de 30 s e sem atualização ao focar.
- **Casos certos:** ligar um débito a uma fatura não atualiza o painel de liquidação logo abaixo;
  aprovar um documento cria uma despesa e os saldos e o dashboard ficam com o valor anterior; ligar
  uma cobrança a um movimento no calendário não atualiza recorrências nem contadores.
- **Impacto:** números desatualizados até 30 s ou até sair e voltar; nenhum dado gravado errado.
- **Risco de regressão:** baixo. **Solução:** um módulo único com grupos de invalidação por efeito
  («movimento alterado», «fatura alterada») e uma chave por endpoint.
- **Testes:** por mutação, verificar que as consultas dependentes voltam a ser pedidas.
- **Critérios de aceitação:** depois de uma escrita, nenhum painel do mesmo ecrã mostra o valor antigo.
- **Dependências:** nenhuma. **Esforço:** M.

## FIN-050 — O ecrã afirma que não existe desemparelhamento, mas a API tem essa rota

- **Severidade:** P2. **Categoria:** contrato / informação errada ao utilizador. **Evidência:** ESTÁTICA.
  **Confiança:** alta.
- **Ficheiros e linhas:** `apps/web/src/modules/finance/pages/TransferPairingPage.tsx:186`;
  `packages/i18n/locales/pt-PT/transfers.json:23`;
  `src/modules/finance/transfers/transfers.controller.ts:59-68`.
- **Descrição:** o diálogo diz que, para recuperar os movimentos, é preciso registá-los de novo à mão
  ou voltar a importar. A API expõe `POST /finance/transfers/:transferId/unpair` e o frontend não a usa.
- **Impacto:** quem emparelha por engano é orientado para refazer movimentos, com risco de duplicação,
  quando existe a operação inversa.
- **Risco de regressão:** baixo. **Solução:** oferecer «Desfazer emparelhamento» e corrigir o texto;
  ou retirar a afirmação.
- **Testes:** componente e e2e do desemparelhamento.
- **Critérios de aceitação:** o texto corresponde ao que a aplicação permite.
- **Dependências:** FIN-018 e FIN-019 (comportamento do desemparelhamento). **Esforço:** M.

---

# P3 — Baixo

## FIN-009 — Chave de idempotência opcional na API e comparação parcial do pedido

- **Categoria:** idempotência. **Evidência:** ESTÁTICA. **Confiança:** alta.
- **Onde:** `src/modules/finance/transactions/transactions.controller.ts:24,39,55,70-73`;
  `transactions.service.ts:116-121,638-641,1695-1751`; `src/shared/idempotent-write.ts:12-27`;
  `src/modules/finance/benefit-cards/benefit-cards.service.ts:1081-1092`.
- **Funcionalidade:** despesa, receita, transferência, pagamento parcial de fatura, movimentos de
  cartão alimentação.
- **Atual → esperado:** sem chave não há proteção contra reenvio; com chave, a comparação cobre só
  tipo, data, linhas de conta, categoria e valor original (descrição, notas, etiquetas e comerciante
  não entram); o mecanismo está reimplementado em três serviços → chave obrigatória nas rotas de
  dinheiro e resumo canónico do corpo guardado junto da chave.
- **Cenário:** cliente de API repete um pagamento parcial de 100,00 numa fatura de 300,00 sem chave:
  dois pagamentos.
- **Impacto:** duplicação só em clientes que não sejam o web (que envia sempre). Tornar a chave
  obrigatória pode quebrar clientes existentes: risco de regressão médio.
- **Testes e aceitação:** pedido sem chave recusado com 400; mesma chave com outra descrição dá 409.
- **Dependências:** FIN-002. **Esforço:** M.

## FIN-010 — Dashboard e relatório mensal calculam receita e despesa com definições diferentes

- **Categoria:** consistência de relatórios. **Evidência:** ESTÁTICA para as definições; o impacto
  numérico precisa de VALIDAR. **Confiança:** média.
- **Onde:** `src/modules/finance/dashboard/dashboard.controller.ts:176-294`;
  `src/modules/finance/reports/reports.service.ts:93-139`; `reports/consolidated-report.ts:148,189`.
- **Atual → esperado:** o relatório filtra por tipo de movimento, usa a primeira linha de categoria e
  converte para a moeda base; o dashboard soma todas as linhas de categoria, classifica pelo tipo da
  categoria e não converte → uma função única de seleção e classificação, ou a diferença explicada no
  ecrã.
- **Cenário:** household com despesas em BRL e taxa registada: o mesmo mês mostra dois totais.
- **Impacto:** números diferentes para a mesma pergunta; nenhum dos lados calcula mal. Regressão: média.
- **Testes e aceitação:** teste que compara dashboard e relatório para o mesmo mês com moeda
  estrangeira e comissão de transferência.
- **Dependências:** FIN-011. **Esforço:** M.

## FIN-011 — Saldo do relatório, do dashboard e da lista de contas usam cortes e conjuntos de contas diferentes

- **Categoria:** consistência. **Evidência:** ESTÁTICA. **Confiança:** alta.
- **Onde:** `src/modules/finance/reports/reports.service.ts:250-391`;
  `dashboard/dashboard.controller.ts:107-151`; `accounts/accounts.service.ts:47-115`.
- **Atual → esperado:** o relatório corta no fim do mês (inclui datas futuras do mês em curso) e inclui
  contas fechadas; a tendência corta em «hoje» e só inclui contas ativas não fechadas; a lista de
  contas tem dois saldos → um único corte para o mês em curso e contas tratadas pelo período em que
  existiram.
- **Cenário:** despesa com data de dia 28 registada a dia 10: o relatório do mês já a desconta, o
  dashboard não.
- **Impacto:** valores diferentes entre ecrãs. Regressão: média.
- **Testes e aceitação:** concordância com movimentos futuros e contas arquivadas.
- **Dependências:** FIN-010. **Esforço:** M.

## FIN-012 — Projeção mensal: o «realizado» de uma recorrência paga usa o valor esperado, e uma variável paga conta zero

- **Categoria:** cálculo de relatório. **Evidência:** ESTÁTICA; o significado pretendido de «realizado»
  precisa de VALIDAR. **Confiança:** alta no comportamento.
- **Onde:** `src/modules/finance/calendar/calendar.service.ts:354-355,384-385`;
  `src/modules/finance/calendar/events.ts:236-238`.
- **Atual → esperado:** o valor do movimento que pagou a cobrança não é lido → para cobranças
  liquidadas, usar o valor do lançamento da conta do movimento ligado.
- **Cenário:** regra «Eletricidade», variável, ligada a um débito de 87,40: realizado 0,00. Regra de
  800,00 ligada a um débito de 950,00: realizado 800,00.
- **Impacto:** a coluna «realizado» não coincide com o dinheiro que saiu; os relatórios de despesa não
  são afetados. Regressão: baixa.
- **Testes e aceitação:** projeção com regra variável paga e com regra fixa paga por outro valor.
- **Dependências:** decisão de produto. **Esforço:** S.

## FIN-013 — Montantes com exatamente três dígitos depois do separador são aceites sem aviso

- **Categoria:** leitura de valores na importação. **Evidência:** ESTÁTICA (expressão regular
  confirmada); a frequência é RISCO. **Confiança:** alta.
- **Onde:** `src/modules/finance/imports/csv-parser.ts:386-435,455-459,482`.
- **Atual → esperado:** com separador decimal `.` (predefinição), `1.250` lê-se 1,250 e é mantido com
  três casas → recusar ou assinalar a linha quando o montante tem mais casas do que a moeda admite.
- **Cenário:** CSV europeu com milhares por ponto e sem casas decimais, mapeado com a predefinição:
  entra 1,25 em vez de 1250. A pré-visualização mostra o valor lido, o que atenua.
- **Impacto:** montante errado por um fator de mil. Regressão: baixa.
- **Testes e aceitação:** caso de três dígitos em `csv-parser.spec.ts`.
- **Dependências:** nenhuma. **Esforço:** S.

## FIN-014 — Identificador constante em cobranças recorrentes de igual valor dá duplicado falso

- **Categoria:** duplicados (falso positivo). **Evidência:** RISCO; precisa de VALIDAR com um extrato
  fictício. **Confiança:** média.
- **Onde:** `src/modules/finance/imports/duplicate-rule.ts:130-133,149-150`; `imports.service.ts:729-731`.
- **Atual → esperado:** identificador fiável com o mesmo valor e moeda decide `EXACT` sem olhar à data
  → exigir também proximidade de data.
- **Cenário:** referência de mandato constante mapeada como identificador, num débito mensal de valor
  fixo: o segundo mês parece já importado e é saltado.
- **Impacto:** movimento real não registado; atenuado depois da primeira declaração. Regressão: baixa.
- **Testes e aceitação:** dois meses com o mesmo identificador e valor entram ambos.
- **Dependências:** FIN-006. **Esforço:** S.

## FIN-015 — Corrida na confirmação de importação pode marcar como falhado um lote já confirmado

- **Categoria:** concorrência. **Evidência:** RISCO. **Confiança:** média.
- **Onde:** `src/modules/finance/imports/imports.service.ts:424-435,475-487,574-576,706`.
- **Atual → esperado:** um segundo pedido que reclame o lote depois de o primeiro terminar deixa-o
  `FAILED`; as transações por linha usam o tempo limite por omissão → recusar a reclamação quando o
  lote já está confirmado; tempo limite explícito.
- **Impacto:** estado do lote errado; nenhum movimento duplicado. Regressão: baixa.
- **Testes e aceitação:** `import-background-confirmation.itest.ts` passa a afirmar o estado final.
- **Dependências:** nenhuma. **Esforço:** S.

## FIN-016 — Importação de PDF aceita só um formato sintético; formato e tipo gravados como CSV

- **Categoria:** funcionalidade parcial. **Evidência:** ESTÁTICA. **Confiança:** alta.
- **Onde:** `src/modules/finance/imports/statement-rows.ts:57-74`; `imports.service.ts:287,299`.
- **Atual → esperado:** cada linha do PDF tem de ser `AAAA-MM-DD descrição montante`; qualquer outra
  recusa o ficheiro; `mimeDeclared` e `format` ficam `csv` também para OFX e PDF; extração sem limite
  explícito de descompressão → gravar os metadados reais e documentar o PDF como experimental.
- **Impacto:** nenhum extrato bancário real em PDF deve passar; metadados incorretos. Regressão: baixa.
- **Testes e aceitação:** metadados corretos por formato.
- **Dependências:** nenhuma. **Esforço:** S.

## FIN-017 — Verificações feitas antes da transação não são repetidas depois do lock

- **Categoria:** concorrência. **Evidência:** ESTÁTICA. **Confiança:** média-alta (janela estreita).
- **Onde:** `src/modules/finance/transactions/transactions.service.ts:1480-1498` contra `:1513-1548`;
  `src/modules/finance/transfers/transfer-pairing.service.ts:257-260,382-383`.
- **Atual → esperado:** `recategorize` lê o estado antes do `FOR UPDATE` e não o relê; `pair` grava na
  revisão objetos lidos antes do lock → reler depois do lock.
- **Cenário:** A cancela a despesa X enquanto B a recategoriza: X fica cancelada com outra categoria e
  uma revisão posterior ao cancelamento.
- **Impacto:** histórico incoerente; sem efeito em saldos. Regressão: baixa.
- **Testes e aceitação:** o teste de corrida passa a afirmar que um movimento cancelado nunca muda de
  categoria.
- **Dependências:** nenhuma. **Esforço:** S.

## FIN-018 — Desemparelhar repõe os originais sem verificar as contas e sem evento por original

- **Categoria:** regra de negócio / auditoria. **Evidência:** ESTÁTICA. **Confiança:** alta.
- **Onde:** `src/modules/finance/transfers/transfer-pairing.service.ts:498-526,536-548`;
  `src/modules/finance/ledger/ledger.service.ts:268-293`.
- **Atual → esperado:** `restore` muda o estado diretamente, sem passar pelo ledger: repõe um movimento
  ativo numa conta arquivada; o único evento é o do par → verificar as contas na transação e gravar um
  evento por original (ADR-0049, ponto 2).
- **Impacto:** saldo de conta arquivada muda; auditoria por entidade incompleta. Regressão: baixa.
- **Testes e aceitação:** desemparelhar com conta arquivada; evento por original.
- **Dependências:** nenhuma. **Esforço:** S.

## FIN-019 — Pagamento de fatura criado por emparelhamento pode ser cancelado diretamente; o par fica ativo

- **Categoria:** transições de estado. **Evidência:** ESTÁTICA; o impacto precisa de VALIDAR.
  **Confiança:** média.
- **Onde:** `src/modules/finance/transactions/transactions.service.ts:1241-1248`;
  `src/modules/finance/transfers/transfer-pairing.service.ts:384-400,481-483`.
- **Atual → esperado:** o bloqueio de cancelamento com par ativo só existe para `TRANSFER`; um
  `CARD_PAYMENT` vindo de par é cancelável, os originais não voltam e o par fica sem `reversedAt` →
  recusar o cancelamento de qualquer movimento que seja a transferência de um par ativo, ou marcar o
  par como desfeito e avisar.
- **Cenário:** débito de 300,00 e crédito de 300,00 no cartão emparelhados como pagamento; o utilizador
  cancela o pagamento: a conta fica com +300,00 face ao banco e as duas linhas importadas ficam livres.
- **Impacto:** saldo diverge do banco até novo lançamento. Regressão: baixa.
- **Testes e aceitação:** cancelar pagamento de fatura vindo de par.
- **Dependências:** FIN-050. **Esforço:** S.

## FIN-020 — Taxa de câmbio da transferência: não validada, em tabela global sem household e nunca lida

- **Categoria:** modelo de dados / coerência. **Evidência:** ESTÁTICA. **Confiança:** alta.
- **Onde:** `src/modules/finance/transactions/transactions.service.ts:447-449,505-534`;
  `prisma/finance.prisma:319-340`; `src/modules/finance/ledger/ledger.service.ts:110-112`.
- **Atual → esperado:** a taxa só é validada como positiva, não é comparada com os dois montantes, é
  gravada numa tabela partilhada e nenhum código a lê; `postings.baseAmount` nunca é preenchido →
  calcular a taxa efetiva a partir dos montantes ou recusar incoerências; decidir o destino das
  estruturas.
- **Cenário:** 100,00 EUR por 550,00 BRL com taxa «9.99»: aceite.
- **Impacto:** nenhum em saldos; dado informativo possivelmente errado e uma tabela financeira sem
  filtro de household. Regressão: baixa.
- **Testes e aceitação:** taxa incoerente recusada ou ignorada, conforme a decisão.
- **Dependências:** remover colunas exige migration e aprovação. **Esforço:** S a M.

## FIN-021 — Trilho de auditoria sem valores antes/depois fora das transações, sem ligação ao pedido e alterável na base de dados

- **Categoria:** auditoria (invariante I8). **Evidência:** ESTÁTICA. **Confiança:** alta.
- **Onde:** `prisma/core.prisma:355-381`; `src/modules/finance/accounts/accounts.service.ts:354-374`;
  `src/modules/finance/categories/categories.controller.ts:95-106`;
  `src/modules/finance/categorization/categorization.service.ts:96-127`;
  `src/platform/http/correlation.middleware.ts:16-20`; contraste em
  `src/modules/finance/budgets/budgets.service.ts:192,227`.
- **Atual → esperado:** `audit_events` guarda nomes de campos, não valores (saldo inicial, limite de
  crédito, nome de categoria, regra apagada); o id de correlação do pedido nunca é gravado; nada na
  base de dados impede `UPDATE` ou `DELETE` em `audit_events` e `transaction_revisions` → gravar antes
  e depois, o id do pedido, e proteger as tabelas com trigger.
- **Cenário:** limite de crédito alterado de 2000 para 5000: a auditoria diz só que o campo mudou.
- **Impacto:** reconstrução histórica incompleta fora dos movimentos. Regressão: baixa.
- **Testes e aceitação:** evento com valor anterior e novo; `UPDATE core.audit_events` falha.
- **Dependências:** trigger exige migration e aprovação. **Esforço:** M.

## FIN-022 — Categorias: unicidade de raízes sem índice nem lock, arquivo de mãe esconde filhas, regras e limites aceitam categorias arquivadas

- **Categoria:** validação / concorrência. **Evidência:** ESTÁTICA. **Confiança:** alta.
- **Onde:** `src/modules/finance/categories/categories.controller.ts:17-31,66-108`;
  `prisma/finance.prisma:365`; `src/modules/finance/categorization/categorization.service.ts:144-150`;
  `src/modules/finance/budgets/budgets.service.ts:253-262`.
- **Atual → esperado:** o índice único não cobre `parentId` nulo; `create` verifica por leitura sem
  lock e `update` não verifica; arquivar a mãe não toca nas filhas; regras e limites não verificam
  tipo nem arquivo → índice único parcial para raízes e as validações em falta.
- **Impacto:** nomes duplicados; categorias ativas invisíveis numa das vistas. Regressão: baixa.
- **Testes e aceitação:** criação concorrente dá um 201 e um 409; um teste por validação.
- **Dependências:** índice exige migration. **Esforço:** S.

## FIN-023 — Respostas da API devolvem entidades Prisma diretamente, incluindo IBAN e números de conta

- **Categoria:** contrato de API / dados sensíveis. **Evidência:** ESTÁTICA. **Confiança:** alta.
- **Onde:** `src/modules/finance/accounts/accounts.service.ts:136-143,262,375`;
  `src/modules/finance/categories/categories.controller.ts:84,107`;
  `src/modules/finance/transactions/transactions.service.ts:1287-1290,1332`.
- **Atual → esperado:** a linha da base de dados sai tal como está (campos que o schema classifica como
  a mascarar, coluna obsoleta, `Decimal` serializado pelo Prisma) → objeto de apresentação, como já
  fazem `listWithBalances` e `presentTransaction`.
- **Impacto:** contrato acoplado ao schema; contraria a regra do `AGENTS.md`. Regressão: média.
- **Testes e aceitação:** forma exata da resposta.
- **Dependências:** nenhuma. **Esforço:** S.

## FIN-024 — Combinação `kind`/`type` de conta não é validada

- **Categoria:** validação. **Evidência:** ESTÁTICA. **Confiança:** alta.
- **Onde:** `src/modules/finance/accounts/accounts.controller.ts:8-14`; `accounts.service.ts:198-247`;
  uso em `transactions.service.ts:687-691`.
- **Atual → esperado:** aceita-se passivo + conta à ordem, ou ativo + empréstimo; nenhum dos campos é
  editável depois → tabela de combinações válidas na criação.
- **Impacto:** uma conta à ordem criada como passivo não pode pagar faturas de cartão. Regressão: baixa.
- **Testes e aceitação:** combinações inválidas recusadas. **Dependências:** nenhuma. **Esforço:** S.

## FIN-025 — Colunas monetárias antigas sem CHECK de sinal

- **Categoria:** persistência. **Evidência:** ESTÁTICA. **Confiança:** alta.
- **Onde:** `prisma/finance.prisma:432,542,582-587,614-617,646,678,840,961,1177`.
- **Atual → esperado:** as tabelas recentes têm `CHECK (> 0)`; parcelas, planos, faturas, linhas,
  limites e extratos não → migration aditiva, precedida de contagem de linhas inválidas.
- **Impacto:** um caminho que não valide grava valores negativos. Regressão: a migration falha se já
  existirem linhas inválidas.
- **Testes e aceitação:** inserção direta inválida recusada.
- **Dependências:** migration e aprovação. **Esforço:** S.

## FIN-026 — `NODE_ENV` em falta ou mal escrito põe a API em modo de desenvolvimento

- **Categoria:** configuração (invariante I15). **Evidência:** ESTÁTICA. **Confiança:** alta.
- **Onde:** `src/platform/config/env.ts:84-85`; `src/platform/http/problem-details.filter.ts:178,236`;
  `src/main.ts:67-75`.
- **Atual → esperado:** qualquer valor diferente de `production` devolve `exception.message` nos 500,
  expõe `/api/docs` e desliga `cookieSecure` por omissão → validar contra lista fechada e falhar no
  arranque.
- **Impacto:** a imagem de produção define o valor certo; o risco é de execuções fora dela.
  Regressão: baixa.
- **Testes e aceitação:** `loadConfig()` com `NODE_ENV=prod` lança erro.
- **Dependências:** nenhuma. **Esforço:** S.

## FIN-027 — Prestações: comentário contraditório, campos mortos e ausência de «anular plano»

- **Categoria:** manutenção / funcionalidade incompleta. **Evidência:** ESTÁTICA. **Confiança:** alta.
- **Onde:** `src/modules/finance/transactions/transactions.service.ts:853-859,919,1294-1296`;
  `src/modules/finance/calendar/calendar.service.ts:221,241`; modelos `InstallmentPlan` e `Installment`.
- **Atual → esperado:** o comentário diz que as prestações futuras ainda não são gasto, mas o código
  lança cada uma como despesa; `Installment.status = 'PAID'` e `InstallmentPlan.isCancelled` nunca são
  escritos; anular uma compra de 24 prestações são 24 cancelamentos → corrigir o comentário, remover
  ou usar os campos, avaliar anulação do plano numa transação.
- **Impacto:** leitura errada do código; correção manual pesada (agrava FIN-002). Regressão: baixa.
- **Testes e aceitação:** anulação do plano cancela todas as parcelas numa transação.
- **Dependências:** FIN-002. **Esforço:** S (comentário e campos), M (anulação).

## FIN-028 — Testes: lacunas em fluxos críticos, testes tautológicos e montantes comparados em vírgula flutuante

- **Categoria:** testes. **Evidência:** ESTÁTICA e contagem por script. **Confiança:** alta.
- **Onde:** `test/integration/import-encoding-and-description.itest.ts:8-30` (só importa `vitest` e
  afirma propriedades de literais); `test/integration/concurrency.itest.ts:67,94-95,190-192`;
  `test/integration/installment-purchase-recalc.itest.ts:46-47`;
  `test/integration/card-payment-bank-expense.itest.ts:88,100`;
  `test/integration/prf-003-installment-load.itest.ts`;
  `test/integration/import-atomic-confirmation.itest.ts:63-131`;
  `src/modules/finance/imports/imports-deduplication-exact.spec.ts:123` (`it.todo`).
- **Atual → esperado:** não há teste para nenhuma das issues P1; não há consulta independente de
  «Σ por transação e moeda = 0» no fim das suites de concorrência (padrão §3.3); 41 comparações de
  montantes com `Number()` nos testes; alguns testes de concorrência só afirmam ausência de deadlock;
  os testes de componente só usam valores completos (`fireEvent.change`), nunca escrita tecla a tecla;
  as respostas simuladas no web são escritas à mão → ver [17-TEST-PLAN.md](17-TEST-PLAN.md).
- **Impacto:** os três defeitos P1 passaram com 4912 testes verdes. Regressão: nenhuma.
- **Dependências:** as issues que cada teste cobre. **Esforço:** M no conjunto.

## FIN-029 — Leituras cujo custo cresce com todo o histórico e índices em falta em chaves estrangeiras

- **Categoria:** desempenho. **Evidência:** RISCO (sem medição). **Confiança:** média.
- **Onde:** `src/modules/finance/accounts/accounts.service.ts:61-80`;
  `src/modules/finance/recurring/bill-substitution.ts:54-99`;
  `src/modules/finance/benefit-cards/benefit-cards.service.ts:281-296`;
  `src/modules/finance/recurring/recurring.service.ts:677-756`;
  `src/modules/finance/reports/reports.service.ts:146-204`;
  `src/modules/finance/transfers/transfer-pairing.service.ts:186-235`;
  `prisma/finance.prisma:472-476,505-507,660-661,708,867-868,1218,1261`.
- **Atual → esperado:** agregação integral dos lançamentos em cada listagem de contas; calendário e
  comprometido leem todas as faturas e cobranças; exportação até 5 anos em memória; faltam índices em
  várias chaves estrangeiras → medir primeiro; só depois materializar ou indexar.
- **Impacto:** nenhum observado; num uso doméstico demora anos a pesar.
- **Testes e aceitação:** medição com volume sintético antes de qualquer alteração.
- **Dependências:** nenhuma. **Esforço:** M.

## FIN-051 — Pré-visualização do fim da recorrência não envia a moeda; a API assume EUR

- **Categoria:** contrato. **Evidência:** ESTÁTICA (parâmetro em falta); o efeito é RISCO.
  **Confiança:** média.
- **Onde:** `apps/web/src/modules/finance/pages/RecurringPage.tsx:298-305`;
  `src/modules/finance/recurring/recurring.controller.ts:42-51,99`.
- **Atual → esperado:** o pedido não leva `currency` e o controlador usa `'EUR'` no arredondamento →
  enviar a moeda da regra.
- **Impacto:** só em moedas com outro número de casas (JPY, KWD); com EUR e BRL o resultado é igual.
  Liga a FIN-046. Regressão: baixa.
- **Testes e aceitação:** caso com regra em JPY. **Dependências:** FIN-046. **Esforço:** S.

## FIN-052 — Pré-visualização da importação formata em EUR as linhas sem moeda

- **Categoria:** apresentação. **Evidência:** ESTÁTICA. **Confiança:** alta.
- **Onde:** `apps/web/src/modules/finance/pages/ImportPage.tsx:721`;
  `src/modules/finance/imports/import-preview.ts:303`.
- **Atual → esperado:** `record.currency ?? 'EUR'` → usar a moeda da conta escolhida, como o histórico
  já faz.
- **Impacto:** numa conta em BRL os valores aparecem com «€» antes de confirmar; o lançamento usa a
  moeda certa. Regressão: baixa. **Testes:** conta em BRL sem coluna de moeda. **Esforço:** S.

## FIN-053 — Filtro de moeda do calendário envia códigos incompletos

- **Categoria:** robustez de ecrã. **Evidência:** ESTÁTICA. **Confiança:** alta.
- **Onde:** `apps/web/src/modules/finance/pages/CalendarPage.tsx:49,144`;
  `src/modules/finance/calendar/calendar.controller.ts:37`.
- **Atual → esperado:** com um ou dois caracteres a API responde 400 e o calendário é substituído por
  um erro a cada tecla → só incluir o filtro com três letras.
- **Impacto:** ecrã a piscar em erro enquanto se escreve. Regressão: baixa. **Esforço:** S.

## FIN-054 — Datas apresentadas sem passar pelas funções de data

- **Categoria:** datas / apresentação. **Evidência:** ESTÁTICA. **Confiança:** alta.
- **Onde:** `apps/web/src/modules/finance/pages/BillSettlement.tsx:90`;
  `ContractsPage.tsx:365,582-589,628`; `FiscalObligationsPanel.tsx:108`; `CalendarPage.tsx:717`;
  `BenefitCardsPage.tsx:265,969-970`.
- **Atual → esperado:** três sítios cortam instantes como data UTC em vez de usar o fuso do household
  (mostram o dia errado entre a meia-noite UTC e a local); datas em ISO cru; formatação sem `locale`;
  histórico de preço com ponto decimal → usar `civilDateOf`, `formatDate` e `formatMoney`.
- **Impacto:** só apresentação. Regressão: baixa. **Esforço:** S.

## FIN-055 — Texto e valores fixos fora do catálogo no frontend

- **Categoria:** internacionalização. **Evidência:** ESTÁTICA. **Confiança:** alta.
- **Onde:** `apps/web/src/modules/finance/pages/RefundCell.tsx:15,20,29`; `RecurringPage.tsx:137`;
  `CalendarPage.tsx:453`; `BenefitCardsPage.tsx:333,624`; `UtilitiesPage.tsx:24-29,136,420`;
  `BudgetPage.tsx:470`; `RatesPage.tsx:52,101`; `AccountsPage.tsx:30`; `ExpenseForm.tsx:45`;
  `ConsumptionPanel.tsx:138`; `ImportBatchLines.tsx:88`.
- **Atual → esperado:** texto em código e moedas ou país fixos (`EUR`, `BRL`, `PT`) → catálogo e moeda
  base do household.
- **Impacto:** só apresentação e predefinições. Regressão: baixa. **Esforço:** S.

## FIN-056 — Ações sem confirmação ou sem bloqueio durante o pedido

- **Categoria:** experiência do utilizador. **Evidência:** ESTÁTICA. **Confiança:** alta.
- **Onde:** `apps/web/src/modules/finance/pages/InboxPage.tsx:346-364`; `DocumentInboxPage.tsx:187`;
  `CalendarPage.tsx:388-412,645`; `RulesPage.tsx:151`.
- **Atual → esperado:** «Resolvido», «Ignorar» e «Rejeitar» sem confirmação; botões do calendário
  ativos durante o pedido; pagamento em excesso confirmado só por uma caixa → confirmação nas ações
  terminais e bloqueio durante o pedido.
- **Impacto:** gestos acidentais; o backend recusa duplicados por escrita condicional. Regressão: baixa.
- **Esforço:** S.

## FIN-057 — Importação de cartão de benefício pode ser reconfirmada depois de resultado incerto

- **Categoria:** submissão. **Evidência:** RISCO. **Confiança:** média.
- **Onde:** `apps/web/src/modules/finance/pages/BenefitImportConfirmation.tsx:199-203`; comparar com
  `ImportPage.tsx:486-490,849-857`.
- **Atual → esperado:** o ecrã de extratos bloqueia «Importar» depois de falha de rede e acompanha a
  confirmação em segundo plano; o de benefícios não → reutilizar a mesma lógica.
- **Impacto:** depende de o servidor recusar linhas já importadas, o que acontece por escrita
  condicional; não verificado para este fluxo. Regressão: baixa. **Esforço:** S.

## FIN-058 — Tipos da API escritos à mão no frontend, sem verificação de contrato

- **Categoria:** contrato. **Evidência:** ESTÁTICA. **Confiança:** alta.
- **Onde:** `apps/web/src/lib/api.ts`, `lib/benefits.ts`, `lib/contracts.ts`, `lib/calendar.ts`;
  `CalendarPage.tsx:521-533,612-617,655-667`; `DocumentInboxPage.tsx:15-24`;
  `BenefitCardsPage.tsx:268,612`.
- **Atual → esperado:** não foi encontrada divergência nos corpos de pedido, mas nada a impediria; zero
  comparado como texto em dois formatos; o formulário de evento não oferece `BIWEEKLY` nem `BIMONTHLY`,
  que a API aceita → gerar tipos do OpenAPI (ADR-0008) ou um teste de contrato por rota.
- **Impacto:** divergências silenciosas possíveis. Regressão: baixa. **Esforço:** L.

## FIN-059 — Pormenores de formulário no frontend

- **Categoria:** interface. **Evidência:** ESTÁTICA. **Confiança:** alta.
- **Onde:** `apps/web/src/modules/finance/pages/CorrectExpenseForm.tsx:67,108`; `ReportPage.tsx:246`;
  `InboxPage.tsx:143`; `CalendarPage.tsx:699-712`.
- **Atual → esperado:** a correção mostra o nome da categoria sem o caminho e não conta categoria,
  data e comerciante como alterações por guardar; o relatório mostra a origem em bruto; uma ligação
  recarrega a aplicação; tabela de projeção sem legenda nem `scope` → correções pontuais.
- **Impacto:** menor. **Esforço:** S.

---

# P4 — Melhoria

| ID | Título | Onde | Evidência | Recomendação | Esforço |
| --- | --- | --- | --- | --- | --- |
| FIN-030 | Código, estados e estruturas sem uso, e filtros de estado divergentes | `ledger.service.ts:360-375` (`accountBalance` sem chamadores e sem a regra da data de abertura); `shared/money.ts:110,214`; `shared/dates.ts:78,175`; estados `PLANNED`/`PENDING`/`RECONCILED`, tipos `ADJUSTMENT`/`OPENING_BALANCE`, `AccountStatus.CLOSED` nunca escritos mas filtrados de formas diferentes (`budgets.service.ts:288`, `accounts.service.ts:67`, `reports.service.ts:101`); `core.outbox_events` e fila `core.jobs` sem uso; `platform/visibility/holder-visibility.ts:23-108` inativo; `cards.service.ts:379-388,407-411,520-527` sem household na assinatura; `categorization_rules.householdId` sem FK; dois mecanismos de idempotência; `transactions.service.ts:1069,1141-1147` reimplementa a paginação | ESTÁTICA | Remover o que está morto; uma constante partilhada para «movimento que conta»; `householdId` nas assinaturas dos cartões | S |
| FIN-031 | `transactions.service.ts` com 1751 linhas e dez responsabilidades; `CategoriesService` no ficheiro do controller | `transactions.service.ts`; `categories.controller.ts:12-123` | ESTÁTICA | Separar pagamento de fatura, compra parcelada e leituras | M |
| FIN-032 | Limite de orçamento aceita mais casas decimais do que a moeda | `budgets.controller.ts:14`; `budgets.service.ts:154-158` | ESTÁTICA | Aplicar `assertCurrencyPrecision` | S |
| FIN-033 | Texto do invariante I13 diverge da prática (migrations no arranque); migrations de dados históricas com pressupostos frágeis | `deploy/api-entrypoint.sh:8-13`; `docs/constitution/03-security-invariants.md` (I13); `20261126200000_bill_payments:26-31`; `20261126290000_imported_record_links:27-33`; `20261126250000_card_credit_carry:9-40` | ESTÁTICA; o risco das migrations é RISCO e só afeta bases ainda não migradas | Alinhar I13 com a prática ou o inverso; documentar os pressupostos no guia de atualização. Não alterar migrations aplicadas | S |
| FIN-034 | Pressupostos de processo único nos trabalhos em segundo plano | `imports.service.ts:495-502`; `recurring/charge-top-up.ts:29-59` | RISCO | Documentar instância única ou filtrar por antiguidade | S |
| FIN-035 | O seed de demonstração não apaga pares de transferência antes das transações | `prisma/seed.ts:106-131`; `finance.prisma:1512-1514` | RISCO | `transferPair.deleteMany` antes | S |
| FIN-036 | Importações: pormenores | `imports.service.ts:344-352` (lote fica `PARSED` se a pré-visualização falhar); `:886-907` (evento `import.confirmed` com `changedFields` vazio; lote fecha com seleção parcial); sem limpeza de lotes abandonados nem dos ficheiros | ESTÁTICA | Correções pontuais; política de retenção | S |
| FIN-037 | Inbox e documentos: pormenores | `inbox.controller.ts:586-594` (`status` desconhecido cai em resolvido); `:171-173` (contagem ignora adiados já expirados; adiar aceita datas passadas); `:467-470` (fecho automático sem evento); `document-inbox.service.ts:124-127` (comentário contradiz o código) | ESTÁTICA | Validar o parâmetro; evento no fecho automático | S |
| FIN-038 | Relatórios e exportações: pormenores | `reports.service.ts:146-204` (exportação sem evento de auditoria e toda em memória); `:282-285` (procura de contas por id sem household, só defesa em profundidade); notas, etiquetas e comerciante não exportados | ESTÁTICA | Evento de exportação; filtro por household | S |
| FIN-039 | Anexos e armazenamento: pormenores | `platform/attachments/attachments.service.ts:125` (`actorType` fixo); ficheiros `.tmp` de escritas interrompidas nunca recolhidos (`platform/storage/filesystem-storage.ts`) | ESTÁTICA | Usar `actorTypeOf`; recolher temporários | S |
| FIN-040 | Alterar o valor e pausar ou retomar no mesmo pedido não atualiza a cobrança que vence hoje | `recurring.service.ts:461-470` | RISCO | Tratar os dois ramos | S |
| FIN-041 | Textos em português fixos no backend, fora do catálogo | `calendar.service.ts:175,179`; `document-inbox.service.ts:169` | ESTÁTICA | Usar o catálogo | S |
| FIN-042 | Detalhe da fatura de cartão mostra pagamentos com valor zero e não tem consumidor no web | `cards.service.ts:745-754`; `GET /finance/cards/statements/:statementId` sem uso em `apps/web/src` | ESTÁTICA | Mostrar o valor do lançamento da conta; ligar o ecrã (ADR-0047) | S |
| FIN-043 | Variação face a uma fatura anterior de total zero nunca alerta | `bills.service.ts:443` | ESTÁTICA | Tratar o caso | S |
| FIN-044 | Precisão validada com a moeda antiga quando a moeda do contrato muda no mesmo pedido | `contracts.service.ts:99,285,302` | RISCO | Validar com a moeda nova | S |
| FIN-045 | `pnpm lint` na raiz falha e o lockfile não inclui `apps/instagram-downloader` | `eslint.config.mjs`; `apps/instagram-downloader/src/*`; `apps/api/prisma/seed-safety.ts`; `.github/workflows/release.yml:90`; `pnpm-lock.yaml` | EXECUÇÃO: 10 erros de parsing; `pnpm -r lint` passa; uma execução do pnpm acrescentou o importador ao lockfile | Incluir os ficheiros no projeto TypeScript do ESLint ou excluí-los; atualizar o lockfile. Fora do módulo financeiro, mas bloqueia o `check:quick` e o workflow de release | S |
| FIN-060 | Componentes grandes e duplicação no frontend | `ContractsPage.tsx` (1061 linhas), `BenefitCardsPage.tsx` (1011), `ImportPage.tsx` (884), `CalendarPage.tsx` (737), `UtilitiesPage.tsx` (688); três invólucros de formulário; cinco `useRefresh` locais; `import-confirmation.ts:35-46` sem limite de tempo | ESTÁTICA | Extrair por função quando forem tocados | M |

Para todas as P4: comportamento atual e esperado estão na coluna «Recomendação»; nenhuma tem impacto
financeiro direto; risco de regressão baixo; testes a criar são os do ponto corrigido; sem
dependências, exceto FIN-030 (remoção de colunas ou tabelas exige migration e aprovação).
