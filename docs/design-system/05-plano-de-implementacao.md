# Plano de implementação por lotes — Component Library e Storybook

**Estado (15/12/2026):** planeamento. **Nada iniciado.** Nenhum lote deste plano
altera código, dependências ou configuração até o proprietário responder às
decisões da [secção 2](#2-decisões-que-desbloqueiam-os-lotes).
**Base medida:** `origin/main` `8436315`. Desde a medição de 14/12 (`659834e`) não há
commits em `apps/web/src/ui/` nem em `apps/web/src/styles.css`, por isso os números
dos documentos 02 a 04 continuam válidos.

Este documento consolida os lotes já propostos nos documentos
[02](02-padroes-de-componente.md), [03](03-acessibilidade-e-testes.md),
[04](04-planeamento-storybook.md) e [17](../plans/17-tokens-de-design.md). Não os
substitui: cada lote mantém a definição do seu documento de origem. Aqui fica a
**ordem global**, as **dependências entre áreas**, as **duplicações** a eliminar e a
**verificação mínima** de cada lote.

---

## Execução de 19/12/2026

Pedido do proprietário: fazer tudo, sem migrar páginas. Decisões em
[ADR-0039](../decisions/ADR-0039-design-system-storybook-e-acessibilidade.md).

| Lote | Estado | Nota |
| --- | --- | --- |
| L1 | Feito | Testes diretos de `Alert`, `Loading`, `EmptyState`, `StatCard`, `SelectField`, `DecimalInput` |
| L2 | Parcial | `showModal` não existe no jsdom; o foco preso fica para o browser |
| L3a | Feito | Anel de foco e texto sobre `surface-raised` em `contrast.test.ts` |
| L3b | Não necessário | A fronteira dos campos já cumpre 3:1 desde UI-012 |
| L4 | Feito | `TextField` e `SelectField` fundem a descrição do chamador |
| L5, L7, L8, L14–L17 | Não feito | Migração de páginas, excluída por pedido |
| L6 | Feito | `ConfirmDialog` com `busy` |
| L9 | Não necessário | Mesma razão de L3b |
| L10 | Feito | `eslint-plugin-jsx-a11y` com conjunto reduzido |
| L11 | Feito | Ligação «Saltar para o conteúdo» no `App` |
| L12 | Feito | Tokens sem uso removidos; valores fixos eliminados em `styles.css` (a página `DocumentInboxPage` e `BudgetPage` mantêm fallbacks, por ficarem fora do âmbito) |
| L13 | Parcial | T5 (foco e sobreposição) e T6 (tema forçado) feitos; T2 (pesos) e T4 (breakpoints) por fazer |
| L18 (S0) | Feito | ADR-0039 |
| L19 (S1) | Feito | `.storybook/`, scripts e `build-storybook` |
| L20 (S2), L21 (S3) | Feito | Histórias de campos, `Alert`, estados e `ConfirmDialog` |
| L22 (S4) | Parcial | `StatCard` feito; `DataTable` e `NavMenu` por fazer (D-S7) |
| L23 (S5) | Não feito | Addon de acessibilidade exige aprovação própria |
| L24 (S6) | Feito | Seletor de tema no Storybook |
| L25 (S7) | Não feito | Entrada no CI exige aprovação própria |

## 1. Princípios de execução

1. **Um lote, um PR.** Lotes de páginas (C4, C5, A8, T7) são **um PR por página**.
2. **Risco R0–R2** segundo o [Engineering Standard](../engineering/01-engineering-standard.md).
   Qualquer alteração visual exige prova antes e depois (secção 3.5 do Standard).
3. **Verificação mínima de cada PR:** `pnpm lint`, `pnpm typecheck` e `pnpm test`.
   Lotes de *stories* acrescentam `build-storybook` local.
4. **Só entra componente com dois usos reais** ([`ui/README.md`](../../apps/web/src/ui/README.md)).
5. **Sem dependências novas sem aprovação expressa e ADR.** Entram aqui `eslint-plugin-jsx-a11y`
   (D-A1), Storybook (D-S1) e qualquer addon (D-S3, S5).
6. **Decisões do proprietário.** O Storybook é decisão do
   proprietário (D-S2), por ser dependência estrutural. Os lotes de API (C2, C3) mudam props públicas e exigem confirmação
   expressa de que são correção de estabilidade.
7. **Reserva de áreas.** Lotes que tocam páginas (C4, C5, A8, T7) devem ser
   confrontados com a reserva de áreas do [registo diário](../operations/03-registo-diario.md)
   antes de começar, para não colidirem com o trabalho financeiro em curso.
8. **Rollback simples.** Cada lote deve poder ser revertido por um único `git revert`.
   Lotes de tokens (T1, T6) não podem misturar alteração de valor com remoção de uso.
9. **Dados fictícios em tudo** (testes, *stories*, exemplos). Nunca montantes, contas
   ou nomes reais.

---

## 2. Decisões que desbloqueiam os lotes

As decisões estão nos documentos de origem. Aqui indica-se **o que destrava**, para o
proprietário as poder responder por blocos. Não há decisão tomada neste documento.

| Bloco | Decisões | Destrava | Recomendação já escrita na origem |
| --- | --- | --- | --- |
| Componentes | D-C1 (texto de `busy`), D-C2 (`busy` no `ConfirmDialog`), D-C3 (vocabulário de tom), D-C4 (formatador de montante) | L5, L6, L7 | D-C2 é API nova durante o congelamento: confirmar como correção de estabilidade. Sem recomendação para D-C1, D-C3 e D-C4 |
| Acessibilidade | D-A1 (dependência `jsx-a11y`), D-A2 (WCAG 2.1 ou 2.2 AA), D-A3 (fronteira dos campos), D-A4 (passagem com VoiceOver), D-A5 (ligação para saltar conteúdo) | L9, L10, L11, L16 | D-A2: 2.2 AA. D-A3: escurecer `--color-border-strong` até 3:1 |
| Tokens | D-T1 (sombras), D-T2 (`--font-mono`), D-T3 (pesos 550/650), D-T4 (breakpoints), D-T5 (iconografia), D-T6 (tema manual) | L12, L13 | Sem recomendação escrita no 17 |
| Storybook | D-S1 (dependência com Vite), D-S2 (quando), D-S3 (addons), D-S4 (telemetria), D-S5 (localização), D-S6 (CI), D-S7 (tabela e navegação) | L18 a L25 | D-S1 com Vite; D-S2 depois de 1.0.0; D-S6 só script local no primeiro lote |

**Ordem sugerida de respostas.** Primeiro o bloco de acessibilidade, porque é o único
que destrava trabalho de **teste** sem código (L3 e L9). Depois o de tokens, que
destrava T1 e T6. O bloco Storybook só é preciso quando a fase 3 estiver perto.

---

## 3. Duplicações e lacunas a eliminar antes de executar

| Problema | Onde | Resolução proposta |
| --- | --- | --- |
| **C6 contido em A1.** C6 pede testes de `Alert`, `Loading`, `EmptyState` e `StatCard`; A1 pede os mesmos mais `SelectField` e `DecimalInput`. | 02 §7 e 03 §6 | Executar **um só lote** (L1 = A1 ∪ C6). C6 deixa de existir como lote separado |
| **T3 = A3.** Mesmo lote de contraste de bordas, foco e `surface-raised`, com ficheiro `ui/contrast.test.ts`. | 17 §5 e 03 §6 | Um só lote (L3). Ver a correção seguinte |
| **A3 não é "sem decisão" na parte das bordas.** O 03 §2 mede a fronteira dos campos abaixo de 3:1 nos dois temas. Um teste de contraste de `--color-border-strong` **falha hoje**. | 03 §2 e §5 (D-A3) | Dividir L3 em **L3a** (foco e `surface-raised`, sem decisão) e **L3b** (fronteira dos campos, depois de D-A3). Um teste que falha não entra no `main` sem marcação aprovada |
| **Lote A7 depende de "resultado de D-A4"**, que é uma passagem manual com VoiceOver, não código. | 03 §6 | A7 fica bloqueado até essa passagem existir. Sem ela, não se sabe se o texto alternativo é necessário |
| **Storybook de `DataTable` e `NavMenu`** depende de A1–A8 (D-S7), mas o único pré-requisito real é o teste de teclado e de leitor de ecrã. | 04 §3 (D-S7) | Manter a decisão. S4 parte a família `dados` em duas: `StatCard` primeiro; tabela e navegação quando A6–A8 estiverem fechados |

---

## 4. Sequência global

A sequência segue dependências, não a numeração de cada documento de origem.
A coluna **Rotina** indica se o lote pode correr numa execução cloud sem browser
(ver a [rotina](../operations/04-rotina-diaria.md)). Essa capacidade **não** torna o lote
elegível para a rotina de remediação: essa lista só muda por ordem do proprietário.

### Fase 0 — Decisões (sem código)

Respostas do proprietário, por blocos da secção 2. Entrega: documento de decisões
atualizado. Nenhum PR de código.

### Fase 1 — Testes sem decisão (R0)

| Lote | Conteúdo | Depende de | Verificação | Rotina |
| --- | --- | --- | --- | --- |
| **L1** | Testes diretos de `Alert`, `Loading`, `EmptyState`, `StatCard`, `SelectField` e `DecimalInput` (A1 ∪ C6). Só testes | — | `pnpm test`, `lint`, `typecheck` | Sim |
| **L2** | Teste de foco preso no diálogo. Se o jsdom não suportar `showModal`, o caso fica registado para o browser (A2) | L1; confirmar `showModal` no jsdom | `pnpm test` | Sim, ou regista-se a limitação |
| **L3a** | Contraste de foco e de `surface-raised` (A3 sem as bordas). Só testes | L1 | `pnpm test` | Sim |
| **L4** | `TextField`, `SelectField` e `MoneyField` fundem o `aria-describedby` do chamador, como `DecimalInput` (C1, desvio G1) | L1 (testes de `SelectField`) | `pnpm test`; teste novo de G1 | Sim (R1) |

**Porquê primeiro.** Estes lotes fixam o comportamento atual antes de qualquer
alteração. L4 é o primeiro a mudar código, e só deve começar depois de L1 garantir a
cobertura dos campos.

### Fase 2 — Componentes e tokens (depois de decisões)

| Lote | Conteúdo | Depende de | Risco | Prova visual | Rotina |
| --- | --- | --- | --- | --- | --- |
| **L5** | `busyLabel` sem texto fixo; rever os 6 usos de `busy` nas páginas (C2, desvio G2) | D-C1; L4 | R2 | Sim, texto visível | Não |
| **L6** | `ConfirmDialog` aceita `busy` e desativa a confirmação (C3, G7) | D-C2 | R2 | Não | Não |
| **L7** | Alinhar contentores de `Loading` e `EmptyState` (C7, G6) | D-C3 | R2 | Sim | Não |
| **L8** | `BenefitCardsPage` usa `Field`, `TextField` e `MoneyField` da `ui/` e remove as cópias locais (C4, G3) | Reserva de áreas | R2 | Sim | Não |
| **L9** | Ajuste de `--color-border-strong` até 3:1 nos dois temas, com L3b (A4) | D-A3; prova antes e depois | R2 | Sim | Não |
| **L10** | `eslint-plugin-jsx-a11y` com regras reduzidas (A5) | D-A1; ADR | R1 (dependência) | Não | Não |
| **L11** | Ligação para saltar conteúdo (A6) | D-A5 | R1 | Sim | Não |
| **L12** | Tokens mortos, sombras e `--font-mono`; eliminar recursos fixos (T1) | D-T1, D-T2 | R2 | Sim | Não |
| **L13** | Pesos e altura de linha (T2); breakpoints (T4); seletor `[data-theme='dark']` (T6); tokens de foco (T5, depois de L12) | D-T3, D-T4, D-T6, L12 | R2 | Sim | Não |
| **L14** | Migrar páginas de `aria-describedby` em bruto para `Field` e `TextField` (C5), uma página por PR | L4 | R2 por página | Sim | Não |

### Fase 3 — Migração das páginas

| Lote | Conteúdo | Depende de | Risco | Rotina |
| --- | --- | --- | --- | --- |
| **L15** | Estilos inline de margens para classes, uma página por PR (T7) | L12, L13 | R2 por página | Não |
| **L16** | Texto alternativo para rótulos de tabela empilhada (A7) | Passagem D-A4 | R2 | Não |
| **L17** | Migrar `role="alert"` das páginas para `Alert` ou `ErrorAlert`, uma página por PR (A8) | Padrões (02); L15 para as páginas já tocadas | R2 por página | Não |

Esta fase toca páginas e deve correr **a par ou depois** da sessão principal, nunca
em paralelo com um lote financeiro na mesma página.

### Fase 4 — Storybook

Só começa com a aprovação de D-S1 e um ADR. Pré-requisitos de fase 1 e 2 estão
indicados em cada lote.

| Lote | Conteúdo | Pré-requisito | Verificação |
| --- | --- | --- | --- |
| **L18 (S0)** | Respostas D-S1 a D-S7 e ADR de dependência, com o próximo número disponível | Aprovação; D-S2 (quando) | Documento e ADR revistos |
| **L19 (S1)** | `apps/web/.storybook/` com `main` e `preview`, scripts `storybook` e `build-storybook`, telemetria desligada, uma *story* (`Button`) | L18 | `build-storybook` local; `lint`, `typecheck`, `test` |
| **L20 (S2)** | Família `formularios` (campos, `MoneyField`, `DecimalInput`, `FormCard`) | L19 | Idem; dados fictícios |
| **L21 (S3)** | Família `feedback` (alertas, estados, `ConfirmDialog`) | L19, L6 | Idem |
| **L22 (S4)** | Família `dados`: `StatCard` primeiro; `DataTable` e `NavMenu` só depois de D-S7 | L19; L1 para tabela e navegação | Idem, mais verificação em ecrã estreito |
| **L23 (S5)** | Addon de acessibilidade, se aprovado | D-S3; L1; dependência própria | Dependência com aprovação própria |
| **L24 (S6)** | Tema forçado nas *stories* | D-T6 (= L13) | Idem |
| **L25 (S7)** | Entrada no CI, se aprovado | L19 a L22 estáveis; D-S6; tempo de execução medido | Alteração ao [CI](../../.github/workflows/ci.yml) com prova do tempo |

**Nota de rotina.** L1, L2, L3a e L4 podem correr numa execução cloud sem browser
(coluna Rotina). Não entram na lista de elegíveis da rotina de remediação sem ordem do
proprietário.

### Fase 5 — Organização no monorepo (sem data)

Só quando existir um **segundo consumidor** de código dos componentes. Até lá,
manter em `apps/web` (secção 3 do [plano 16](../plans/16-biblioteca-componentes-storybook.md)).
A passagem a `packages/ui` exige ADR, ajuste do `pnpm -r` e do CI, e não tem lote
próprio enquanto a condição não se verificar.

---

## 5. Riscos do plano

| Risco | Efeito | Mitigação |
| --- | --- | --- |
| Testes de L3b falham antes de D-A3 | Bloqueia o `main` | Não integrar L3b antes da decisão |
| Lotes de páginas colidem com trabalho financeiro | Conflitos e regressões em código de dados financeiros | Reserva de áreas antes de cada página; um PR por página |
| Mudanças de API (L5, L6) | Mudança de props públicas sem aviso | Confirmação explícita de D-C2 e registo no changelog |
| Prova visual sem browser na rotina | Lotes visuais ficam sem validação | Lotes com prova visual só na sessão interativa |
| Storybook adiantado sem decisão de quando (D-S2) | Dependência antes do tempo | L18 só depois da resposta a D-S2 |

---

## 6. Limitações desta versão

- Documento de **planeamento**. Nenhum lote foi executado nem testado. Os testes
  de L1 a L4 ainda não existem; a sua viabilidade no jsdom (L2) não foi verificada.
- As recomendações são as dos documentos de origem. Não se acrescentaram decisões.
- Não há estimativa de esforço por lote. Só a ordem e as dependências.
- A verificação do Storybook é a planeada (S0 a S7), não uma medição de tempo de *build*.

---

## 7. Continuidade

- **Próxima execução (área 6 concluída nesta versão):** manter este plano e
  reavaliá-lo depois da resposta a cada bloco de decisões da secção 2. Não repetir
  as medições da secção 1 sem uma razão (ver condição da secção 1, princípio 6).
- **Se houver resposta do proprietário:** atualizar o estado do bloco na secção 2
  e o [plano mestre 16](../plans/16-biblioteca-componentes-storybook.md) na mesma alteração.
- **Quando um lote for iniciado:** o estado passa para o plano 16, não para este documento.
