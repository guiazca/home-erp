# F1-FIN — Estudo e Desenho do Vertical Financeiro

**Data:** 8 de agosto de 2026
**Mandato:** F1-FIN — descoberta, pesquisa de mercado e desenho funcional
**Estado:** entregue; orienta a implementação do módulo financeiro

---

## 1. Resumo executivo

O mercado de finanças pessoais está saturado de produtos que registam **o que
aconteceu**. Praticamente nenhum modela **o que deveria ter acontecido**, e por isso
nenhum consegue explicar a diferença entre os dois.

Essa é a lacuna, e é a proposta de valor do Home ERP.

Um produto típico diz: *"gastaste €120 em eletricidade."* O Home ERP deve dizer:
*"a fatura foi €120, mais 24% do que a média recente; cerca de 9 pontos vêm de maior
consumo e 13 de tarifa mais alta, que apareceu pela primeira vez em maio; o débito
bancário corresponde à fatura e não há duplicados. Aqui estão a fatura, o contrato, o
histórico e as contas."*

Para isso ser possível, três decisões estruturais têm de ser tomadas **agora**, no
modelo de dados, porque nenhuma delas se acrescenta depois sem reescrita:

1. **Contabilidade de partida dobrada simplificada.** Um evento económico com linhas
   de movimento, em vez de uma tabela `transactions` plana. É o que faz transferências,
   pagamento de fatura de cartão e parcelamentos funcionarem sem dupla contagem.
2. **A dimensão Expected.** Contratos, recorrências, faturas esperadas e parcelas
   futuras são entidades de primeira classe, não anotações. Sem elas não há
   "diferença" para calcular.
3. **Proveniência desde a primeira linha.** Original imutável, normalizado, corrigido
   por humano, derivado de regra, derivado de IA — separados desde o início.

### Recomendação de produto

Construir um **auditor financeiro doméstico**, não mais um registador de despesas. O
elemento central da experiência é a **Financial Inbox**: uma fila única do que precisa
de atenção humana. O sistema traz os problemas ao utilizador, em vez de o obrigar a
procurá-los.

### Revisão do MVP

O MVP herdado do F0 está **incompleto para validar o produto**. Faltavam-lhe
recorrências, cartões com fatura e as contas de consumo — sem estas três, o sistema
não responde a nenhuma das perguntas que justificam existir. Ver [secção 21](#21-mvp-revisto).

---

## 2. Metodologia

Pesquisa web em agosto de 2026, sobre documentação oficial, páginas de
funcionalidades, análises técnicas e discussões de utilizadores.

Distingo ao longo do documento quatro níveis, conforme exigido pelo mandato:

| Marca | Significado |
| --- | --- |
| **[F]** | Funcionalidade comprovadamente existente num produto |
| **[R]** | Reclamação ou opinião de utilizadores |
| **[I]** | Interpretação minha a partir do que li |
| **[P]** | Proposta para o Home ERP |

**Limitações honestas desta pesquisa.** Não instalei nem testei nenhum dos produtos.
As conclusões sobre funcionalidades vêm de documentação e de análises de terceiros,
não de uso direto. As reclamações de utilizadores vêm de análises que as agregam, não
de leitura primária dos fóruns. Nenhuma afirmação sobre um concorrente deve ser
tratada como verificada por mim.

---

## 3. Produtos estudados

### Comerciais, cloud

| Produto | Posicionamento | Notas |
| --- | --- | --- |
| **YNAB** | Zero-based budgeting, com filosofia imposta | **[F]** Aprofunda uma pergunta estreita: orçamento de base zero. **[I]** Muda comportamento em vez de apenas registar |
| **Monarch Money** | Rastreio abrangente, colaboração de casal | **[F]** Visibilidade partilhada, património líquido, planeamento de metas. **[I]** O mais próximo de um produto "familiar" |
| **Copilot Money** | Design e categorização automática | **[F]** Integra investimentos e património; **[F]** apenas iOS/macOS, sem Android nem web |
| **Rocket Money** | Deteção e cancelamento de subscrições | **[F]** Deteta subscrições indesejadas, alerta sobre saldo baixo e gasto anormal no cartão |
| **Simplifi** | Orçamento e fluxo de caixa | Concorrente direto do Monarch |

### Open-source e self-hosted

| Produto | Posicionamento | Notas |
| --- | --- | --- |
| **Firefly III** | Gestor financeiro completo com partida dobrada | **[F]** Modelo de contas Asset/Liability/Expense/Revenue; grupos, journals e transactions; budgets, bills, piggy banks, regras com triggers e ações |
| **Actual Budget** | Envelope budgeting, offline-first com sync | **[F]** Cada entrada é atribuída a uma categoria antes de poder ser gasta; registo rápido, relatórios de património e fluxo de caixa |
| **ezBookkeeping** | Alternativa leve | Menor âmbito |
| **Ghostfolio** | Rastreio de carteira de investimentos | Fora do escopo desta fase; relevante para o F2-INV |

### Nichos relevantes

| Categoria | Achado |
| --- | --- |
| Deteção de aumento de preço | **[F]** O Skwad usa tolerância de variância de 10% e histórico de 2 anos para aprender o valor típico de cada conta |
| Rastreio de consumo | **[F]** As melhores apps de energia deixam introduzir a tarifa para ver o custo e não só os kWh; algumas suportam tarifas por escalão e por hora do dia |
| Conciliação bancária | **[F]** Ferramentas profissionais usam correspondência aproximada por valor, data e descrição, com limiares configuráveis |

---

## 4. Matriz competitiva

Legenda: ● completo · ◐ parcial · ○ ausente · ? não verificado

| Capacidade | YNAB | Monarch | Copilot | Rocket | Firefly III | Actual | **Home ERP (alvo)** |
| --- | :-: | :-: | :-: | :-: | :-: | :-: | :-: |
| Gestão de contas | ● | ● | ● | ◐ | ● | ● | ● |
| Cartões com ciclo de fatura | ◐ | ◐ | ◐ | ◐ | ◐ | ◐ | ● |
| Transações | ● | ● | ● | ● | ● | ● | ● |
| Transferências sem dupla contagem | ● | ● | ● | ◐ | ● | ● | ● |
| **Parcelamentos como série única** | ○ | ○ | ○ | ○ | ◐ | ○ | ● |
| Conciliação bancária | ◐ | ◐ | ◐ | ○ | ● | ◐ | ● |
| Importação de ficheiros | ◐ | ◐ | ○ | ○ | ● | ● | ● |
| Contas recorrentes | ● | ● | ● | ● | ● | ● | ● |
| **Faturas com linhas e consumo** | ○ | ○ | ○ | ○ | ○ | ○ | ● |
| **Contratos como entidade** | ○ | ○ | ○ | ○ | ○ | ○ | ● |
| Subscrições | ◐ | ● | ● | ● | ◐ | ◐ | ● |
| Orçamento | ● | ● | ● | ◐ | ● | ● | ● |
| Metas | ● | ● | ◐ | ○ | ● | ● | ◐ |
| Previsão de fluxo de caixa | ◐ | ● | ◐ | ○ | ◐ | ● | ● |
| Património líquido | ○ | ● | ● | ◐ | ● | ● | ◐ |
| Alertas de divergência | ○ | ◐ | ◐ | ● | ○ | ○ | ● |
| **Explicação da divergência** | ○ | ○ | ○ | ○ | ○ | ○ | ● |
| **Auditoria contrato × fatura × banco** | ○ | ○ | ○ | ○ | ○ | ○ | ● |
| Documentos anexados | ○ | ◐ | ○ | ○ | ◐ | ○ | ● |
| Privacidade / self-hosting | ○ | ○ | ○ | ○ | ● | ● | ● |
| Automação por regras | ◐ | ◐ | ● | ◐ | ● | ◐ | ● |
| IA | ◐ | ◐ | ● | ● | ○ | ○ | ◐ |
| Multiutilizador familiar | ◐ | ● | ○ | ○ | ○ | ◐ | ● |

As linhas a **negrito** são onde o mercado está vazio. São o alvo.

### Commodity, diferenciador, mal resolvido

**Commodity** — obrigatório, sem vantagem competitiva: contas, transações,
categorias, orçamento mensal, listagens e filtros, gráficos de evolução.

**Mal resolvido pelo mercado:**
- Parcelamentos. **[I]** O modelo dominante do mercado anglo-saxónico não trata
  compra parcelada como série ligada a uma origem única — é uma lacuna cultural, não
  técnica, e afeta diretamente o utilizador-alvo.
- Cartões de crédito. **[I]** Quase todos tratam o pagamento da fatura como mais uma
  transação, deixando ao utilizador a tarefa de não a contar duas vezes.
- Faturas com estrutura interna. Nenhum produto estudado modela linhas de fatura,
  leituras de contador, tarifa por unidade, impostos e descontos separadamente.

**Vazio total — a oportunidade:**
- Contrato como entidade que gera expectativa financeira.
- Comparação a três níveis: contrato, fatura, banco.
- Explicação decomposta de uma variação: quanto foi preço, quanto foi consumo,
  quanto foi imposto.

---

## 5. O que o mercado faz bem

Vale a pena copiar o padrão, não a implementação.

1. **[F]** **Envelope budgeting do Actual e do YNAB.** Atribuir cada entrada a uma
   categoria antes de poder ser gasta é um mecanismo forte porque é uma restrição, não
   um relatório.
2. **[F]** **Partida dobrada do Firefly III.** Grupo → journals → transactions, com
   pelo menos duas linhas por evento. Resolve transferências e splits de raiz.
3. **[F]** **Regras com gatilhos e ações do Firefly III.** Determinísticas,
   reutilizáveis, aplicáveis retroativamente.
4. **[F]** **Deteção de subscrições do Rocket Money.** Encontra cobranças recorrentes
   que o utilizador esqueceu.
5. **[F]** **Variância com tolerância do Skwad.** Aprender o valor típico com histórico
   longo e só alertar acima de um limiar percentual evita a fadiga de alertas.
6. **[F]** **Colaboração do Monarch.** Finanças domésticas são de mais do que uma
   pessoa.
7. **[F]** **Tarifa configurável nas apps de energia.** Ver custo, não só consumo.

## 6. O que o mercado faz mal

1. **[R]** **Dependência de agregação bancária.** As ligações via Plaid partem-se com
   frequência, sobretudo em instituições pequenas, e exigem reautenticação constante.
   **[I]** Para um sistema self-hosted europeu, isto valida a decisão de começar por
   importação de ficheiros em vez de integração bancária.
2. **[R]** **Aumentos de preço sucessivos.** O YNAB passou de compra única de $60 para
   $50, $84, $99 e $109 por ano. **[I]** Um sistema próprio elimina esta categoria de
   risco por completo.
3. **[F]** **Fecho de plataformas.** O Mint foi encerrado, deixando os utilizadores a
   migrar. **[I]** O custo de confiar dados financeiros de uma década a um serviço de
   terceiros é real e já se materializou.
4. **[F]** **Aprisionamento de plataforma.** O Copilot é exclusivo de iOS e macOS.
5. **[R]** **Períodos de avaliação curtos** — sete dias não chegam para avaliar um
   sistema de orçamento.
6. **[I]** **Alertas sem explicação.** Assinalar que algo mudou sem dizer porquê
   transfere todo o trabalho de investigação para o utilizador.
7. **[I]** **Dashboards decorativos.** Gráficos que não respondem a nenhuma pergunta
   acionável.

## 7. Oportunidades para o Home ERP

Por ordem de valor:

| # | Oportunidade | Porquê o mercado não a serve |
| --- | --- | --- |
| 1 | **Auditoria contrato × fatura × banco** | Requer modelar o contrato, que nenhum produto faz |
| 2 | **Decomposição da variação** (preço vs consumo vs imposto) | Requer linhas de fatura e leituras, que ninguém guarda |
| 3 | **Financial Inbox** | Requer um conceito unificado de "precisa de atenção" |
| 4 | **Parcelamentos como série** | Lacuna cultural do mercado dominante |
| 5 | **Cartão sem dupla contagem, por construção** | Requer partida dobrada |
| 6 | **Conta esperada que não chegou** | Requer a dimensão Expected |
| 7 | **Privacidade total e ausência de subscrição** | Estrutural: são negócios SaaS |
| 8 | **Documento original ligado a cada valor** | Requer pipeline de ficheiros a sério |

---

## 8. Proposta de valor e princípios

> **O Home ERP sabe o que deveria acontecer financeiramente, observa o que
> aconteceu, encontra as diferenças e permite investigá-las — com os documentos, o
> histórico e as contas à vista.**

### Princípios do produto

1. **Explicar, não apenas assinalar.** Um alerta sem causa provável e sem evidência
   não é entregue.
2. **Observar, nunca executar.** O sistema não paga, não move dinheiro, não cancela
   contratos. Coerente com o [Artigo 6 da Constituição](../constitution/01-project-constitution.md).
3. **O original é sagrado.** Nada apaga ou reescreve o que veio da fonte.
4. **Determinístico antes de probabilístico.** Regras explicáveis primeiro; IA só
   onde as regras não chegam.
5. **A fila é o produto.** Se algo precisa de atenção, aparece na Financial Inbox.
6. **Registar é barato, auditar é o valor.** Lançar uma despesa não pode exigir
   quinze campos.
7. **Nada de números órfãos.** Todo o valor mostrado tem de ser rastreável até à sua
   origem.

---

## 9. Expected × Actual × Difference

Este é o conceito organizador de todo o módulo.

```
EXPECTED                    ACTUAL                     DIFFERENCE
o que deveria acontecer     o que aconteceu            porquê diferem

Contrato: €39,99/mês        Fatura: €47,99             +€8,00
Recorrência: dia 8          Débito: dia 8              conforme
Orçamento: €300             Gasto: €412                +€112
Parcela 4/10: €600          Débito: €600               conforme
Conta da água: ~dia 5       (nada)                     EM FALTA há 9 dias
```

### As três dimensões no modelo

| Dimensão | Entidades que a materializam |
| --- | --- |
| **Expected** | `Contract`, `RecurringRule`, `ExpectedCharge`, `Installment`, `BudgetLine` |
| **Actual** | `Transaction` + `Posting`, `Bill`, `BillLine`, `ImportedRecord` |
| **Difference** | `Discrepancy`, `ReviewItem`, `Alert` |

**A dimensão Expected é o que quase nenhum concorrente tem.** É também a mais fácil
de esquecer no arranque, porque no primeiro mês não produz nada visível — só ganha
valor com histórico. Tem de entrar cedo por isso mesmo.

### Tipos de divergência a detetar

| Tipo | Sinal | Exemplo |
| --- | --- | --- |
| Aumento de valor | Actual > Expected acima do limiar | Internet €47,99 vs €39,99 |
| Aumento de tarifa | Preço por unidade subiu | €0,168/kWh vs €0,149 |
| Aumento de consumo | Quantidade subiu, tarifa igual | 289 kWh vs 241 |
| Cobrança nova | Linha de fatura inédita | "Taxa de gestão" |
| Desconto desaparecido | Linha negativa que deixou de aparecer | Desconto de fidelização |
| Duplicado provável | Mesmo valor e beneficiário em janela curta | €32,90 duas vezes em 48h |
| **Ausência** | Expected sem Actual após a tolerância | Água não chegou |
| Fora do ciclo | Cobrança em mês inesperado | Anuidade em mês errado |
| Divergência de pagamento | Banco ≠ fatura | Débito €49,99, fatura €39,99 |
| Divergência contratual | Fatura ≠ contrato | Fatura €47,99, contrato €39,99 |

A **ausência** é a mais valiosa e a que o mercado não deteta, porque exige saber o
que era esperado.

---

## 10. Modelo financeiro nuclear

### A decisão estrutural: partida dobrada simplificada

O mandato exige separar **evento económico**, **movimentação financeira** e **forma de
pagamento**. Uma tabela `transactions` plana não consegue exprimir isso.

**[P] Decisão:** cada evento económico é uma `Transaction` com duas ou mais linhas
`Posting`. A soma das linhas de uma transação é sempre **zero**.

```
Transaction (evento económico)
  ├── Posting  conta A   −100,00
  └── Posting  conta B   +100,00
                        ────────
                          0,00   ← invariante verificado em base de dados
```

Esta única decisão resolve quatro problemas de uma vez:

**Transferência entre contas próprias.** Duas linhas entre duas contas de ativo.
Nenhuma toca numa categoria de despesa, portanto não aparece em nenhum relatório de
gastos — sem regras especiais e sem exceções no código.

```
Transfer  Conta Corrente −500,00
          Poupança       +500,00      →  não é receita nem despesa, por construção
```

**Compra com cartão.** A despesa acontece na compra, contra o passivo do cartão.

```
Compra    Despesa:Alimentação  +85,40
          Cartão (passivo)     −85,40
```

**Pagamento da fatura.** Liquida o passivo. **Não toca em nenhuma categoria de
despesa**, logo não pode ser contada como segunda despesa.

```
Pagamento Cartão (passivo)     +420,00
          Conta Corrente      −420,00
```

**Compra parcelada.** A obrigação total nasce de uma vez; cada parcela liquida uma
fatia.

O mandato pede que o pagamento da fatura não gere segunda despesa. Com partida
dobrada isso não é uma regra que se possa esquecer — é **impossível de violar**, porque
a linha do pagamento não tem categoria de despesa.

### Tipos de conta

| Tipo | Natureza | Exemplos |
| --- | --- | --- |
| `asset` | Ativo | Conta corrente, poupança, dinheiro, carteira digital |
| `liability` | Passivo | Cartão de crédito, empréstimo, financiamento |
| `income` | Origem | Salário, rendimentos, reembolsos |
| `expense` | Destino | Alimentação, moradia, transporte |

**[I]** É o modelo do Firefly III, e é o correto. Categorias de despesa como contas
faz a partida dobrada fechar sem tabelas auxiliares.

### Alternativa considerada e recusada

**Tabela `transactions` plana com `type` e `related_transaction_id`.** Mais simples de
arrancar. Recusada porque cada relatório passa a precisar de saber excluir
transferências e pagamentos de fatura, e cada consulta nova é uma oportunidade de
esquecer essa exclusão. O erro seria silencioso e apareceria como números errados.

---

## 11. Cartões de crédito

### Modelo mental

Um cartão é uma **conta de passivo** com um **ciclo**. O saldo é o que se deve.

| Entidade | Papel |
| --- | --- |
| `Card` | Limite, dia de fecho, dia de vencimento, conta de pagamento |
| `CardStatement` | Um ciclo: período, fecho, vencimento, total, estado |
| Compra | `Transaction` cujas linhas tocam o passivo do cartão |
| Pagamento | `Transaction` entre conta de ativo e o passivo |

### A regra de alocação — no domínio, não no ecrã

Uma compra entra na fatura cujo período a contém. Formalmente, dada a data da compra
e o dia de fecho:

```
se dia_da_compra <= dia_de_fecho  →  fatura que fecha neste mês
senão                             →  fatura que fecha no mês seguinte
```

**Casos-limite que o mercado costuma falhar:**

- Fecho a 31 num mês de 30 dias → usar o último dia do mês.
- Vencimento no mês seguinte ao fecho → a fatura que fecha a 25 de agosto vence a 8
  de setembro; ambos os campos são necessários.
- Compra em data anterior ao lançamento pelo banco → prevalece a data da compra, com
  a data de lançamento guardada à parte.
- Estorno depois do fecho → entra na fatura seguinte, com ligação à compra original.

**[P]** Esta lógica vive numa função pura do domínio, com testes exaustivos de
fronteira. O mandato é explícito: não pode depender do JavaScript de um ecrã.

### Limite disponível

```
limite_disponível = limite − saldo_em_aberto − compras_do_ciclo_atual
```

Incluindo parcelas futuras já comprometidas.

---

## 12. Parcelamentos

Requisito explícito do mandato e lacuna do mercado.

```
InstallmentPlan                    ← a compra, registada UMA vez
  valor original      6.000,00
  parcelas                  10
  valor da parcela       600,00
  primeira               2026-09
  periodicidade        mensal
  cartão/conta
  │
  ├── Installment 1/10  600,00  paga
  ├── Installment 2/10  600,00  paga
  ├── Installment 3/10  600,00  ← fatura atual
  └── ...  4/10 a 10/10         ← Expected, entram no fluxo previsto
```

### Comportamento exigido

| Operação | Efeito |
| --- | --- |
| Editar uma parcela | Só essa; as restantes ficam |
| Editar futuras | Da parcela N em diante |
| Cancelar futuras | Marca canceladas, preserva as pagas |
| Antecipar | Liquida parcelas futuras numa data anterior |
| Estorno | Reverte parcelas não pagas, com rasto |
| Ver série | Todas as parcelas com origem comum |

### Detalhes que o desenho tem de resolver

- **Arredondamento.** €1.000 em 3 parcelas não dá três valores iguais. O resíduo é
  distribuído uma unidade mínima de cada vez pelas **últimas** parcelas.

  A primeira implementação somava todo o resíduo na última parcela. Um teste de
  propriedade mostrou que isso se degrada: €100 em 7 dava uma última parcela quatro
  cêntimos acima das outras, e a diferença cresce com o número de parcelas.
  Distribuindo, a diferença entre a maior e a menor parcela é sempre, no máximo, uma
  unidade mínima da moeda.

  ```
  1000,00 em 3  →  333,33 · 333,33 · 333,34
   100,00 em 7  →  14,28 · 14,28 · 14,28 · 14,29 · 14,29 · 14,29 · 14,29
  ```

  Divisões impossíveis são **recusadas**: €0,03 em 24 parcelas produziria vinte e três
  parcelas de zero, e uma linha de valor zero é rejeitada pela base de dados. Falhar
  cedo, com mensagem, é melhor do que falhar na constraint.
- **Juros.** Guardar valor original e total financiado em separado; a diferença é
  encargo, não consumo.
- **As parcelas futuras são Expected**, não Actual. Contam para o fluxo previsto e
  para o comprometimento, nunca para o gasto realizado.

---

## 13. Contas de consumo e o mapa histórico

Aqui está a maior diferenciação do produto.

### Porque uma fatura não é uma transação

Uma fatura de eletricidade de €119,30 não é um número. É:

```
Fatura de eletricidade — maio de 2026
  Período: 01-05 a 31-05
  Leitura anterior:  12.480 kWh
  Leitura atual:     12.769 kWh
  Consumo:              289 kWh
  ├── Energia    289 kWh × €0,1684  =  €48,67
  ├── Potência    31 dias × €0,4521 =  €14,02
  ├── Taxas fixas                   =  €12,88
  ├── Desconto fidelização          =  −€8,00
  └── IVA                           =  €51,73
                                      ────────
                                      €119,30
```

Sem esta estrutura é impossível dizer se a conta subiu por consumo ou por tarifa. Com
ela, é aritmética simples.

### Decomposição da variação

Dada uma fatura atual e uma base de comparação, com quantidade `q`, preço `p` e
impostos `t`:

```
Δ total   = (q₁p₁ + t₁) − (q₀p₀ + t₀)

Δ consumo = (q₁ − q₀) × p₀          ← quanto seria se o preço não mudasse
Δ preço   = (p₁ − p₀) × q₁          ← quanto seria se o consumo não mudasse
Δ impostos= t₁ − t₀
```

Aplicado ao exemplo do mandato — aumento de 24%, com 9 pontos de consumo, 13 de preço
e 2 de impostos — é exatamente esta decomposição.

**[P]** Esta é a funcionalidade que nenhum concorrente tem e que sozinha justifica o
produto.

### Mapa histórico

```
ELETRICIDADE                    2026

Mês    Valor      Consumo   €/kWh    Variação
Jan    €82,10     241 kWh   0,1490      —
Fev    €78,40     229 kWh   0,1490    −4,5%
Mar    €91,20     268 kWh   0,1490   +16,3%   consumo
Abr    €95,80     271 kWh   0,1490    +5,0%   consumo
Mai   €119,30     289 kWh   0,1684   +24,5%   preço +13pp, consumo +9pp
Jun   €121,40     294 kWh   0,1684    +1,8%
```

**[I]** As apps de energia deixam introduzir a tarifa para converter kWh em custo. Vão
na direção certa mas param antes: nenhuma liga isso à fatura real, ao contrato e ao
débito bancário.

### Faltas de dados

Nem toda a fatura traz leituras. O modelo tem de aceitar faturas parciais — só valor
total — e degradar a análise em consonância: sem consumo, só é possível comparar
valores; sem tarifa, não é possível separar preço de consumo. **O sistema diz o que não
consegue concluir em vez de inventar.**

---

## 14. Contratos e a auditoria a três níveis

### Contrato como entidade de primeira classe

```
Provider  →  Contract  →  Bill  →  Payment  →  Transaction/Posting
                ↓          ↓
            Document   Document
```

`Contract` guarda: fornecedor, serviço, início, fim, fidelização, renovação, valor
contratado, descontos e sua duração, periodicidade, forma de pagamento, aviso prévio
de cancelamento, estado e documento original.

**O contrato gera Expected.** É a ponte entre "o que assinei" e "o que me cobram".

### A auditoria a três níveis

```
Nível 1 — CONTRATO   o que deveria ser cobrado    €39,99
Nível 2 — FATURA     o que foi faturado           €47,99
Nível 3 — BANCO      o que foi debitado           €47,99
```

Três comparações, três diagnósticos distintos:

| Contrato | Fatura | Banco | Diagnóstico |
| --- | --- | --- | --- |
| 39,99 | 39,99 | 39,99 | Conforme |
| 39,99 | **47,99** | 47,99 | **Divergência contratual** — o fornecedor faturou acima do contratado |
| 39,99 | 39,99 | **49,99** | **Divergência de pagamento** — o débito não corresponde à fatura |
| 39,99 | 47,99 | **39,99** | Faturado a mais, debitado o correto — verificar acerto |
| 39,99 | 39,99 | — | **Pagamento não localizado** |
| 39,99 | — | 39,99 | **Débito sem fatura** |

**[P]** Cada linha destas é um tipo de `Discrepancy` com mensagem própria, evidência
ligada e ação sugerida.

**Causa provável.** No exemplo dos €8, o sistema deve conseguir dizer: *"desconto de
€8,00 presente nas últimas 12 faturas deixou de aparecer; primeira ocorrência em
agosto de 2026"* — porque tem as linhas de fatura para o demonstrar.

### Limite deliberado

Não construir gestão jurídica de contratos. O contrato existe para **gerar
expectativa financeira e guardar o documento**. Cláusulas, renovações automáticas
complexas e obrigações legais ficam fora.

---

## 15. Importação, deduplicação e conciliação

### Pipeline

```
ficheiro original  →  registo original (imutável)  →  normalização
     →  deduplicação  →  pré-visualização  →  CONFIRMAÇÃO HUMANA  →  persistência
```

**Nada é persistido como transação antes da confirmação.** Requisito explícito do
mandato e do invariante I8.

O ficheiro é guardado sempre, com hash SHA-256, mesmo que a importação seja
abandonada.

### Formatos, por ordem

| Ordem | Formato | Justificação |
| --- | --- | --- |
| 1 | **CSV** | Universal; todo o banco exporta; mapeamento de colunas configurável |
| 2 | **OFX/QFX** | **[F]** Estruturado, com identificador único de transação (`FITID`) — o melhor sinal de deduplicação que existe. Há bibliotecas TypeScript maduras |
| 3 | XLSX | Conveniência |
| 4 | CAMT.053 / MT940 | **[I]** Padrão europeu; relevante mas raramente acessível a particulares |
| 5 | PDF | Requer OCR; fora do MVP |

**[P]** Começar por CSV, com OFX logo a seguir — o `FITID` do OFX resolve a
deduplicação de forma exata, o que o CSV nunca permite.

### Deduplicação

Sinais, do mais forte ao mais fraco:

| Sinal | Força | Notas |
| --- | --- | --- |
| Identificador externo (`FITID`) | **Exata** | Quando existe, decide sozinho |
| Hash do ficheiro + posição na linha | Alta | Deteta reimportação do mesmo ficheiro |
| Conta + data + valor + descrição normalizada | Média | Fingerprint do CSV |
| Conta + valor + janela de dias | Baixa | Apenas sugestão |

Classificação: **duplicado exato**, **provável duplicado**, **movimento distinto**.

**Nunca excluir silenciosamente.** Um provável duplicado é mostrado antes da
confirmação, com os dois registos lado a lado.

**Armadilha real:** duas cobranças legítimas iguais no mesmo dia — dois cafés de
€2,50 — não são duplicado. Por isso a heurística sugere e o humano decide.

### Conciliação

**[F]** As ferramentas profissionais usam correspondência aproximada por valor, data e
descrição, com limiares configuráveis — janela de datas, tolerância de valor, limiar
de semelhança de texto — e relatam taxas de correspondência automática muito
superiores à correspondência exata.

**[P] Pontuação proposta:**

| Critério | Peso | Regra |
| --- | --- | --- |
| Valor | 50 | Exato: 50. Dentro da tolerância: proporcional. Diferente: 0 |
| Data | 25 | Mesmo dia: 25. Decresce até ±3 dias |
| Beneficiário | 15 | Semelhança de texto normalizado |
| Referência | 10 | Correspondência exata de referência |

| Pontuação | Estado | Comportamento |
| --- | --- | --- |
| ≥ 90 | Correspondência forte | Sugerida, pré-selecionada, **nunca aplicada sozinha** |
| 60–89 | Possível correspondência | Sugerida para revisão |
| < 60 | Não encontrado | Fica na fila |
| Valor difere | Divergente | Mostra a diferença |

**Nunca aplicar uma correspondência automaticamente.** O mandato é explícito e o
princípio de observar-não-executar também.

Operações do utilizador: aceitar, rejeitar, corrigir, **dividir** — um débito que
cobre duas faturas — **combinar** e **desfazer**. Toda a conciliação é auditada e
reversível.

### Transferências na importação

Uma transferência aparece **duas vezes** no extrato: saída na conta A e entrada na
conta B, possivelmente em ficheiros e dias diferentes.

**[P]** Deteção por valor simétrico entre duas contas do household dentro de uma
janela de dias, oferecida como sugestão de fusão numa única transferência. Considerar
diferenças de data, taxas e câmbio — uma transferência internacional não tem valores
simétricos.

---

## 16. Motor de regras

Determinístico, explicável, versionado. **Antes de qualquer IA.**

```
QUANDO  descrição contém "NETFLIX"
ENTÃO   categoria = Assinaturas/Streaming
        beneficiário = Netflix
```

```
QUANDO  fornecedor = X
E       valor > média_6_meses × 1,15
ENTÃO   sinalizar aumento
```

```
QUANDO  cobrança recorrente esperada não ocorreu até vencimento + 5 dias
ENTÃO   criar divergência "ausência"
```

Cada regra tem identificador, versão, explicação, evidência e resultado reproduzível.
Um resultado de regra é `RULE_DERIVED`, distinto de `USER_CORRECTED` — se o utilizador
corrigir, a regra não volta a sobrepor-se.

### Deteção de anomalias — sem IA

**[F]** O Skwad usa tolerância de 10% e histórico de 2 anos. **[P]** Para o Home ERP:

| Método | Uso |
| --- | --- |
| Mês anterior | Variação imediata |
| Média móvel de 3 e 6 meses | Tendência |
| Mesmo mês do ano anterior | Sazonalidade — aquecimento no inverno |
| Mediana e desvio absoluto | Robusto a valores extremos |
| Mínimo e máximo históricos | Contexto |
| Limiar configurável por categoria | A eletricidade varia mais que a internet |

**A sazonalidade é crítica.** Uma conta de eletricidade em janeiro é naturalmente
superior à de julho. Comparar apenas com o mês anterior gera falsos positivos todos os
invernos — e alertas falsos treinam o utilizador a ignorar alertas.

**Arranque a frio.** Com menos de três meses de histórico não há base para anomalia. O
sistema deve dizer *"ainda sem histórico suficiente"* em vez de alertar com ruído.

---

## 17. Financial Inbox e alertas

**[P]** O elemento central da experiência.

```
PRECISA DE ATENÇÃO                                    12

⚠  Internet — preço aumentou €8,00/mês
   Desconto de fidelização deixou de aparecer.
   Primeira ocorrência: agosto de 2026.
   [Ver fatura] [Ver contrato] [Aceitar] [Contestar]

⚠  Eletricidade — 21% acima da média de 6 meses
   +9pp consumo, +13pp tarifa.
   [Ver decomposição] [Ver histórico]

⏳ Água — conta habitualmente recebida até dia 5, ainda não apareceu
   [Registar manualmente] [Adiar] [Ignorar este mês]

⚠  Cartão — possível cobrança duplicada de €32,90
   Dois débitos idênticos em 48 horas.
   [São diferentes] [É duplicado]

○  Seguro automóvel — renovação em 28 dias
○  8 transações por categorizar
```

Tudo o que precisa de intervenção entra numa fila: por categorizar, conciliação
pendente, documento novo, possível duplicado, conta divergente, contrato a expirar,
subscrição nova, dado extraído por confirmar.

**Objetivo:** o utilizador não procura problemas espalhados pelo sistema; o sistema
traz os problemas até ele.

Cada item tem severidade, evidência, impacto financeiro estimado, ações possíveis,
estado, quem resolveu e como.

**Risco principal — fadiga de alertas.** Se a fila estiver sempre cheia de ruído, é
ignorada e o produto perde o seu valor central. Mitigações: limiares configuráveis,
adiar e ignorar como ações de primeira classe, agrupamento por fornecedor, e a regra
de que **um alerta sem causa provável e sem evidência não é entregue**.

---

## 18. Fluxo de caixa, orçamento e metas

### Fluxo de caixa

Distinção rigorosa entre realizado e previsto:

```
Saldo atual                    €4.800     realizado
Receitas previstas            +€3.200     previsão — salário recorrente
Contas comprometidas          −€2.150     conhecido — faturas e recorrências
Cartões previstos             −€1.100     conhecido — faturas em aberto + parcelas
Outras despesas estimadas       −€850     estimativa — média histórica
                              ────────
Saldo projetado                €3.900
```

**Toda a previsão declara as suas premissas.** Uma linha marcada como estimativa nunca
é apresentada com a mesma confiança que uma parcela conhecida.

O valor real está no aviso antecipado: *"a 28 de agosto, considerando tudo o que já
está previsto, esta conta fica a €-180."*

### Orçamento

**[P]** Nem envelope puro nem zero-based imposto. **Limites por categoria com a noção
de comprometido**, que nenhum dos dois modelos clássicos tem:

```
Alimentação        planeado €600
                   realizado €412
                   comprometido €0
                   disponível €188      69% usado

Moradia            planeado €1.200
                   realizado €0
                   comprometido €1.150   ← renda e condomínio por pagar
                   disponível €50        96% comprometido
```

**[I]** O YNAB e o Actual impõem uma disciplina forte que funciona para quem a
adota; **[R]** é também a razão de muitos abandonarem. Para um sistema doméstico
mantido por uma pessoa, um orçamento que informa vale mais do que um que exige
cerimónia mensal. **Comprometido** é a coluna que falta nos produtos existentes e que
o modelo Expected torna trivial.

### Metas

Progresso calculado a partir de contas e saldos reais. **Nunca criar transações
fictícias** para representar dinheiro reservado — isso corromperia os saldos, que são
a base de tudo o resto.

---

## 18-B. Multimoeda e multipaís

**Requisito do proprietário, incorporado no modelo antes da primeira migration.**
Contas internacionais são o **cenário normal**, não uma exceção. Nunca existirão
campos como `is_foreign_account` ou `foreign_currency`.

### Cenários a suportar

Conta corrente em Portugal em EUR, conta no Brasil em BRL, conta nos EUA em USD,
conta digital em GBP, cartões emitidos em países diferentes, e transferências entre
todas elas.

### Regra fundamental: o original nunca é descartado

```
Compra:  USD 100,00

Guardado:
  valor original    100,00
  moeda original    USD          ← nunca substituído
  valor convertido   92,15
  moeda convertida  EUR          ← adicional, nunca em vez do original
  taxa            0,9215
  data da taxa    2026-08-08
  fonte da taxa   manual | provedor
```

**[P]** Toda a `Posting` carrega montante e moeda próprios. A conversão é sempre um
campo adicional, nunca uma substituição.

### Taxas de câmbio

`ExchangeRate` regista moeda de origem, moeda de destino, taxa, data, fonte, e se foi
automática ou introduzida manualmente. **As taxas históricas são preservadas.**

**Nunca recalcular movimentos históricos com a cotação atual.** Uma compra de 2025
mantém a taxa aplicável ao evento. Recalcular retroativamente faria o património
passado mudar sozinho — o que destrói a confiança em qualquer relatório histórico.

### Moeda de consolidação

Configurável por household. O dashboard mostra os valores na moeda original **e** um
consolidado explicitamente identificado como aproximado:

```
Conta Portugal    EUR  5.000,00
Conta Brasil      BRL 20.000,00
Conta EUA         USD  3.000,00
                  ─────────────
Consolidado      ≈EUR  11.930,00   taxas de 2026-08-08
```

**Nunca somar moedas diferentes sem conversão explícita e datada.**

### Transferência internacional

Uma única operação, com valor enviado, moeda enviada, valor recebido, moeda recebida,
taxa, tarifa, instituição intermediária, data e referência.

Continua a **não ser receita nem despesa** — mas a tarifa e o spread cambial explícito
**são** custos financeiros reais e vão para linhas próprias:

```
Transferência internacional
  Conta EUR          −1.000,00 EUR
  Conta BRL          +6.180,00 BRL     taxa 6,25
  Despesa:Tarifas       −12,00 EUR
  Despesa:Spread        −68,00 EUR     diferença face à taxa de referência
```

### Cartões internacionais

Um cartão tem país emissor e **moeda de faturação**. Uma compra pode ocorrer em moeda
diferente da fatura:

```
Compra          USD 100,00
Lançado na fatura EUR 92,15
Taxa                0,9215
Taxa de câmbio do emissor  EUR 1,84    ← custo, não consumo
Data da conversão   2026-08-10          ← difere da data da compra
```

A data da conversão difere frequentemente da data da compra. Ambas são guardadas.

### Identificadores bancários

**Não são campos globais obrigatórios.** IBAN, BIC/SWIFT, routing number, agência,
número de conta e identificadores locais variam por país. Estrutura extensível, com
validação por país quando conhecida.

São dados sensíveis de nível 3 — mascarados na interface e fora dos logs.

### Timezone e datas

Cada instituição pode ter timezone próprio. **Não assumir que a data recebida de uma
instituição estrangeira pertence ao timezone do utilizador.**

Preservar, quando disponíveis e separadamente: timestamp original, timezone original,
data contabilística, data de processamento e data de liquidação. São datas diferentes
e a conciliação depende de as distinguir.

### Importação por adapters

Os importadores são adapters por formato e instituição, sem acoplamento a bancos de um
país específico. Adicionar CAMT, MT940 ou Open Banking europeu não deve tocar no
domínio financeiro.

### Consolidação e relatórios

Filtros por país, moeda e instituição. Exposição cambial:

```
EUR  55%     BRL  25%     USD  20%
```

Todo o relatório distingue moeda original, moeda de consolidação, taxa utilizada e
data da taxa. Valores convertidos são **explicitamente identificados** na interface.

### Formatação

A lógica financeira nunca depende de formatos visuais. Persistência em tipos
apropriados; formatação por locale apenas na apresentação — `1 234,56 €` em Portugal,
`R$ 1.234,56` no Brasil, `$1,234.56` nos EUA.

---

## 19. Modelo conceptual

```
Household
 ├── FinancialAccount ──── Institution
 │     ├── type: asset | liability | income | expense
 │     └── Card ──── CardStatement
 │
 ├── Transaction  (evento económico)
 │     ├── Posting[]  (≥2, soma = 0)
 │     ├── Category / Subcategory
 │     ├── Merchant
 │     ├── Attachment[] ──── FileObject
 │     └── TransactionRevision[]
 │
 ├── InstallmentPlan ──── Installment[]
 │
 ├── RecurringRule ──── ExpectedCharge[]
 │
 ├── Provider
 │     └── Contract ──── ContractTerm[]
 │           └── Bill ──── BillLine[]
 │                 └── ConsumptionReading
 │
 ├── ImportBatch
 │     ├── ImportedRecord[]  (RAW, imutável)
 │     └── FileObject
 │
 ├── Reconciliation ──── ReconciliationMatch[]
 ├── CategorizationRule
 ├── Budget ──── BudgetLine[]
 ├── Goal
 ├── Discrepancy ──── Evidence[]
 ├── ReviewItem   (Financial Inbox)
 └── AuditEvent
```

### Níveis de proveniência, obrigatórios em todo o dado derivado

`RAW` → `NORMALIZED` → `USER_CORRECTED` → `RULE_DERIVED` → `AI_DERIVED`

Nunca misturados em silêncio. Uma correção humana prevalece sobre uma regra; uma regra
prevalece sobre IA; nada prevalece sobre o `RAW`.

---

## 20. UX e dashboard

### Fluxos essenciais

**Primeiro acesso:** criar household → primeira conta → saldo inicial → opcionalmente
importar extrato → revisão → dashboard.

**Lançamento rápido:** três campos visíveis — valor, descrição, categoria. Data
assume hoje, conta assume a predefinida. Tudo o resto atrás de "mais opções".
**[P]** O mandato é explícito: uma despesa simples não pode exigir quinze campos.

**Importação:** conta → upload → pré-visualização com mapeamento → duplicados
assinalados → confirmação → conciliação → revisão.

**Investigação:** alerta → causa provável → evidência → histórico → contrato →
fatura → transação → resolução. **Este fluxo é o produto.**

### Dashboard

Cada componente responde a uma pergunta. Se não responder, não entra.

| Prioridade | Componente | Pergunta |
| --- | --- | --- |
| **Primária** | Financial Inbox | O que precisa de mim? |
| **Primária** | Saldo total e por conta | Quanto temos? |
| **Primária** | A vencer em 30 dias | Quanto está comprometido? |
| **Primária** | Resultado do mês | Estamos a ganhar ou a perder? |
| Secundária | Faturas de cartão | Quanto devemos? |
| Secundária | Orçamento por categoria | Estamos dentro? |
| Secundária | Maiores variações | O que mudou? |
| Secundária | Saldo projetado | Vamos ficar negativos? |
| **Página própria** | Evolução histórica, mapas de consumo, relatórios | — |

---

## 21. MVP revisto

O MVP herdado do F0 **não valida o produto**. Sem recorrências, cartões com fatura e
contas de consumo, o sistema não responde a nenhuma das perguntas que justificam
existir — seria mais um registador de despesas, exatamente o que se decidiu não
construir.

### MVP obrigatório

| Área | Conteúdo |
| --- | --- |
| Fundação | Contas, instituições, categorias, beneficiários |
| Núcleo | Transações com partida dobrada, transferências |
| **Cartões** | Cartões, ciclos, faturas, alocação de compras, pagamento sem dupla contagem |
| **Parcelamentos** | Série ligada a origem única, parcelas futuras no previsto |
| **Recorrências** | Regras e cobranças esperadas |
| Importação | CSV com pré-visualização, deduplicação e confirmação |
| Conciliação | Sugestões pontuadas, aceitar e rejeitar |
| **Contas de consumo** | Faturas com linhas, leituras, tarifa, mapa histórico |
| **Divergências** | Comparação determinística e alertas explicados |
| Inbox | Fila unificada de revisão |
| Dashboard | Componentes primários |
| Orçamento | Limites por categoria com comprometido |
| Fluxo de caixa | Realizado e previsto |
| Documentos | Anexos com storage local abstraído |
| Auditoria | Trilha das operações financeiras |
| Operação | Seed de demonstração, backup e restore testado |

### MVP+

Contratos completos com auditoria a três níveis, OFX, deteção automática de
subscrições, regras de categorização configuráveis pelo utilizador, exportação,
notificações, sazonalidade na deteção de anomalias.

### Pós-MVP

Orçamentos avançados, metas ligadas a carteiras, multi-moeda na interface, PWA,
MFA, XLSX, relatórios personalizados.

### Futuro

OCR de faturas, extração assistida de contratos, IA explicativa, pesquisa semântica,
integração bancária, CAMT/MT940, património e investimentos (F2-INV).

### Rejeitado

Execução de pagamentos, cancelamento automático de contratos, gestão jurídica de
contratos, previsão por IA sem base determinística, agregação bancária no MVP,
aplicação móvel nativa.

---

## 22. Matriz de prioridade

Valor, frequência e prevenção de perda em 1–5; esforço e risco em 1–5, onde mais é
pior. Prioridade = (valor + frequência + prevenção) − (esforço + risco).

| Funcionalidade | Valor | Freq | Perda | Esf | Risco | **P** |
| --- | :-: | :-: | :-: | :-: | :-: | :-: |
| Contas e transações com partida dobrada | 5 | 5 | 3 | 3 | 2 | **8** |
| Cartões com fatura | 5 | 5 | 4 | 3 | 3 | **8** |
| Importação CSV com deduplicação | 5 | 4 | 5 | 3 | 3 | **8** |
| Parcelamentos | 5 | 4 | 4 | 3 | 2 | **8** |
| Recorrências e cobranças esperadas | 5 | 5 | 4 | 2 | 2 | **10** |
| Contas de consumo com linhas | 5 | 3 | 5 | 4 | 3 | **6** |
| Deteção de divergências | 5 | 4 | 5 | 3 | 3 | **8** |
| Financial Inbox | 5 | 5 | 3 | 2 | 2 | **9** |
| Conciliação | 4 | 4 | 4 | 4 | 3 | **5** |
| Fluxo de caixa previsto | 5 | 4 | 4 | 3 | 2 | **8** |
| Orçamento com comprometido | 4 | 4 | 3 | 2 | 2 | **7** |
| Contratos e auditoria a três níveis | 5 | 2 | 5 | 4 | 3 | **5** |
| Documentos anexados | 3 | 3 | 2 | 2 | 3 | **3** |
| OFX | 3 | 2 | 4 | 2 | 2 | **5** |
| Metas | 3 | 2 | 1 | 2 | 1 | **3** |
| IA explicativa | 4 | 2 | 2 | 5 | 5 | **-2** |
| Integração bancária | 4 | 3 | 3 | 5 | 5 | **0** |

**[I]** As recorrências lideram por serem baratas e habilitarem tudo o resto: o
previsto, o comprometido, a ausência e a Financial Inbox. A IA e a integração bancária
ficam em último por relação custo-risco, o que confirma as decisões do Gate 0.

---

## 23. Riscos e segurança

| Risco | Impacto | Mitigação |
| --- | --- | --- |
| Fadiga de alertas | Alto — mata o produto | Limiares, adiar/ignorar, agrupar, exigir evidência |
| Sazonalidade a gerar falsos positivos | Alto | Comparar com o mesmo mês do ano anterior |
| Conciliação demasiado agressiva | Alto | Nunca aplicar automaticamente |
| Modelo plano em vez de partida dobrada | Crítico | Decidido agora; não é retroativo |
| Erro de arredondamento em parcelas | Alto | Diferença na última parcela, testada |
| Complexidade a bloquear o registo diário | Alto | Divulgação progressiva; três campos |
| Contas de consumo sem dados suficientes | Médio | Degradar a análise e dizê-lo |
| Arranque a frio sem histórico | Médio | "Sem histórico suficiente" |

### Segurança específica do financeiro

Além dos [invariantes gerais](../constitution/03-security-invariants.md): números de
cartão mascarados, **CVV nunca armazenado**, nenhuma credencial bancária guardada,
montantes fora dos logs, documentos com acesso autorizado por household, e nenhum dado
bancário real em testes.

---

## 24. Decisões recomendadas

| # | Decisão | Recomendação |
| --- | --- | --- |
| 1 | Modelo de transações | **Partida dobrada simplificada**: `Transaction` + `Posting[]`, soma zero |
| 2 | Categorias | Contas de tipo `income`/`expense`, à maneira do Firefly III |
| 3 | Cartões | Conta de passivo com ciclo; alocação no domínio |
| 4 | Pagamento de fatura | Transferência para o passivo; nunca despesa |
| 5 | Parcelamentos | `InstallmentPlan` + `Installment[]`; futuras são Expected |
| 6 | Faturas de consumo | `Bill` + `BillLine[]` + leituras |
| 7 | Decomposição da variação | Fórmula preço/consumo/impostos |
| 8 | Anomalias | Determinísticas, com sazonalidade; sem IA |
| 9 | Importação | CSV primeiro, OFX a seguir |
| 10 | Deduplicação | `FITID` > hash+linha > fingerprint; nunca apagar |
| 11 | Conciliação | Pontuação 50/25/15/10; nunca automática |
| 12 | Orçamento | Limites por categoria com comprometido |
| 13 | Experiência central | Financial Inbox |
| 14 | Metas | Sem transações fictícias |

## 25. Decisões dependentes do proprietário

1. Moeda principal e se a interface deve tratar multi-moeda desde o início.
2. Formato de extrato do banco efetivamente usado — determina o primeiro importador.
3. Limiares de alerta por categoria.
4. Tolerância para "conta em falta" — dias após o vencimento esperado.
5. Se cartões e contas pessoais devem ser visíveis a todo o household.
6. Profundidade da gestão de contratos.
7. Confirmação do MVP revisto.

---

## 26. Sequência de implementação

Cada etapa termina funcional e testada.

| # | Etapa | Entrega |
| --- | --- | --- |
| 0 | **Skeleton** | Monorepo, NestJS, React, PostgreSQL, Prisma, Compose, health |
| 1 | **Identidade e household** | Sessões, isolamento, testes negativos |
| 2 | **Núcleo contabilístico** | Contas, `Transaction`+`Posting`, invariante de soma zero |
| 3 | **Receitas, despesas, transferências** | CRUD, categorias, beneficiários, listagem, filtros |
| 4 | **Cartões e faturas** | Ciclos, alocação, pagamento sem dupla contagem |
| 5 | **Parcelamentos** | Série, edição, cancelamento, no previsto |
| 6 | **Recorrências** | Regras, cobranças esperadas, contas a pagar |
| 7 | **Dashboard e fluxo de caixa** | Componentes primários, realizado e previsto |
| 8 | **Orçamento** | Limites com comprometido |
| 9 | **Importação** | CSV, pré-visualização, deduplicação, confirmação |
| 10 | **Conciliação** | Pontuação, aceitar/rejeitar |
| 11 | **Contas de consumo** | Faturas com linhas, leituras, mapa histórico |
| 12 | **Divergências e Inbox** | Deteção determinística, fila, evidência |
| 13 | **Documentos e contratos** | Anexos, contrato básico, auditoria a três níveis |
| 14 | **Auditoria e refinamento** | Trilha, testes, seed, backup |

**Justificação da ordem.** Contabilidade antes de tudo, porque nada é retroativo.
Cartões e parcelamentos cedo, porque são os requisitos mais específicos e os que mais
constrangem o modelo. Importação depois do modelo estável, para evitar importar para
um esquema que vai mudar. Contas de consumo e divergências no fim, porque dependem de
histórico — mas o **modelo** de `Bill` e `BillLine` entra na etapa 2, já que
acrescentá-lo depois obrigaria a migrar dados.

---

## 27. Resposta às perguntas do mandato

**Que produto estamos a construir?** Um auditor financeiro doméstico privado, que
conhece o esperado, observa o realizado e explica a diferença.

**O que resolve melhor do que um expense tracker?** Sabe o que deveria acontecer.
Deteta o que não aconteceu. Explica porque um valor mudou, decomposto em preço,
consumo e impostos. Liga contrato, fatura e banco.

**Como concilia?** Pontuação ponderada com sugestão, nunca aplicação automática.

**Como identifica divergências?** Comparação determinística contra mês anterior, média
móvel, mesmo mês do ano anterior e limiares configuráveis.

**Como sabe o esperado?** Contratos, recorrências, parcelas e orçamentos, materializados
em `ExpectedCharge`.

**Que defeitos do mercado não repetir?** Dependência de agregação bancária frágil,
subscrição a subir, alertas sem explicação, dashboards decorativos, aprisionamento de
plataforma e risco de encerramento.

**O que pertence ao MVP?** Ver [secção 21](#21-mvp-revisto). Em resumo: núcleo
contabilístico, cartões, parcelamentos, recorrências, importação, conciliação, contas
de consumo, divergências, Inbox, dashboard, orçamento e fluxo de caixa.

---

## Fontes

Consultadas a 8 de agosto de 2026.

- [Engadget — The best budgeting apps for 2026](https://www.engadget.com/apps/best-budgeting-apps-120036303.html)
- [NerdWallet — The Best Budget Apps for 2026](https://www.nerdwallet.com/finance/learn/best-budget-apps)
- [Envelope Budgeting — YNAB vs Monarch Money](https://envelopebudgeting.com/articles/monarch-vs-ynab)
- [AI Tool Discovery — Monarch Money Reddit Review](https://www.aitooldiscovery.com/guides/monarch-money-reddit)
- [TechCrunch — Monarch after Mint's shutdown](https://techcrunch.com/2023/11/02/personal-finance-monarch-intuit-mint)
- [Firefly III — Architecture](https://docs.firefly-iii.org/explanation/more-information/architecture/)
- [DeepWiki — Firefly III: Transactions and Journals](https://deepwiki.com/firefly-iii/firefly-iii/2.2-transactions-and-journals)
- [DeepWiki — Firefly III: Accounts and Their Types](https://deepwiki.com/firefly-iii/firefly-iii/2.1-accounts-and-their-types)
- [Firefly III — How to use recurring transactions](https://docs.firefly-iii.org/how-to/firefly-iii/finances/recurring/)
- [Beancount.io — Firefly III vs Actual Budget](https://beancount.io/blog/2026/07/26/firefly-iii-vs-actual-budget-self-hosted-open-source-budgeting-guide)
- [Skwad — Recurring variance alerts](https://skwad.app/blog/recurring-variance-alerts-skwad)
- [Origin — Is there an app that can tell me when my subscription price increased?](https://useorigin.com/resources/blog/is-there-an-app-that-can-tell-me-when-my-subscription-price-increased)
- [ReconArt — Fuzzy matching in financial reconciliation](https://www.reconart.com/blog/fuzzy-matching-in-financial-reconciliation/)
- [Optimus — Fuzzy Matching Algorithms in Bank Reconciliation](https://optimus.tech/blog/fuzzy-matching-algorithms-in-bank-reconciliation-when-exact-match-fails)
- [Capital One — What Is a Billing Cycle](https://www.capitalone.com/learn-grow/money-management/what-is-a-billing-cycle/)
- [Sense — What Your Utility Bill Doesn't Tell You](https://sense.com/consumer-blog/what-your-utility-bill-doesnt-tell-you/)
- [ofx-data-extractor — TypeScript OFX parser](https://github.com/Fabiopf02/ofx-data-extractor)
