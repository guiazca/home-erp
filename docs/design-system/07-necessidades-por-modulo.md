# Necessidades de componentes por módulo

**Estado (20/12/2026):** planeamento. **Nada implementado.** Nenhum ficheiro de código,
dependência ou configuração foi alterado.
**Base medida:** `origin/main` `69304ce` (secção 5.1, 19/12); `8e83769` (secção 5.2, 20/12); as secções 3 e 4 foram medidas
em 18/12 sobre `55b58f9`. Os números foram obtidos por pesquisa no código; não há execução de
testes (são só documentação).

Este documento responde a uma pergunta que os documentos 01 a 05 não cobrem: **que
componentes os módulos futuros vão precisar, e o que já existe para os servir.** A
biblioteca é transversal. Se for desenhada só para o financeiro, cada módulo novo
reinventa formulários, listas e avisos. Se for desenhada para todos os módulos
antecipadamente, cria abstrações sem uso. O caminho aqui é o intermédio: mapear as
necessidades prováveis, marcar o que é específico de cada módulo e fixar as regras
para o que só entra depois de haver dois usos reais.

---

## 1. Módulos e estado

Estados segundo o [roadmap](../plans/00-roadmap.md), secção de estado por área. Não
são reavaliados aqui.

| Módulo | Estado no roadmap | Desenho existente | Restrição de dados relevante |
| --- | --- | --- | --- |
| Financeiro (contas, cartões, transações, orçamentos, reembolsos, contratos) | Implementado | Ecrãs em `apps/web/src/pages/` | Nível 2; montantes em decimal |
| Pessoas, perfis e convites (E1) | Implementado | [ADR-0018](../decisions/ADR-0018-people-holders-and-invites.md), [12](../plans/12-perfis-e-estrutura-familiar-proposta.md) | Nível 2 |
| Calendário financeiro (E2) | Implementado | [11](../plans/11-calendario-financeiro-desenho.md) | Nível 2; datas no fuso `America/Sao_Paulo` |
| Investimentos Brasil | Em curso (roadmap) | [08](../plans/08-proposta-gate-investimentos-br.md), [09](../plans/09-investimentos-brasil-especificacao.md) | Nível 2 |
| Agenda e notificações | Não iniciado | Só a descrição do roadmap | Nível 1 a 2 (a definir) |
| Gestão médica | **Bloqueado** pela política do proprietário | Só a descrição do roadmap | **Nível 3** |
| Treino e fitness | Não iniciado | Só a descrição do roadmap | A definir (medidas e progressão) |
| Património e documentos | Não iniciado; depende do pipeline de ficheiros | Só a descrição do roadmap | **Nível 3** quando o conteúdo é identificação ou contrato |
| IA e automações | Parcial (servidor MCP só de leitura, [ADR-0034](../decisions/ADR-0034-acesso-mcp-somente-leitura.md)) | [ADR-0034](../decisions/ADR-0034-acesso-mcp-somente-leitura.md) | Nunca escreve em dados financeiros, médicos ou pessoais |
| Central de e-mails (várias contas) | Planeado, sem urgência | Só a descrição do roadmap | OAuth individual; consentimento |

**Regra de leitura.** Onde o desenho é só a descrição do roadmap, a necessidade de
componentes é uma **hipótese** e está marcada como tal. Não se deve tratá-la como
requisito antes de o módulo ter desenho próprio.

---

## 2. O que a biblioteca já cobre

Os 17 símbolos de `apps/web/src/ui/index.tsx` (inventário no
[01](01-inventario-e-tokens.md), secção 1.2) cobrem estas necessidades transversais:

| Necessidade | Componente que já a cobre |
| --- | --- |
| Ação principal, secundária e destrutiva, com estado ocupado | `Button` |
| Campo com rótulo ligado, ajuda e erro | `Field`, `TextField`, `SelectField`, `MoneyField` |
| Formulário com título, erro, guardar e cancelar | `FormCard` |
| Mensagem anunciada a leitores de ecrã | `Alert`, `ErrorAlert`, `problemMessage` |
| Carregamento, vazio e erro iguais em todo o lado | `Loading`, `EmptyState`, `QueryState` |
| Um número com rótulo | `StatCard` |
| Lista que em telemóvel passa a cartões | `DataTable` |
| Confirmação de ação destrutiva | `ConfirmDialog` |
| Navegação agrupada | `NavMenu` |

Não cobrem, hoje, três necessidades que os módulos futuros vão ter (secção 4).

---

## 3. Medições desta execução

Pesquisa no código de `apps/web/src` em `origin/main` `55b58f9`:

| Medida | Resultado | Leitura |
| --- | --- | --- |
| Campos de data `type="date"` | 10 ocorrências em 4 ficheiros: 4 via `TextField` (`CalendarPage.tsx`, `CardPaymentForm.tsx`) e 6 via `<input>` nativo (`TransactionsPage.tsx`, 5; `RatesPage.tsx`, 1) | Padrão de data já repetido; 6 ocorrências contornam o `Field`. Confirmar, ao migrar, se têm rótulo ligado |
| Campos de ficheiro `type="file"` | 2 ecrãs: `ImportPage.tsx` e `BenefitImport.tsx` | Dois usos reais, com o mesmo padrão de leitura de CSV |
| Uso de `StatusBadge` | Definido em `lib/StatusBadge.tsx` (fora de `ui/`) e usado em 4 páginas: `CardsPage`, `InvestmentsPage`, `BenefitCardsPage`, `AccountsPage` | Componente partilhado fora da biblioteca |
| Ficheiros com `<input>` fora de `ui/` | 25 | Consistente com a duplicação já identificada no [01](01-inventario-e-tokens.md) e no [02](02-padroes-de-componente.md) |
| Biblioteca de gráficos | Nenhuma em `apps/web/package.json` nem no `package.json` da raiz | Qualquer gráfico exige dependência nova |

---

## 4. Necessidades por módulo

Cada linha separa o que **já serve**, o que é **provavelmente novo** e o que é
**específico do módulo**. Específico não sobe para `ui/` (secção 6).

| Módulo | Já serve | Provavelmente novo (hipótese) | Específico do módulo |
| --- | --- | --- | --- |
| Calendário | `DataTable`, `StatCard` (totais por moeda), `SelectField` (fonte, responsável), `ConfirmDialog` (cancelar ocorrência), `StatusBadge` (estado da ocorrência) | Agrupamento por data numa lista; `DateField` (secção 5) | Regra de vencimento e de moeda, que vêm do servidor |
| Investimentos | `DataTable` com filtro por classe, `StatCard`, `StatusBadge` («Arquivada»), `ConfirmDialog` para arquivar | Campos que aparecem conforme a classe do ativo; gráfico de rendimentos (se houver) | Classes de ativo e regras de rendimento |
| Pessoas e convites | `FormCard`, `TextField`, `ConfirmDialog` (retirar titularidade), `Alert` | Nenhum componente de domínio novo previsto | Titularidade e responsabilidade ([ADR-0018](../decisions/ADR-0018-people-holders-and-invites.md)) |
| Agenda e notificações | `DataTable`, `Button`, `Alert` (anúncio das notificações) | Aviso não modal, do tipo «toast» (**zero usos**); editor de recorrência | Tarefas, lembretes e regras de recorrência |
| Gestão médica (**bloqueado**) | `FormCard`, `DataTable`, `ConfirmDialog` para eliminar | Campo com valor oculto por defeito e revelação explícita (**zero usos**) | Tipos de resultado e de documento. **Nenhum componente antes da política de dados médicos** |
| Treino e fitness | `StatCard`, `DataTable` | Gráfico de progressão e de medidas (depende de D-M1) | Exercícios, planos e medidas |
| Património e documentos | `FormCard`, `DataTable`, `ConfirmDialog` | Envio de ficheiro com aviso de nível de classificação (`FileField`, secção 5) | Tipos de bem, garantias, contratos e seguros |
| IA e automações | `Alert` (explicação), `Button` | Cartão de sugestão com origem visível e aceitar ou rejeitar (**zero usos**) | Tipo de sugestão e modelo de avaliação |
| Central de e-mails | `DataTable` (contas), `Button`, `ConfirmDialog` (desligar conta), `Alert` | Nenhum previsto | Fluxo OAuth e consentimento |

---

## 5. Candidatos a componente

Só entra na biblioteca quando cumpre a regra dos dois usos de
[`ui/README.md`](../../apps/web/src/ui/README.md). Esta tabela **não** cria
componentes.

| Candidato | Usos atuais medidos | Cumpre a regra? | Recomendação |
| --- | --- | --- | --- |
| `DateField` (campo de data com rótulo, ajuda e erro) | 10 em 4 ficheiros; 6 sem `Field` | **Sim** | Propor a entrada em `ui/` num lote próprio, com contrato no [02](02-padroes-de-componente.md). Decisão D-M2 |
| `FileField` (escolha de ficheiro com formatos aceites) | 2 ecrãs | **Sim** | Propor só com a política de ficheiros por nível (ver D-M4). Não desenhar o envio de documentos antes disso |
| Promoção de `StatusBadge` para `ui/` | 4 páginas, fora de `ui/` | **Sim** (já usado em vários ecrãs) | Mover quando for tocado por outro motivo. Risco baixo, sem urgência |
| Aviso não modal (toast) | 0 | Não | Usar `Alert` até haver dois usos reais. Não criar para a Agenda antes do desenho do módulo |
| Gráfico | 0 (sem biblioteca) | Não aplicável: é dependência | Decisão D-M1 do proprietário |
| Cartão de sugestão de IA | 0 | Não | Não desenhar antes do módulo de IA ter contrato de avaliação |
| Valor sensível com revelação explícita | 0 | Não | Bloqueado pela política médica |
| Barra de filtros de lista | 3 ecrãs (Calendário, Investimentos, Transações), três marcações e dois modelos de filtragem (secção 5.1) | Em número, sim; em contrato, não | **Não criar componente agora.** Alinhar a marcação primeiro (F1) e decidir a reposição de filtros (D-F1) |

---

## 5.1 Padrão de filtros e listas (medido em 19/12/2026)

Medido em `origin/main` `69304ce`, por pesquisa de texto no código. Os filtros de
lista existem em três ecrãs de módulos com listas de dados:

| Ecrã | Controlos | Marcação | Onde filtra | Cursor de paginação |
| --- | --- | --- | --- | --- |
| Calendário (`CalendarPage.tsx`) | Pessoa, Tipo, Estado, Moeda | `div.card.form-row` com `role="group"` e rótulo «Filtros»; `PersonSelect`, `SelectField`, `TextField` | Servidor: `/calendar` com os filtros na query e na chave de cache | Não (a lista de filtros não pagina) |
| Investimentos (`InvestmentsPage.tsx`) | Classe de ativo | `div.field` com `label htmlFor` e `select` nativos (`as-filter`) | Cliente: `filter` sobre a lista já carregada | Não aplicável |
| Transações (`TransactionsPage.tsx`) | Pesquisa (texto), Tipo | `div.form-row` com `label htmlFor`, `input` e `select` nativos (`search`, `kind`) | Servidor: `search` e `kind` no pedido e na exportação | Sim: cada alteração repõe o cursor (`setCursor(null)`) |

Os campos de pesquisa de texto fora deste grupo estão medidos na secção 5.2.

**Medições:**

- `Field`, `SelectField` ou `TextField`: 15 usos no Calendário, 1 em Investimentos, 0 em
  Transações.
- `<label htmlFor>` escrito à mão: 0 no Calendário, 10 em Investimentos, 29 em Transações.
- Botão «limpar filtros»: 0 nos três ecrãs.

**Observações:**

1. **Três marcações para o mesmo controlo.** O Calendário usa os componentes partilhados;
   os outros dois escrevem rótulos e selects à mão, fora do contrato do [02](02-padroes-de-componente.md).
2. **Dois modelos de filtragem.** Calendário e Transações filtram no servidor;
   Investimentos filtra no cliente. Esta escolha pertence ao contrato de dados do módulo.
   Um componente de filtro não deve decidi-la.
3. **Sem reposição.** Com quatro filtros no Calendário, a única forma de os limpar é
   voltar a «Todos» em cada um.
4. **Pesquisa de texto só em Transações**, ligada à exportação. Não é um padrão de
   pesquisa ainda; os dois campos `type="search"` não seguem o mesmo modelo.

**Decisão proposta para o candidato «Barra de filtros de lista»: não criar componente
agora.** Cumpre a regra dos dois usos em número de ecrãs (três), mas os três não partilham
contrato: modelos de filtragem diferentes, marcações diferentes e nenhum tem reposição.
Extrair uma barra agora obrigaria a escolher, por eles, um modelo de dados. Isso é uma
abstração desnecessária.

Passos, do menor para o maior:

- **F1. Alinhar a marcação.** Investimentos e Transações passam a usar `Field` e
  `SelectField`, sem alterar comportamento. É um lote de refactor, sem componente novo.
  Depende de D-F2.
- **F2. Invólucro de layout, só depois de F1.** Se os três ecrãs partilharem o mesmo
  contrato, extrair para `ui/` um invólucro de layout (`role="group"`, rótulo, filhos).
  Não se extrai o comportamento de dados nem a reposição.
- **F3. Reposição de filtros.** Só depois de D-F1.

**Regras propostas para a secção 6, quando um módulo tiver filtros:**

- Um filtro que altera uma lista declara se filtra no servidor ou no cliente.
- Se a lista usa cursor, qualquer alteração de filtro repõe o cursor, como em Transações.
- Os controlos usam `Field`, `SelectField` ou `TextField`, não rótulos escritos à mão.

**Decisões para o proprietário:**

- **D-F1. Botão «limpar filtros».** Sim ou não, e em que ecrãs. É comportamento de produto.
- **D-F2. Alinhar a marcação (F1).** Aceitar um lote de refactor visual, sem mudança de
  comportamento, em Investimentos e Transações.

---

## 5.2 Campos de pesquisa de texto (medido em 20/12/2026)

Medido em `origin/main` `8e83769`. Os ficheiros dos três ecrãs não mudaram desde `69304ce`
(`git diff` vazio), pelo que a medição da secção 5.1 continua válida. Há quatro campos de
pesquisa de texto em três ecrãs; todos pesquisam no servidor.

| Ecrã | Campo | Tipo | Nome acessível | Ao escrever | Teste encontrado |
| --- | --- | --- | --- | --- | --- |
| Contratos (`ContractsPage.tsx:600`), seletor de débito | Pesquisa por descrição | `type="search"` | `aria-label` «Pesquisar débitos»; o `label` visível liga ao `select` | Repõe o cursor e limpa o débito escolhido (`go(null)`) | Nenhum com este rótulo; `pagination-regression.test.tsx` menciona débitos (não lido em detalhe) |
| Ferramentas de cartão (`CardTools.tsx:130`) | Pesquisa por descrição | `type="search"` | `aria-label` «Pesquisar compras»; sem rótulo visível | A chave de `useCursorPaging` inclui a pesquisa, pelo que o cursor recomeça; a compra escolhida é descartada se sair da lista | `cards.test.tsx`, bloco «the purchase choice is paged and searched» (linhas 280 a 340) |
| Transações (`TransactionsPage.tsx:217`) | Pesquisar | `input` sem `type` (texto) | `label htmlFor="search"` visível | Repõe o cursor (`setCursor(null)`); o mesmo valor vai para a exportação | `pagination-regression.test.tsx` (linhas 79 a 94, `getByLabelText('Pesquisar')`) |

**Observações:**

1. **Dois modelos de nome acessível.** Contratos e Ferramentas usam só `aria-label`, sem
   rótulo visível; Transações tem rótulo visível. A regra do [02](02-padroes-de-componente.md)
   para rótulos visíveis não foi reavaliada nesta execução e deve ser confirmada antes de se
   escolher o modelo comum.
2. **Dois tipos para a mesma função.** `type="search"` (Contratos e Ferramentas) contra texto
   (Transações). O tipo `search` dá o papel `searchbox`; o botão nativo de limpar depende do
   browser. Não se verificou o comportamento em browser.
3. **Sem atraso (debounce).** Nos três handlers lidos, cada alteração do texto muda a chave
   da query e dispara um pedido ao servidor, sem atraso nem cancelamento explícito. O volume
   real de pedidos não foi medido.
4. **Sem componente de pesquisa em `ui/`.** Não há nenhum `search` em `apps/web/src/ui`. Pela
   regra dos dois usos, um componente seria admissível em número, mas o contrato de rótulo
   ainda não está decidido (observação 1).

**Decisão proposta: não criar componente agora.** Proposta de um lote de marcação comum (P1),
depois de D-F2: rótulo visível e `type="search"` nos três campos, sem mudança de comportamento.
A pesquisa com atraso fica para uma decisão própria.

**Decisão para o proprietário:**

- **D-F3. Atraso na pesquisa de texto.** Aceitar um atraso antes do pedido (por exemplo, 300 ms)
  e um teste que conte os pedidos. Recomendação: decidir depois de medir o volume em
  Transações. Muda o comportamento da lista, por isso não é só marcação.

---

## 6. Regras para os módulos futuros

Propostas. Só se tornam regra depois da decisão D-M3.

1. **Componente de domínio fica no módulo.** Um componente que conhece uma entidade
   (conta, ativo, ocorrência, sugestão) vive na pasta do módulo, não em `ui/`. Sobe
   para `ui/` só com dois usos reais e sem regra de negócio.
2. **`ui/` não conhece módulos.** Nenhum componente transversal importa tipos de um
   módulo nem tem texto específico de um módulo.
3. **Dados de nível 3 não aparecem em log, erro ou atributo de teste.** Vale para
   documentos, médico e identificação. Os [dados classificados](../security/02-data-classification.md)
   e o [invariante de logs](../constitution/03-security-invariants.md) mandam; os
   componentes não criam exceções.
4. **Exemplos e *stories* com dados sintéticos por módulo**, incluindo médico e
   documentos. Nunca dados reais, mesmo anonimizados à mão.
5. **IA sempre com origem visível e confirmação explícita.** Um componente de IA não
   aplica alterações por si. Isto segue o invariante de que a IA não escreve em dados
   financeiros, médicos ou pessoais.
6. **Antes de um módulo novo ter ecrãs, faz-se a lista dos componentes que vai usar**,
   contra a tabela da secção 4. Serve para ver se algum componente novo é transversal
   (candidato a `ui/`) ou específico (fica no módulo).
7. **Componentes não recebem dados de outro household.** Isto é das APIs, mas a
   biblioteca não deve oferecer um seletor de entidades que não venha do household
   atual.

---

## 7. Decisões para o proprietário

Nenhuma decisão é tomada aqui. Cada uma tem recomendação para facilitar a resposta.

| Código | Decisão | Recomendação |
| --- | --- | --- |
| **D-M1** | Aceitar uma biblioteca de gráficos como dependência estrutural, e quando | Só quando um módulo com gráfico entrar em desenho (Treino ou Investimentos). Exige ADR. Antes disso, nenhuma |
| **D-M2** | Entrada de `DateField` em `ui/` | Sim. Cumpre a regra dos dois usos. Migrar os 6 campos sem `Field` no mesmo lote |
| **D-M3** | Regra «componente de domínio fica no módulo» (secção 6, pontos 1 e 2) | Aceitar. É regra de organização, sem efeito em código atual |
| **D-M4** | Política de ficheiros por nível, antes de `FileField` | Depende da política de documentos e do pipeline de ficheiros, que o roadmap já coloca como pré-requisito |

A decisão de dados médicos (política de retenção e permissões) já está bloqueada no
roadmap e não é duplicada aqui.

---

## 8. Relação com os outros documentos

- A **organização no monorepo** não muda com este documento. A análise está na
  branch de [`docs/rot-organizacao-monorepo-ui`](../plans/16-biblioteca-componentes-storybook.md)
  (PR #232, por integrar). Este documento não a repete.
- Os **contratos, estados e montantes** estão no [02](02-padroes-de-componente.md).
  Os candidatos da secção 5 usam esse contrato como referência.
- O **Storybook** não é tratado aqui. As *stories* de um componente de módulo seguem o
  [04](04-planeamento-storybook.md) e a regra 4 da secção 6.
- A **ordem dos lotes** continua no [05](05-plano-de-implementacao.md). Os candidatos
  `DateField` e `FileField`, se aprovados, entram como lotes novos nessa ordem; este
  documento não atribui números de lote.

---

## 9. Limitações desta versão

- Os módulos sem desenho próprio (Agenda, Médica, Treino, Património, Central de
  e-mails) estão descritos só pelo roadmap. As necessidades da secção 4 são hipóteses.
- A medição é por pesquisa de texto no código (`type="date"`, `type="file"`,
  `StatusBadge`). Não há análise de árvore de componentes nem execução da aplicação.
- Investimentos está em curso e a `InvestmentsPage.tsx` já existe. Não avaliei o
  estado real do módulo além do roadmap.
- O padrão de filtros (secção 5.1) mede marcação e modelo de dados pelo código. Não se
  viu a barra em ecrã estreito nem com leitor de ecrã; a execução da aplicação não foi feita.
- Os campos de pesquisa (secção 5.2) são medidos pelo código e pelos testes lidos; não se
  executaram testes nem se viu o comportamento em browser.

---

## 10. Continuidade

**Execução de 18/12/2026:** mapa de necessidades por módulo, medições de datas,
ficheiros, `StatusBadge` e gráficos, candidatos e decisões D-M1 a D-M4.

**Execução de 19/12/2026:** padrão de filtros e listas (secção 5.1). Decisão proposta:
não criar componente; alinhar a marcação primeiro (F1) e decidir a reposição (D-F1).
O único candidato da secção 5 que estava por medir passa a estar medido.

**Execução de 20/12/2026:** padrão de pesquisa de texto (secção 5.2). Decisão proposta:
não criar componente; marcação comum no lote P1, depois de D-F2, e decisão D-F3 sobre o atraso.

**Próxima execução, por ordem:**

1. Ao ler a resposta do proprietário a D-M2, confirmar o contrato de `DateField` no
   [02](02-padroes-de-componente.md) (secção 2 «Contratos de props») e propor o lote.
2. Se houver resposta a D-F1 ou D-F2, detalhar o lote F1 (lista de ecrãs, testes de
   regressão dos filtros e a marcação-alvo) ou o desenho da reposição.
3. Feito em 20/12 (secção 5.2). Sem resposta a D-F2, D-F3 ou D-M2, não há análise nova com
   valor imediato; confirmar primeiro essas respostas.
4. Só depois, se o módulo de Treino ou Investimentos entrar em desenho, rever D-M1.

**Não repetir:** a medição de componentes (01), os contratos (02), o contraste e os
testes (03), o Storybook (04) e o plano de lotes (05). Atualizar o plano mestre
[16](../plans/16-biblioteca-componentes-storybook.md) quando esta análise for integrada.
