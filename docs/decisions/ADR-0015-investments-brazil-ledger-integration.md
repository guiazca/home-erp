# ADR-0015 — Investimentos Brasil: sub-razão próprio ligado ao ledger a custo

| Campo | Valor |
| --- | --- |
| **Estado** | **Parcialmente aprovado (22/11/2026).** Gate 5B e primeiro incremento (cadastro) autorizados; D3 aprovada só em princípio; as restantes pendentes. O ADR **não** passa a «Aceite» enquanto D2 e D4–D8 não forem decididas (ver [Estado das aprovações](#estado-das-aprovações)) |
| **Data** | 2026-11-22 |
| **Gate** | **5B — Investimentos Brasil**, em paralelo ao Gate 5, só com dados fictícios (ver [roadmap](../plans/00-roadmap-gates.md)) |
| **Aprovador** | Proprietário (aprovações parciais de 22/11/2026) |
| **Substitui** | — |
| **Substituído por** | — |

Estudo de apoio, com o modelo detalhado, as matrizes de operações, os exemplos
numéricos e o plano de PRs: [07-investimentos-brasil-desenho.md](../plans/07-investimentos-brasil-desenho.md).
Origem: [issue #14](https://github.com/guiazca/home-erp/issues/14) e o mandato F2-INV em
[04-queued-mandates.md](../plans/04-queued-mandates.md).

## Contexto

O Home ERP tem um ledger de partida dobrada com saldos sempre derivados
([ADR-0013](ADR-0013-decimal-money.md) para o dinheiro). Hoje, tudo o que o ledger
sabe sobre uma conta é um montante numa moeda; **não sabe de quantidades, preços
unitários nem lotes**. Investimentos exigem exatamente isso.

Pontos do código atual que determinam o desenho (verificados, não presumidos):

1. Cada linha do ledger toca **uma conta ou uma categoria**, nunca ambas (CHECK na
   base de dados) e o ledger só conhece `(montante, moeda)`.
2. Saldos de conta, totais e dashboard somam **todas** as contas do household
   (`AccountsService.listWithBalances/totalsByCurrency`, usado pelo dashboard).
   Uma conta de investimento criada como conta normal entraria nos saldos de caixa.
3. Relatórios e orçamentos usam uma **lista branca de tipos de transação**
   (`EXPENSE`/`INCOME`; os orçamentos só `EXPENSE`). Um tipo de transação novo fica
   **de fora por omissão** — falha segura.
4. Uma transferência entre contas próprias já não é receita nem despesa
   (`TRANSFER`), e o emparelhamento de transferências já existe.
5. Contas e cartões arquivados recusam novos movimentos no ledger (ponto único de
   escrita), o que serve de modelo para recusar lançamentos manuais numa conta de
   investimento.
6. Não existe módulo `investments` no catálogo de módulos aprovado
   ([01-module-boundaries.md](../architecture/01-module-boundaries.md)); `assets`
   (Gate 9) é para bens físicos.

Restrições da issue #14 que são requisitos duros: sem somar moedas, sem apagar
histórico, sem tratar aportes como gasto nem resgates como receita, **sem inventar
cotações, taxas, impostos ou regras tributárias**, isolamento por household,
auditoria, testes com PostgreSQL real.

## Decisão

### 1. Dois livros com responsabilidades separadas

- **Sub-razão de investimentos** (módulo novo `investments`): fonte de verdade de
  **quantidades, lotes, custo e histórico de operações**. Guarda eventos imutáveis;
  as posições são **derivadas por reprodução** das operações, nunca editadas.
- **Ledger existente**: continua a ser a fonte de verdade do **dinheiro**. Cada
  carteira tem uma **conta de investimento** no ledger (tipo novo `INVESTMENT`) cujo
  saldo é o **custo** da carteira. O ledger nunca contém valor de mercado.

### 2. Valor de mercado e rentabilidade nunca entram no ledger nem são inventados

- Valorização não realizada **não é lançada**. Só existe (mais tarde) como
  **avaliação** com data, valor, fonte e proveniência, introduzida pelo utilizador
  ou por uma fonte registada, sempre rotulada («informado em …»).
- O MVP mostra: quantidade, custo, preço médio, resultado realizado, rendimentos
  recebidos. **Não mostra** rentabilidade percentual, TIR, preço atual nem lucro
  não realizado sem avaliação registada.
- Rendas fixas: taxa e indexador são **texto descritivo** do cadastro, não
  alimentam cálculos. O saldo atual de um CDB é um **saldo informado** (extrato),
  nunca calculado.

### 3. Ligação ao caixa sem dupla contagem

| Operação | Ledger | Tipo de transação |
| --- | --- | --- |
| Compra / aplicação | caixa → conta da carteira, pelo custo (incluindo custos capitalizáveis) | `TRANSFER` |
| Amortização / devolução de capital | conta da carteira → caixa | `TRANSFER` |
| Venda / resgate | caixa +líquido; carteira −custo libertado; resultado como linha de categoria de rendimento; impostos retidos como linha de categoria de imposto | **novo** `INVESTMENT_RESULT` |
| Dividendo, JCP, juros, rendimento de FII | caixa +líquido; categoria de rendimento +bruto; imposto retido separado | **novo** `INVESTMENT_RESULT` |
| Taxa avulsa (ex.: custódia) | caixa −; categoria de custo de investimento | `INVESTMENT_RESULT` |

Efeito: aportes e resgates de capital **não aparecem** em receitas, despesas nem
orçamentos (`TRANSFER`); rendimentos, resultados e impostos ficam num tipo que os
relatórios e orçamentos atuais **ignoram até serem explicitamente ligados**
(D4). Nenhum relatório existente muda de valor por omissão.

### 4. Cálculo de posição (determinístico, exato)

- **Preço médio ponderado** para ações, FIIs, ETFs, Tesouro Direto e fundos
  (por carteira e ativo). Custos de corretagem e emolumentos da compra entram no
  custo; os da venda reduzem o produto líquido.
- **Lote a lote** para CDB/LCI/LCA: cada aplicação é um lote; o resgate indica o
  lote e o **principal** libertado (o sistema não infere rendimento).
- Guardar o **custo total** exato (`numeric(20,6)`) e derivar o preço médio
  (`custo / quantidade`); nunca guardar nem acumular o preço médio. Venda parcial:
  `custo libertado = arredondar(custo total × qtd vendida ÷ qtd total)`; a última
  unidade liberta o custo restante exato (sem resíduo).
- Quantidades em `numeric(28,12)`, preços unitários em `numeric(28,12)`, montantes
  em `numeric(20,6)`. Regra de arredondamento versionada.
- Não existe posição vendida (a descoberto): venda acima da posição é recusada,
  sob bloqueio por posição (`SELECT … FOR UPDATE`/linha de bloqueio) para serializar
  operações concorrentes.

### 5. Histórico imutável, correções auditáveis

Operações nunca são editadas nem apagadas. Correção = **anular** (motivo
obrigatório; a transação do ledger ligada fica `CANCELLED`) **e** registar nova
operação. Para o preço médio não mudar retroativamente, uma operação só pode ser
anulada ou inserida antes de uma venda/amortização do mesmo ativo se estas forem
anuladas primeiro (desfazer em cascata, da mais recente para a mais antiga).

### 6. Impostos e taxas: registar, não calcular

Impostos retidos (IR, IOF, etc.) e taxas são **valores lidos do extrato**, em
linhas de custo/imposto próprias, por operação. O sistema só verifica a aritmética
(`bruto − encargos = líquido`). **Nenhuma alíquota, prazo ou isenção é codificada.**
Apuração fiscal e DARF ficam fora de âmbito até haver desenho e validação próprios.

### 7. Reconciliação entre caixa e património

Invariante verificável: **Σ custo das posições abertas da carteira = saldo da conta
de investimento da carteira no ledger** (por moeda). Uma verificação periódica e
sob pedido compara os dois e, se divergirem, abre um item na Financial Inbox.
O património consolidado apresenta **caixa** + **investimentos a custo** como linhas
separadas, por moeda; valor de mercado só aparece quando houver avaliação rotulada.

### 8. Moeda, instituições, visibilidade

- MVP em **BRL** por carteira; moeda fixa por carteira e por ativo; **nunca** se
  somam moedas. Ativos em moeda estrangeira ficam fora do MVP.
- **Instituições**: reutiliza a tabela `Institution` existente (corretoras e
  bancos, `country = 'BR'`). Não se guardam CPF/CNPJ do utilizador nem números de
  conta completos.
- Titular opcional por carteira, como nas contas (`ownerMembershipId`); a decisão
  geral de visibilidade pessoal/conjunta (pendente nº 5 do estado atual) aplica-se
  igual.

## Alternativas consideradas

### A. Um ativo = uma conta do ledger

O ledger só tem montantes; quantidades e preço médio teriam de viver fora na mesma,
com duas fontes de verdade e uma explosão de contas. **Recusada.**

### B. Só sub-razão, sem ligação ao ledger

O débito bancário de uma aplicação entra por importação como **despesa**; o
utilizador teria de o reclassificar à mão, e o património e os saldos divergiriam
do banco. Viola «aporte não é despesa». **Recusada.**

### C. Valor de mercado no ledger (marcação a mercado)

Exigiria cotações — dados de terceiros que o sistema não deve inventar — e
tornaria o ledger dependente de fontes externas e não reproduzível. **Recusada.**

### D. Compra como despesa com receita compensatória

Distorce receitas, despesas e orçamentos. **Recusada.**

### E. Posições guardadas e atualizadas (preço médio mutável)

Perde-se a reproduzibilidade e a auditoria; uma correção silenciosa reescreve a
história. **Recusada** em favor de eventos imutáveis e posição derivada.

## Consequências

### Positivas

- Aportes e resgates de capital não distorcem receitas, despesas nem orçamentos.
- Tudo o que o utilizador vê de custo e quantidade é **recalculável e auditável**.
- Falha segura: tipos novos ficam fora dos relatórios até serem ligados de propósito.
- O mesmo mecanismo cobre as sete classes pedidas com poucos tipos de operação.

### Negativas

- **Mais superfície**: módulo novo, tabelas novas, dois valores de enum novos
  (`AccountType.INVESTMENT`, `TransactionKind.INVESTMENT_RESULT`) e um cálculo de
  posição a manter e a testar exaustivamente.
- O dashboard e os saldos de conta passam a ter de **excluir contas de investimento
  dos saldos de caixa** — alteração em código existente, com risco de regressão.
- A política de anulação em cascata é rígida (deliberadamente).
- Sem cotações, a utilidade inicial é de **registo e custo**, não de acompanhamento
  de rentabilidade.

### Riscos aceites

- Particularidades por classe (eventos corporativos, come-cotas, subscrições,
  fracionário) não cabem todas no MVP; ficam documentadas como fora de âmbito. Se um
  evento não modelado ocorrer, regista-se como operação manual com nota, nunca por
  alteração silenciosa de posição.
- A legislação fiscal muda; por isso não está codificada.
- Os formatos reais de extratos não foram vistos (sem dados reais): o modelo parte
  de conhecimento geral e **deve ser validado com extratos do proprietário** antes
  de se fixar a importação.

## Decisões que exigem aprovação

| # | Decisão | Recomendação | Porquê precisa de aprovação |
| --- | --- | --- | --- |
| **D1** | **Gate para investimentos.** Hoje: «9 ou posterior» (F2-INV); a issue #14 pede prioridade; não existe Gate aberto que o cubra. | Definir um **Gate novo «Investimentos BR»** logo após o Gate 5 (ou antes, se o proprietário o decidir), com a estrutura de [06-gates-definition.md](../constitution/06-gates-definition.md) (rascunho no estudo). Atualizar roadmap e catálogo de módulos. | O AGENTS.md proíbe implementar fora do Gate aberto; só o proprietário altera o roadmap. |
| **D2** | Módulo `investments` e **migrations estruturais**: tabelas novas; `AccountType.INVESTMENT`; `TransactionKind.INVESTMENT_RESULT`. | Aprovar o desenho; migrations **novas**, nunca alterar as aplicadas. | Alterações estruturais ao ledger. |
| **D3** | Ledger a **custo** + sub-razão (este ADR, secções 1–3). | Aprovar. | Decisão central de arquitetura. |
| **D4** | **Rendimentos e resultados realizados**: (a) só no módulo de investimentos; (b) linha separada «Rendimentos de investimentos» nos relatórios; (c) receita normal. | **(b)**, nunca (c). | Define o que os relatórios do proprietário mostram. A issue diz «resgate não é receita operacional»: um ganho é receita? |
| **D5** | **Custos e taxas**: capitalizar corretagem/emolumentos na compra (preço médio) e abatê-los no produto da venda; taxa avulsa como custo de investimento. | Como descrito. | Afeta o preço médio e, mais tarde, a apuração. |
| **D6** | Método de custo: **preço médio ponderado**; sem FIFO. | Aprovar. | Cobre ações, FIIs, ETFs, Tesouro e fundos; a apuração formal é à parte. |
| **D7** | **Política de correções** (anular e refazer, em cascata do mais recente). | Aprovar. | Restringe a edição de histórico. |
| **D8** | Categorias de sistema para rendimento, imposto e custo de investimento (criadas por household). | Aprovar nomes e a sua marcação. | Toca no modelo de categorias. |
| **D9** | **Avaliações** (valor informado) em etapa posterior, com proveniência obrigatória. | Adiar; aprovar só o princípio. | Define o que se pode mostrar como valor atual. |
| **D10** | Visibilidade pessoal/conjunta de carteiras. | Seguir a decisão geral pendente (nº 5). | Já é uma decisão pendente do proprietário. |

## Estado das aprovações

Estado exato de cada decisão em 22 de novembro de 2026. «Em princípio» **não** é
autorização de implementação ([08](../plans/08-proposta-gate-investimentos-br.md)).

| # | Decisão | Estado | Autorização efetiva |
| --- | --- | --- | --- |
| **D1** | Gate para investimentos | **Aprovada:** Gate 5B em paralelo ao Gate 5, só com dados fictícios. Não aprova retroativamente os Gates 3–5 nem autoriza produção ou dados reais | Sim, nos limites do Gate 5B |
| **D2** | Módulo `investments` e migrations estruturais | **Parcial.** O módulo e as **tabelas novas do cadastro** estão autorizados. `AccountType.INVESTMENT` e `TransactionKind.INVESTMENT_RESULT` **não** | Só o cadastro (aditivo, sem enums financeiros, sem tocar migrations existentes) |
| **D3** | Ledger a custo + sub-razão | **Aprovada em princípio.** Implementação num incremento posterior | **Não** |
| **D4** | Rendimentos nos relatórios | Pendente | Não |
| **D5** | Capitalizar custos e taxas | Pendente | Não |
| **D6** | Preço médio ponderado | Pendente | Não |
| **D7** | Política de correções | Pendente | Não |
| **D8** | Categorias de sistema | Pendente | Não |
| **D9** | Avaliações (valor informado) | Pendente | Não |
| **D10** | Visibilidade de carteiras | **Decidida para a 1.ª versão:** todas as carteiras pertencem ao household e seguem as permissões existentes. **Sem** titularidade nem visibilidade individual (o campo `ownerMembershipId` **não** é criado) | Sim, nesse limite |

> **Atualização de 26/11/2026 (D10, só titularidade).** O proprietário autorizou
> a titularidade financeira por pessoa, incluindo investimentos. As carteiras
> passaram a ter `holderPersonId` opcional
> ([ADR-0018](ADR-0018-people-holders-and-invites.md)). A **visibilidade não
> mudou**: todas pertencem ao household e o titular é só informação e filtro. O
> estado das restantes decisões e dos incrementos 2–5 mantém-se.

Consequências para o desenho: no incremento 1 retira-se `ownerMembershipId` do
modelo de carteira; `visibility` e titularidade só entram com decisão futura.

Evidências pendentes dos Gates anteriores:
[gates-1-5-evidencias-pendentes.md](../reports/gates-1-5-evidencias-pendentes.md).

## Quando reconsiderar

- Se, com extratos reais, mais de uma classe de ativo exigir cálculo que o preço
  médio/lotes não representem (por exemplo, fundos com come-cotas frequentes).
- Se a verificação de reconciliação (custo × ledger) divergir em operação normal
  mais de uma vez por trimestre sem erro humano — sinal de que a ligação ao ledger
  está mal desenhada.
- Se o proprietário decidir ter marcação a mercado no património: nova ADR sobre
  fontes de cotação, proveniência e reprodutibilidade.
