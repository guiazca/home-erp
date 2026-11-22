# Proposta de Gate — Investimentos Brasil

**Estado:** proposta **aprovada em parte** em 22/11/2026: o Gate 5B e o incremento 1
(cadastro) foram autorizados pelo proprietário e registados no
[roadmap](00-roadmap-gates.md). O resto deste documento continua proposta. O estado
exato de cada decisão está no [ADR-0015](../decisions/ADR-0015-investments-brazil-ledger-integration.md#estado-das-aprovações).

Ligações: [ADR-0015](../decisions/ADR-0015-investments-brazil-ledger-integration.md)
(decisões), [07-investimentos-brasil-desenho.md](07-investimentos-brasil-desenho.md)
(modelo), [09-investimentos-brasil-especificacao.md](09-investimentos-brasil-especificacao.md)
(API, contratos, testes), [issue #14](https://github.com/guiazca/home-erp/issues/14).

## 1. Impedimentos identificados antes da aprovação parcial

| # | Impedimento | Fonte | Quem resolve |
| --- | --- | --- | --- |
| 1 | Não existe Gate aberto que cubra investimentos. O mandato F2-INV prevê «Gate 9 ou posterior» e «pesquisa e desenho, sem implementação» | [04-queued-mandates.md](04-queued-mandates.md), AGENTS.md («Não implementes nada fora do Gate atualmente aberto») | Proprietário (D1) |
| 2 | `investments` não está no catálogo de módulos; `assets` (Gate 9) é para bens | [01-module-boundaries.md](../architecture/01-module-boundaries.md) | Proprietário, no mesmo ato que D1 |
| 3 | O desenho exige duas alterações estruturais ao ledger: `AccountType.INVESTMENT` e `TransactionKind.INVESTMENT_RESULT` | ADR-0015, D2 | Proprietário |
| 4 | A decisão de tratamento de rendimentos nos relatórios (D4) define o que o proprietário vê | ADR-0015, D4 | Proprietário |
| 5 | Os Gates 3–5 não têm relatório de aprovação formal; o Gate 5 é a fronteira para dados reais | [00-roadmap-gates.md](00-roadmap-gates.md) | Proprietário |

**Atualização do proprietário em 22/11/2026:** D1 e o cadastro do incremento 1
foram expressamente aprovados; a criação das tabelas específicas do cadastro
não modifica o ledger. Os impedimentos 1 e 2 ficam resolvidos **apenas nesse
âmbito**, mediante a integração do roadmap e do catálogo. D2 (enums financeiros),
D4 e os requisitos de aprovação e operação dos Gates 3–5 continuam pendentes.
Os dados locais de desenvolvimento são inteiramente descartáveis, mas a produção
permanece isolada e proibida (ver `AGENTS.md`).

## 2. Aprovação em princípio vs. autorização efetiva

Para evitar que uma frase de prioridade seja lida como luz verde:

| Nível | O que significa | O que o agente pode fazer |
| --- | --- | --- |
| **Prioridade** (dada na issue #14) | Investimentos passam à frente de dashboard/relatórios avançados | Estudar, desenhar, documentar |
| **Aprovação em princípio** | O proprietário aceita a direção de uma decisão (ex.: «ledger a custo») mas não abre o Gate | Refinar o desenho; **não** escrever código nem migrations |
| **Autorização efetiva** | O proprietário aprova **por escrito** o Gate (D1) e as decisões estruturais que o PR precisa (D2/D3…) | Implementar **apenas** o incremento autorizado, nos limites do Gate |

Estado das decisões após a autorização parcial (detalhes normativos no ADR-0015):

| Decisão | Estado | Bloqueia |
| --- | --- | --- |
| D1 Gate | **Aprovada:** Gate 5B paralelo ao Gate 5, exclusivamente com dados fictícios | Incremento 1 autorizado |
| D2 Módulo e migrations estruturais | **Parcial:** apenas tabelas novas de cadastro; enums financeiros pendentes | Incrementos 2 em diante |
| D3 Ledger a custo + sub-razão | **Em princípio**, sem autorização de implementação | Incrementos 2 em diante |
| D4 Rendimentos nos relatórios | Pendente | Incremento 3 |
| D5 Capitalizar custos | Pendente | Incremento 2 |
| D6 Preço médio ponderado | Pendente | Incremento 2 |
| D7 Correções | Pendente | Incremento 2 |
| D8 Categorias de sistema | Pendente | Incremento 3 |
| D9 Avaliações | Pendente | Incremento 5 |
| D10 Visibilidade | **Autorizada apenas para o cadastro do household**, sem titularidade individual | Incremento 1 permitido |

O incremento 1 de cadastro foi autorizado com D1 e D10 limitada à titularidade
coletiva do household, **sem** `ownerMembershipId`. Os restantes incrementos
não estão autorizados.

## 3. Alteração proposta ao roadmap

O proprietário aprovou a antecipação do Gate 5B em 22/11/2026; a formalização
consta do [roadmap](00-roadmap-gates.md):

```
Gate 5   MVP operacional e recuperação    ← fronteira para dados reais
Gate 5B  Investimentos Brasil             ← aprovado para desenvolvimento com dados fictícios
Gate 6   Agenda e notificações
```

**Justificação da antecipação de 5B:** a issue #14 coloca investimentos à frente do restante
património; o Gate 9 (bens e documentos) não depende deles. **Porquê depois do
Gate 5 e não antes:** o Gate 5 é onde se demonstra restore e se autorizam dados
reais, e investimentos são dados financeiros reais de alto valor. **Decisão expressa do proprietário:** execução em paralelo ao Gate 5,
exclusivamente com dados fictícios, sem acesso a produção ou dados reais.

### Gate 5B — Investimentos Brasil

| Campo | Conteúdo |
| --- | --- |
| **Objetivo** | Registar carteiras, ativos e operações manuais de investimento em BRL, com custo e posição exatos, ligados ao caixa sem distorcer saldos, receitas, despesas nem orçamentos |
| **Escopo** | Módulo `investments`; carteiras, ativos, operações (compra, venda, aplicação, resgate, dividendos, JCP, juros, amortização, encargos, impostos retidos informados); posição, quantidade e preço médio; reconciliação custo × ledger; ecrãs |
| **Não-objetivos** | Cotações automáticas, importação de corretoras/B3/CEI, apuração fiscal e cálculo de impostos, rentabilidade percentual, benchmarks/CDI, simuladores, execução de ordens, moeda estrangeira, cripto, previdência, IA que escreva em dados |
| **Entrada** | Gates 3 e 4 com relatório de aprovação; Gate 5 aprovado **ou** decisão expressa do proprietário de abrir 5B em paralelo só com dados fictícios; ADR-0015 em estado **Aceite**; roadmap e catálogo de módulos atualizados pelo proprietário |
| **Saída (aprovação)** | Todos os testes da secção 5 passam; invariante de reconciliação verificada em carga; relatórios, dashboard e saldos existentes inalterados com contas de investimento presentes (checksums); verificação em browser; nenhum valor de cotação, taxa ou imposto codificado |
| **Testes** | Unitários (cálculo), integração PostgreSQL real, smoke HTTP com dois households, regressão financeira, migrations com checksums antes/depois |
| **Evidência** | Relatório de testes, cenários reproduzíveis com dados fictícios, relatório de reconciliação |
| **Rollback** | Ver secção 4 |
| **Decisão do proprietário** | D1–D10 do ADR-0015; autorização de dados reais (só após Gate 5) |

### Alteração proposta ao catálogo de módulos

| Módulo | Responsabilidade | Gate |
| --- | --- | --- |
| `investments` | Carteiras, ativos, operações, posições e reconciliação com o ledger; **nunca** guarda cotações nem calcula impostos | 5B |

Dependências permitidas: `investments → ledger` (serviço público) e
`investments → accounts` (consultar/validar conta). Proibido: `accounts`,
`transactions`, `reports`, `budgets` importarem `investments`; leitura das tabelas de
outro módulo. Entradas novas em «Entidades principais»: `Portfolio`, `Asset`,
`InvestmentOperation`, `OperationCharge` (Gate 5B).

## 4. Plano de rollback

| Situação | Ação | Garantia |
| --- | --- | --- |
| Incremento com defeito, antes de uso | Reverter o PR; migrations **novas** são aditivas (tabelas e valores de enum novos), sem alterar tabelas existentes | O ledger e os saldos continuam válidos |
| Defeito de cálculo descoberto em uso | Desativar o módulo por configuração (rotas e ecrãs); operações e lançamentos **preservados** | Nada apagado; reconciliação continua verificável |
| Divergência custo × ledger | Item na Financial Inbox; **nenhuma** correção automática; correção por anulação com motivo | Histórico imutável |
| Migration problemática | Restore pré-migration (Gate 5), nunca editar migration aplicada | Regra do AGENTS.md |
| Valor de enum novo (`INVESTMENT`, `INVESTMENT_RESULT`) | PostgreSQL não remove valores de enum: ficam inertes se o módulo for desativado; relatórios usam lista branca e ignoram-nos | Sem efeito em totais |

## 5. Critérios de saída — matriz de testes mínima

Detalhe e cenários em [09-investimentos-brasil-especificacao.md](09-investimentos-brasil-especificacao.md#9-cenários-de-teste).

| Área | Prova exigida |
| --- | --- |
| Cálculo | Exemplos do estudo (secção 5) reproduzidos; sem resíduo em vendas parciais/totais; fracionário; ordem determinística |
| Ledger | Aporte fora de receitas/despesas/orçamentos; cada lançamento soma zero por moeda; saldo da conta da carteira = Σ custo das posições |
| Isolamento | Todas as rotas e serviços recusam (404) recursos de outro household; não liga ativo/conta/carteira alheios |
| Concorrência | Duas vendas simultâneas do mesmo ativo: a segunda é recusada se exceder a posição; sem posição negativa |
| Atomicidade | Falha a meio não deixa operação sem lançamento nem lançamento sem operação |
| Arquivo | Carteira/ativo arquivados não recebem operações; histórico e posições consultáveis |
| Regressão | Saldos, dashboard, relatórios e orçamentos idênticos antes/depois de criar contas de investimento |
| Migrations | Checksums por tabela inalterados nas tabelas existentes |

## 6. Aprovação — como será registada

1. O proprietário decide D1 (e, para cada incremento, as D que o bloqueiam) **por
   escrito** (comentário na issue #14 ou no PR).
2. O agente regista as aprovações **parciais** no ADR-0015, formaliza o roadmap e
   o catálogo e só então integra o primeiro PR de código de cadastro.
   O ADR completo não passa a «Aceite» enquanto as decisões estruturais seguintes
   estiverem pendentes.
3. Cada incremento é um PR separado, sujeito à autorização e revisão do proprietário,
   com relatório de testes.
4. O Gate só é dado como aprovado quando o proprietário o declarar; passar testes
   não aprova um Gate.
