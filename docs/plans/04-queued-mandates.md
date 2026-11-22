# Mandatos em Fila

Mandatos pedidos pelo proprietário e **ainda não iniciados**. Registados aqui para
não se perderem, e para que o seu escopo não contamine o Gate atualmente aberto.

Estar nesta lista não é aprovação. Cada um continua sujeito à sequência de Gates.

---

## F1-FIN — Descoberta e desenho do vertical financeiro

**Estado:** em curso
**Natureza:** pesquisa, produto e desenho funcional. Sem implementação.

Estudo do mercado de finanças pessoais e desenho do módulo financeiro como centro
privado de controlo financeiro doméstico, assente no conceito
**Expected × Actual × Difference**: o que deveria acontecer, o que aconteceu, e a
diferença entre os dois.

Entregáveis principais: benchmark competitivo, arquitetura de conciliação bancária,
modelo de transferências e de cartões, contas de consumo com separação entre efeito
de tarifa e efeito de consumo, auditoria contrato × fatura × banco, contratos como
entidade de primeira classe, motor de regras determinístico, Financial Inbox,
modelo conceptual de entidades, fluxos de UX e **revisão do escopo do MVP**.

Pode revisar [02-mvp-scope.md](02-mvp-scope.md) antes de o Gate 3 abrir.

---

## F-FIN-IMPL — Implementação do módulo financeiro

**Estado:** aceite pelo proprietário; a executar após o F1-FIN
**Natureza:** implementação real de frontend e backend, executada e testada
localmente.

### Conflito registado com o estado do repositório

O mandato pede análise do "projeto existente": stack, frontend, backend, base de
dados, autenticação, modelos, APIs, componentes reutilizáveis, design system,
migrations, testes e containers.

**Nenhuma dessas coisas existe.** À data deste registo o repositório contém 46
ficheiros, todos de documentação. A análise pedida tem uma resposta curta: não há
código.

### Consequência para a sequência de Gates

Implementar o financeiro exige, antes, fundações que os Gates 1 e 2 definem:

| Necessário | Gate | Porquê é inevitável |
| --- | --- | --- |
| Monorepo, NestJS, React, PostgreSQL, Prisma, Compose | 1 | Não há onde assentar código |
| Migrations a aplicar | 1 | Não há schema |
| Identidade e sessões | 2 | Uma conta financeira pertence a alguém |
| Households | 2 | Isolamento é o invariante I1; não é opcional |

Portanto o trabalho atravessa os Gates 1, 2, 3 e partes do 4 — importação,
conciliação, auditoria e anexos.

**Decisão do proprietário registada:** avançar. O protocolo de Gates continua a
aplicar-se ao rigor de cada etapa — testes, evidência, rollback — mas a aprovação
sequencial formal entre Gates 1, 2 e 3 fica dispensada para este bloco de trabalho.

### Restrições que se mantêm vinculativas

Nenhuma destas é dispensada pela autorização de implementar:

- Isolamento por `household_id` em toda a leitura de dados privados (I1).
- Autorização decidida no backend (I2).
- `numeric` e tipo decimal para dinheiro; `number` proibido em cálculo (I8, ADR-0013).
- Transferência entre contas próprias não é receita nem despesa.
- Pagamento de fatura de cartão não gera segunda despesa.
- Importação não persiste antes de confirmação humana.
- Registos importados originais imutáveis.
- Nenhum dado pessoal real em seeds ou testes (I5).
- Segredos fora do controlo de versões (I4).

### Fora do escopo desta execução

Investimentos, análise de ações, portfolio tracker, automação residencial e gestão
completa de património — sem criar decisões que impeçam a sua integração futura.

---

## F-MULTI — Multipaís, multimoeda e múltiplas instituições

**Estado:** **não adiável** — incorporado no desenho antes da primeira migration
**Razão:** o mandato exige que multimoeda faça parte do domínio desde o início.
Acrescentá-la depois obrigaria a migrar todos os dados financeiros existentes.

Requisitos absorvidos em
[05-financial-vertical-study.md, secção 18-B](05-financial-vertical-study.md#18-b-multimoeda-e-multipaís):
conta com país, instituição, moeda base, identificadores bancários opcionais por país,
timezone e locale; valor e moeda originais **nunca** descartados; `ExchangeRate` com
taxas históricas preservadas; moeda de consolidação configurável; transferências
internacionais com tarifa e spread como custos próprios; cartões com país emissor e
moeda de faturação; importadores como adapters por formato e instituição.

**Proibido:** campos como `is_foreign_account` ou `foreign_currency`. Uma conta
estrangeira é apenas uma `FinancialAccount` com país e moeda próprios.

---

## F-QG — Quality gate, testes, lint, segurança e hardening

**Estado:** em fila — a executar depois de a implementação funcional estar a correr.

Âmbito: pirâmide de testes adequada à arquitetura real, com prioridade em regras de
negócio financeiras; property-based testing onde compense — soma das parcelas igual ao
total, transferência que não altera o património consolidado, ida e volta de conversão
cambial; testes de integração contra base real em vez de mocks; testes de constraints e
de migrations desde base vazia; testes de API incluindo autorização e paginação; testes
de frontend por comportamento observável; poucos E2E mas dos fluxos críticos; smoke
test rápido; lint e formatter configurados **e a passar**; typecheck; build limpo;
auditoria de dependências analisada caso a caso; SAST; secret scanning em pre-commit;
revisão de CORS, cookies, headers, rate limiting, upload e logs; hooks de pre-commit e
pre-push; scripts `check:quick` e `check:full`; testes de fuso horário e de fim de mês
com relógio controlado; idempotência e fronteiras transacionais com teste de rollback
forçado; mutation testing apenas nos módulos financeiros críticos.

**Regra explícita do mandato:** testar comportamento e regra de negócio, **não**
percentagem de cobertura. Nada é dado como concluído por a ferramenta estar instalada —
só por ter sido executada e os problemas reais corrigidos.

---

## F-DS — Design System e Storybook

**Estado:** em fila — a executar **depois** de o frontend financeiro estar funcional e
integrado ao backend.
**Razão da ordem:** o mandato é explícito em que a decisão deve basear-se no código
real e nos padrões que emergirem da implementação, não em preferência anterior.

Âmbito: análise do frontend implementado, identificação de duplicação e
inconsistências, pesquisa comparativa de bibliotecas, escolha explícita entre
biblioteca completa, abordagem híbrida ou design system próprio, ADR curto a registar
a decisão, tokens semânticos, arquitetura de temas, camada própria de componentes,
Storybook local com stories reais dos componentes que a aplicação usa de facto —
incluindo estados de erro, vazio, carregamento e casos-limite monetários — verificações
de acessibilidade, comportamento responsivo, densidade adequada a ERP e migração
incremental sem parar a aplicação.

**Restrições:** sem Chromatic, sem alojamento externo, sem publicação pública. Apenas
infraestrutura local dentro do repositório.

**Nota de coerência.** O [ADR-0003](../decisions/ADR-0003-react-vite-frontend.md) e a
[estratégia de frontend](../architecture/04-frontend-strategy.md) apontam MUI como
design system. Esse mandato reabre explicitamente a decisão com base no código real.
Se a conclusão divergir, produz-se um ADR que substitui a parte relevante — não se
altera silenciosamente a decisão registada.

---

## F2-INV — Património, investimentos e inteligência financeira

**Estado:** **parcialmente antecipado em 22/11/2026.** A parte *Investimentos Brasil* passa ao [Gate 5B](00-roadmap-gates.md), em paralelo ao Gate 5, só com dados fictícios, com autorização limitada ao cadastro de carteiras e ativos. O restante (alocação, benchmarks, simuladores, assistente, património consolidado, importação por corretora) **continua em fila**: pesquisa e desenho, sem implementação, Gate 9 ou posterior.
**Natureza (resto do mandato):** pesquisa e desenho.
**Gate previsto (resto):** 9 ou posterior, nunca antes do MVP financeiro estar aprovado.

### Âmbito pedido

Gestão de investimentos em ações, ETFs, fundos, renda fixa, títulos públicos,
CDB/LCI/LCA, previdência, criptomoedas, moeda estrangeira, contas remuneradas e
outros ativos configuráveis.

Pontos que o mandato destaca:

- Cada movimentação — compra, venda, aporte, resgate, dividendo, juros,
  amortização, bonificação, desdobramento, grupamento, taxa, imposto — forma
  histórico auditável.
- Cálculo de posição, preço médio, custo de aquisição, lucro realizado e não
  realizado, rentabilidade nominal e percentual, rendimentos, taxas, impostos e
  evolução patrimonial.
- Visão consolidada entre instituições, com análise por instituição, conta,
  carteira, classe de ativo, ativo, moeda e objetivo.
- Alocação atual versus desejada, com desvios e sugestão de direcionamento de
  aportes — **sem executar operações**.
- Benchmarks configuráveis.
- Acompanhamento de dividendos, yield sobre custo, renda mensal e anual, e
  projeções **claramente identificadas como estimativas**.
- Integração com o fluxo de caixa: um aporte é transferência de património, não
  despesa de consumo; dividendos e juros entram no financeiro; resgates, impostos e
  taxas mantêm a natureza contabilística correta.
- Ligação entre a saída da conta bancária e a entrada no investimento, **evitando
  duplicação no património líquido**.
- Importação por API de corretora, CSV, Excel, notas de corretagem e extratos,
  preservando sempre o documento original.
- Conciliação de investimentos, análoga à bancária.
- Património líquido consolidado, com histórico que explica **porquê** mudou:
  aportes, valorização, rendimentos, aquisições, amortização de dívida.
- Metas financeiras ligadas a carteiras e ativos.
- Simuladores de aportes, juros compostos, renda futura, independência financeira e
  rebalanceamento, separando histórico de hipótese.
- Camada de pesquisa de ativos.
- Assistente que responda a perguntas de concentração, rendimento, crescimento sem
  aportes, contribuição por ativo, exposição cambial e efeito de um aporte futuro.

### Restrições herdadas

Vinculativas, independentemente do que o estudo concluir:

- Toda a análise automatizada mostra evidências e premissas.
- Previsão nunca é apresentada como certeza.
- Nenhuma execução de compra ou venda sem arquitetura de autorização própria e Gate
  dedicado — coerente com o
  [Artigo 6 da Constituição](../constitution/01-project-constitution.md) e com o
  invariante I9.
- Cotações e dados de mercado vindos de fontes externas são dados de terceiros, com
  proveniência registada, e não fonte de verdade sobre o património.

### Dependências

Este mandato depende de fundações que ainda não existem: modelo de contas, modelo
de transações, importação com proveniência, auditoria, documentos e ficheiros.
Iniciá-lo antes disso produziria desenho sobre requisitos imaginados.
