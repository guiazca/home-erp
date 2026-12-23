# Biblioteca de componentes e Storybook — plano mestre

**Estado:** Storybook local instalado (19/12/2026, [ADR-0043](../decisions/ADR-0043-design-system-storybook-e-acessibilidade.md)).
`packages/ui` **não existe**, por decisão do ADR. A biblioteca vive em `apps/web/src/ui/`
(extensão E3, 26/11/2026).
**Última atualização:** 21/12/2026 (reconciliação com o código, [08](../design-system/08-reconciliacao-pos-19-12.md)).

Este documento é o ponto de continuidade das execuções de planeamento. Cada área
tem o seu documento aprofundado; aqui fica o estado de cada uma e o que falta.

## 1. Estado das áreas

| Área | Estado | Documento | Próxima ação |
| --- | --- | --- | --- |
| Inventário de componentes e duplicações | Feito (26/11/2026) | [13](13-design-system-proposta.md) | Migração por página, uma de cada vez |
| Design tokens | Inventário e propostas (06/12/2026) | [17](17-tokens-de-design.md) | Decisões D-T1 a D-T6 |
| Organização no monorepo | Aprofundada (16/12/2026): medidos acoplamentos de `ui/`, ciclo de lint e CI; recomendação: manter em `apps/web` | [06](../design-system/06-organizacao-no-monorepo.md) | Decisões D-M1 a D-M5; lotes M1 a M4 só com segundo consumidor |
| Padrões de documentação dos componentes | Feito (06/12/2026): contratos, estados, montantes, desvios G1–G9 | [02](../design-system/02-padroes-de-componente.md) | Decisões D-C1 a D-C4; lotes C1 a C7 |
| Acessibilidade e testes dos componentes | Diagnóstico feito (10/12/2026); lotes A1 a A8 propostos, nenhum iniciado | [03](../design-system/03-acessibilidade-e-testes.md) | Decisões D-A1 a D-A5 |
| Integração do Storybook | Instalado (19/12/2026): S0 a S4, S6 e S7 (CI condicionado) feitos; S5 (addon de acessibilidade) por fazer | [04](../design-system/04-planeamento-storybook.md) | Addon de acessibilidade só com aprovação própria |
| Reconciliação documental | Medida em 21/12/2026: sete desvios entre documentos e código; um pedido ao proprietário (`DateField`, D-M2) | [08](../design-system/08-reconciliacao-pos-19-12.md) | Corrigir R1 a R3, R5 e R6; resposta a R4 |
| Plano de implementação por lotes | Consolidado (15/12/2026): ordem global em cinco fases, duplicações e dependências | [05](../design-system/05-plano-de-implementacao.md) | Respostas do proprietário por blocos de decisões (secção 2 do 05); lote L1 sem decisão |
| Necessidades por módulo, filtros e pesquisa | Medido (18 a 20/12/2026): mapa por módulo, padrão de filtros e campos de pesquisa | [07](../design-system/07-necessidades-por-modulo.md) | Decisões D-M1 a D-M4, D-F1 a D-F3; lote F1 só com resposta a D-F2 |

## 2. Restrições que se aplicam

- **Congelamento funcional até à 1.0.0.** O Storybook está no backlog
  ([14](14-congelamento-funcional-1.0.0.md)). Só o proprietário o levanta.
- **Só entra um componente com dois usos reais** ([`ui/README.md`](../../apps/web/src/ui/README.md)).
- **Dependências estruturais exigem aprovação.** Storybook, addons de
  acessibilidade e bibliotecas de ícones são dependências estruturais.
- **Sem dados reais.** Exemplos e *stories* usam dados fictícios, nunca montantes,
  contas ou nomes reais.
- **Sem alojamento externo.** O Storybook, se aprovado, corre só em build local
  (mandato F-DS da proposta 13).
- **Documentação, não código.** Esta fase não altera código, dependências nem
  configuração.

## 3. Organização proposta no monorepo

**Situação atual.** Componentes em `apps/web/src/ui/` e a folha de estilos em
`apps/web/src/styles.css`. Não há outro pacote que consuma estes componentes.

**Proposta.** Manter tudo em `apps/web` enquanto não houver um segundo consumidor
de código. Um Storybook dentro do mesmo pacote lê os mesmos componentes e
estilos; não justifica um pacote separado.

**Condição para mudar.** Criar `packages/ui` quando existir uma segunda aplicação de
interface React que precise dos componentes (o Storybook não conta). Até lá, a
extração é custo sem benefício, e a regra de não criar abstrações para um só caso
aplica-se.

**Acoplamentos a resolver antes de extrair.** `ui/` importa `lib/api` (`ApiError`)
e `lib/amount` (regras decimais). Um pacote não pode depender de `apps/web/src/lib`.
O detalhe, o critério de passagem, o impacto em `eslint`, `pnpm -r`, CI e
`tsconfig`, e as opções A, B e C estão no [documento 06](../design-system/06-organizacao-no-monorepo.md).

## 4. Storybook: o que fixar antes de instalar

Planeamento completo em [04-planeamento-storybook](../design-system/04-planeamento-storybook.md):
estado atual, decisões D-S1 a D-S7, matriz de *stories* por componente, relação com
os testes e lotes S0 a S7. Não há instalação nem configuração. Mantém-se aqui só o
princípio que não muda: *stories* só para `ui/`, com dados fictícios, em build local,
sem publicação externa, e com ADR quando a decisão for tomada.

## 5. Histórico de execuções

- **06/12/2026.** Missão de Component Library e Storybook. Criado o inventário de
  tokens e de problemas ([17](17-tokens-de-design.md)) e este plano mestre. Sem
  alterações ao código.
  - Próximas áreas, por ordem: padrões de documentação dos componentes; testes e
    acessibilidade dos componentes.
- **06/12/2026, segunda execução.** Padrões de componente em
  [02](../design-system/02-padroes-de-componente.md), sobre `origin/main` `fe239c6`.
  Verificados por código: `StatCard` cumpre a regra dos dois usos (7); o `Field`
  duplicado está concentrado em `BenefitCardsPage` (20 usos). Novos desvios
  G1–G9 (incluindo `aria-describedby` substituído em `TextField`, `SelectField` e
  `MoneyField`, e texto fixo «A guardar…» em todo o botão ocupado). Sem alterações
  ao código.
  - Próxima área: acessibilidade e testes dos componentes. Começar por confirmar
    G1 com um teste, não por leitura.
- **09/12/2026.** Revisão de documentação (PR #183), não integrada no `02`: esse
  texto e o da `main` descrevem o mesmo tema com identificadores diferentes
  (D-P1 a D-P3 contra D-C1 a D-C4; lotes 1 a 5 contra C1 a C7). Mantém-se o
  `02` da `main`, verificado por código. A versão de 09/12 fica no histórico do
  commit `67404b1`; a matriz de estados por família e o modelo de ficha dessa
  versão ainda não estão no `02`. Sem alterações ao código.
- **10/12/2026.** Acessibilidade e testes dos componentes ([03](../design-system/03-acessibilidade-e-testes.md)).
  Medidos: testes existentes, uso de ARIA, foco, movimento, tabela em ecrã estreito e
  contraste não textual calculado a partir dos tokens. Encontrada uma fronteira de
  campos abaixo de 3:1 nos dois temas (D-A3). Sem alterações ao código e sem testes
  executados.
  - Padrões de documentação: fica o `02` da `main` (ver 09/12).
  - Próxima área: planeamento do Storybook (secção 4 deste plano).
- **14/12/2026.** Planeamento do Storybook ([04](../design-system/04-planeamento-storybook.md)).
  Medido em `origin/main` `659834e`: 16 componentes visuais e um utilitário em `ui/`,
  sem Storybook nem dependências novas. Propostas D-S1 a D-S7 (recomendação: instalar
  depois de 1.0.0, com o builder Vite já existente), matriz de *stories* e lotes S0 a
  S7. Desvios registados: `DecimalInput` sem linha no `ui/README.md`; `problemMessage`
  no código contra `useProblemMessage` na proposta 13. Sem alterações ao código.
  - Próxima área: plano de implementação consolidado (área 6), depois de decisões D-S1
    a D-S7 e D-T1 a D-T6.
- **15/12/2026.** Plano de implementação por lotes ([05](../design-system/05-plano-de-implementacao.md)),
  sobre `origin/main` `8436315`. Sem commits em `ui/` nem em `styles.css` desde `659834e`.
  Encontradas duas duplicações (C6 contido em A1; T3 = A3) e um erro de classificação:
  a fronteira dos campos mede abaixo de 3:1, pelo que o teste de bordas (L3b) não pode
  entrar antes de D-A3. Lotes L1 a L25 em cinco fases. Sem alterações ao código.
  - Próxima área: reavaliar o plano depois da primeira resposta do proprietário.
- **16/12/2026.** Organização no monorepo ([06](../design-system/06-organizacao-no-monorepo.md)),
  sobre `origin/main` `8b15195`. Medidos: `packages/` inexistente (zero ficheiros
  rastreados); `eslint` da raiz sem `packages`; 35 ficheiros importam `ui`, todos em
  `apps/web`; `ui/index.tsx` depende de `lib/api` e `lib/amount`. Discrepâncias para o
  proprietário: ADR-0008 descreve `packages/api-client`, que não existe (o estado atual
  diz que o cliente é escrito à mão); ADR-0007 fala em «quatro pacotes». Recomendação:
  manter em `apps/web`. Sem alterações ao código.
  - Próxima área: rever as decisões D-M1 a D-M5 com o proprietário. Se não houver
    resposta, a área seguinte é o lote L1 de [05](../design-system/05-plano-de-implementacao.md),
    que não depende de decisão desta área.
- **19/12/2026.** Preparação da Component Library e do Storybook, por pedido do proprietário
  («faz tudo, mas não migra os componentes»). Decisão registada em
  [ADR-0043](../decisions/ADR-0043-design-system-storybook-e-acessibilidade.md). Estado por lote
  em [05](../design-system/05-plano-de-implementacao.md), secção «Execução de 19/12».
  - Feito: Storybook 11 local, 41 histórias, tema forçado, jsx-a11y reduzido, ligação para saltar
    conteúdo, testes diretos de componentes, contraste de foco, `busy` no `ConfirmDialog`, tokens sem
    uso removidos e valores fixos eliminados.
  - Não feito, de propósito: migração de páginas (L5, L7, L8, L14 a L17), addon de acessibilidade (S5),
    entrada no CI (S7), histórias de `DataTable` e `NavMenu`, pesos e breakpoints (D-T3, D-T4) e `packages/ui`.
- **19/12/2026.** Padrão de filtros e listas ([07](../design-system/07-necessidades-por-modulo.md), secção 5.1),
  sobre `origin/main` `69304ce`. Medidos três ecrãs com filtros (Calendário, Investimentos,
  Transações): três marcações, dois modelos de filtragem (servidor e cliente) e nenhum
  botão de reposição. Recomendação: não criar componente agora; alinhar a marcação (F1) e
  decidir a reposição (D-F1, D-F2). Sem alterações ao código.
  - Próxima área: rever o lote F1 quando houver resposta a D-F2; sem resposta, fechar o
    padrão de pesquisa (campos `type="search"` de Contratos e Ferramentas de cartão).
- **20/12/2026.** Padrão de pesquisa de texto ([07](../design-system/07-necessidades-por-modulo.md),
  secção 5.2), sobre `origin/main` `8e83769`. Medidos quatro campos em três ecrãs: dois
  `type="search"` com `aria-label` (Contratos e Ferramentas de cartão) e um campo de texto com
  rótulo visível (Transações). Os três pesquisam no servidor e repõem o cursor; nos handlers
  lidos não há atraso. Recomendação: não criar componente; marcação comum no lote P1, depois de
  D-F2, e decisão D-F3 sobre o atraso. Sem alterações ao código.
  - Próxima área: sem resposta a D-F2, D-F3 ou D-M2, não há análise documental nova com valor
    imediato neste tema; a próxima execução confirma primeiro essas respostas.
- **21/12/2026.** Reconciliação da documentação com o código ([08](../design-system/08-reconciliacao-pos-19-12.md)),
  sobre `origin/main` `5157550`. Esta entrada corrige o registo de 19/12 sem o reescrever:
  - R1: `DataTable` e `NavMenu` **já têm histórias** (`tabela-dados`, `menu-navegacao`). A frase
    «não feito» de 19/12 estava desatualizada.
  - R2: o CI do Storybook **está feito** (job `storybook` em `ci.yml`, condicionado). Só o addon de
    acessibilidade (S5) está por fazer.
  - R4: `DateField` está exportado em `ui/` sem decisão D-M2 registada. Pedido ao proprietário.
  - Por corrigir (R3, R5, R6): índice, `ui/README.md` (19 exports, tabela com 14 linhas) e a frase
    sobre iconografia (há um `<svg>` na marca `BrandLogo`).
  - Número de histórias por confirmar: 41 no registo de 19/12, 72 exportações medidas hoje.
  - Sem alterações ao código. Não foram executados testes nem o Storybook.
  - Próxima área: aplicar as correções pendentes; depois, resposta a R4 e ao método de contagem.
- **22/12/2026.** Continuidade da reconciliação ([08](../design-system/08-reconciliacao-pos-19-12.md)),
  sobre `origin/main` `7bc7717`. R1, R2 e R3 já estavam aplicados. Corrigido R6 nos documentos
  [01](../design-system/01-inventario-e-tokens.md) (§2.6) e [17](17-tokens-de-design.md) (linha de
  iconografia e P10): há um único `<svg>`, o símbolo da marca `BrandLogo`, acrescentado em 20/12.
  Contagem de histórias medida com o método do 08: 72 exportações em 24 ficheiros; o número 41
  não se reproduz neste clone superficial. Por aplicar: R5 (`ui/README.md`, dentro da aplicação);
  R4 à espera de resposta do proprietário. Sem alterações ao código.
  - Próxima área: R5 quando um lote puder tocar `apps/web/src/ui/README.md`; sem resposta a R4 e
    sem histórico completo, a reconciliação fica como está.
- **23/12/2026.** Contagem de histórias ([08](../design-system/08-reconciliacao-pos-19-12.md),
  secção 4), sobre `origin/main` `69de74b`, com histórico completo (568 commits, só leitura).
  Nota de correção ao registo de 19/12, que fica como foi escrito:
  - O número **41** do registo de 19/12 **não se reproduz**. Medido com `export const` por
    commit: 57 exportações em 20 ficheiros no commit da instalação do Storybook (`8779636`) e no
    último commit de 19/12 (`8e83769`). Hoje: **72** em 24 ficheiros.
  - Os 15 acréscimos entraram a 20/12 (quatro ficheiros, #371 e #327). Estado atual das histórias:
    72 exportações, todas `: Story`. A origem do 41 não foi identificada.
  - Sem alterações ao código. Não foram executados testes nem o Storybook.
  - Próxima área: R4 e R5 continuam à espera (resposta do proprietário e lote que toque `ui/README.md`).
    Sem resposta, não há nova análise documental com valor imediato; a próxima execução confirma primeiro.
