# Planeamento do Storybook

**Estado (19/12/2026):** Storybook 11 instalado em `apps/web` (`.storybook/`, scripts
`storybook` e `build-storybook`), com os 19 componentes de `src/ui/` documentados (histórias
com `autodocs`, pastas por camada, páginas de visão geral e de tokens). Decisões D-S1 a D-S7
tomadas em [ADR-0039](../decisions/ADR-0039-design-system-storybook-e-acessibilidade.md).
As secções 1 e 3 abaixo descrevem o estado de 14/12/2026 e ficam como histórico. Estado
atual: `DataTable` e `NavMenu` têm história (D-S7 revisto); entrada no CI (S7) feita só
quando o DS muda. Não existe: addon de acessibilidade (S5), que aguarda decisão própria.

**Medido a:** 14/12/2026, sobre `origin/main` `659834e`, por leitura de código e de
documentação. Não se instalou nem executou nada.

**Fontes de decisão (não se repetem aqui):**
- Mandato F-DS em [04-queued-mandates](../plans/04-queued-mandates.md#f-ds--design-system-e-storybook).
- Proposta de 26/11 em [13](../plans/13-design-system-proposta.md), secções 2, 3 e 4.
- Plano mestre [16](../plans/16-biblioteca-componentes-storybook.md), secções 2 e 3.
- Fichas de componente e estados em [02](02-padroes-de-componente.md), secções 3 a 6.
- Acessibilidade e testes em [03](03-acessibilidade-e-testes.md).

Este documento não repete a ficha de cada componente nem a regra dos montantes:
aponta para a ficha de [02](02-padroes-de-componente.md). Estado atual e intenção
futura estão em secções separadas.

---

## 1. Estado atual

### 1.1 Componentes que o Storybook ilustraria

Exportações de `apps/web/src/ui/index.tsx` (14 de dezembro):

| Família (proposta deste documento) | Exportações |
| --- | --- |
| Ações | `Button` |
| Formulários | `Field`, `TextField`, `SelectField`, `DecimalInput`, `MoneyField`, `FormCard` |
| Feedback e estados | `Alert`, `ErrorAlert`, `Loading`, `EmptyState`, `QueryState`, `ConfirmDialog` |
| Dados | `StatCard`, `DataTable` (em `DataTable.tsx`) |
| Navegação | `NavMenu` (em `NavMenu.tsx`) |
| Utilitário, sem interface | `problemMessage` |

São 16 componentes visuais e um utilitário. Não há componente órfão: cada um tem
pelo menos um uso na aplicação (regra de dois usos do [`ui/README.md`](../../apps/web/src/ui/README.md)).

**Desvios entre código e documentação (registados, não corrigidos aqui):**

- `DecimalInput` é exportado, mas não aparece na tabela do
  [`ui/README.md`](../../apps/web/src/ui/README.md). A ficha de componente
  (02, secção 6) deve cobri-lo ou dizer porque não o cobre.
- A proposta 13 (secção 2) fala em `useProblemMessage`. O código exporta
  `problemMessage`, uma função e não um *hook*. A nomenclatura usada nas *stories*
  deve seguir o código.

### 1.2 Ferramentas já instaladas e reutilizáveis

| Ferramenta | Versão no `package.json` | Papel num Storybook |
| --- | --- | --- |
| Vite | `^6.2.0` (`apps/web/vite.config.ts`) | Já existe; um Storybook com o builder Vite não adiciona um segundo *bundler* |
| React e React DOM | `^19.0.0` | Mesma versão da aplicação |
| TypeScript | `^5.7.3` | `typecheck` já cobre o código |
| Vitest | `3.2.7` (`@vitest/coverage-v8`) | Continua a ser o oráculo do comportamento |
| Testing Library | `@testing-library/react` `^16.3.3`, `@testing-library/dom` `^10.4.2` | Testes de `ui.test.tsx` |
| jsdom | `^31.0.1` | Ambiente dos testes |

### 1.3 Testes e verificações existentes

- `apps/web/src/ui/ui.test.tsx`: comportamento de componentes.
- `apps/web/src/ui/contrast.test.ts`: 36 verificações de contraste de texto
  (ver [03](03-acessibilidade-e-testes.md)).
- `scripts/e2e/`: percursos em Chrome headless, sem dependências, sobre base
  descartável (ver o [README](../../scripts/e2e/README.md)). Verificam percursos
  completos, não componentes isolados.

### 1.4 Ausente

- `.storybook/` e script `storybook` / `build-storybook` em `apps/web/package.json`.
- *Stories* de qualquer componente.
- Qualquer addon de acessibilidade ou de testes de interação.
- `packages/ui` (ver a secção 3 do [plano 16](../plans/16-biblioteca-componentes-storybook.md)).

---

## 2. Enquadramento e restrições

- **Dependência estrutural.** O Storybook está no backlog. Só o proprietário o
  autoriza. Storybook não é uma funcionalidade para o utilizador final, mas é uma
  dependência estrutural: continua a pedir aprovação.
- **Ordem do mandato F-DS.** A decisão de biblioteca de design e o Storybook vêm
  depois de o frontend financeiro estar funcional e integrado ao backend.
- **Âmbito exigido pelo mandato.** *Stories* reais dos componentes que a aplicação
  usa, incluindo estados de erro, vazio, carregamento e casos-limite monetários;
  verificações de acessibilidade; comportamento responsivo.
- **Restrições do mandato.** Sem Chromatic, sem alojamento externo, sem publicação
  pública. Só infraestrutura local dentro do repositório.
- **Reabertura do ADR-0003.** O [ADR-0003](../decisions/ADR-0003-react-vite-frontend.md)
  aponta MUI como design system. O mandato F-DS reabre essa escolha, e isso é
  matéria separada do Storybook. O Storybook **não exige** essa reabertura: as
  primeiras *stories* usam os componentes de `ui/` tal como existem. Se a biblioteca
  mudar, as *stories* acompanham ou são reescritas, e por isso os lotes são pequenos.
- **Dados fictícios.** Nenhum montante, conta, cartão, nome ou documento real.

---

## 3. Decisões que o proprietário tem de tomar

Nenhuma destas decisões foi tomada. A recomendação de cada uma é do agente e
pode ser recusada.

| ID | Decisão | Recomendação | Porquê |
| --- | --- | --- | --- |
| **D-S1** | Aprovar o Storybook como dependência de desenvolvimento, com o builder Vite | Sim, com o builder Vite | Reutiliza o Vite 6 já instalado; não introduz segundo *bundler* |
| **D-S2** | Quando instalar | Quando o proprietário autorizar | Dependência estrutural: exige decisão expressa do proprietário |
| **D-S3** | Addons: acessibilidade e testes de interação | Acessibilidade só depois do lote A1 de [03](03-acessibilidade-e-testes.md) e com aprovação própria. Testes de interação não no primeiro lote | Vitest e Testing Library já são o oráculo; dois oráculos para o mesmo comportamento são manutenção a dobrar |
| **D-S4** | Telemetria | Desativar antes do primeiro arranque | O Storybook tem telemetria própria e desativável; a opção exata confirma-se no momento da instalação |
| **D-S5** | Localização | `apps/web/.storybook/` e *stories* em `apps/web/src/ui/stories/` | Mantém a decisão da secção 3 do [plano 16](../plans/16-biblioteca-componentes-storybook.md): sem pacote novo |
| **D-S6** | Entrada no CI | Não entrar no CI no primeiro lote; só script local | Medir o tempo e a estabilidade do build antes de alterar o [CI](../../.github/workflows/ci.yml) |
| **D-S7** | *Stories* de `DataTable` e `NavMenu` | *Revisto em 19/12/2026 pelo proprietário: têm história e docs (ver ADR-0039).* Antes: só depois da área de acessibilidade e de testes (lotes A1 a A8 de 03) | A ficha 02 (secção 6) já adia estas duas famílias pelas regras de teclado e de ecrã estreito |

---

## 4. Organização das *stories*

### 4.1 Localização e nomes

- Uma pasta `apps/web/src/ui/stories/` com um ficheiro por família: `acoes`,
  `formularios`, `feedback`, `dados`, `navegacao`. Não se cria um ficheiro por
  componente enquanto a família couber num ficheiro legível.
- Títulos das *stories* (campo `title`) em inglês, como código. Texto visível dentro
  da *story* em português europeu, como a aplicação.
- Cada *story* tem nome pelo **estado** que mostra (`Erro`, `Vazio`, `Carregamento`,
  `Valor-limite`), não por variante visual. Assim a lista de estados de
  [02](02-padroes-de-componente.md), secção 3, é o índice natural.

### 4.2 Matriz de cobertura proposta

A matriz diz que estados e casos cada componente terá. Cada linha aponta para a
ficha, que é a fonte única dos estados.

| Componente | *Stories* previstas | Lote |
| --- | --- | --- |
| `Button` | Primário, secundário, perigo, ocupado (`busy`, com `busyLabel`) | S1 (piloto) |
| `Field`, `TextField`, `SelectField` | Vazio, com ajuda, com erro, desativado | S2 |
| `MoneyField`, `DecimalInput` | Vazio, positivo, negativo com sinal explícito, zero, valores-limite definidos na regra de montantes de [02](02-padroes-de-componente.md) (secção 4) | S2 |
| `FormCard` | Estado inicial, com erro, a guardar | S2 |
| `Alert` | Três tons: `error`, `warning`, `info` | S3 |
| `ErrorAlert`, `problemMessage` | Erro de rede; erro com mensagem de problema; erro desconhecido | S3 |
| `Loading`, `EmptyState`, `QueryState` | Carregamento com e sem etiqueta própria; vazio com e sem conteúdo; erro; sucesso | S3 |
| `ConfirmDialog` | Aberto, ação normal, ação perigosa | S3 |
| `StatCard` | Positivo, negativo, com ajuda, valor-limite | S4 |
| `DataTable` | Ecrã largo e ecrã estreito | S4, só depois de D-S7 |
| `NavMenu` | Ecrã largo e ecrã estreito com botão de menu | S4, só depois de D-S7 |

### 4.3 Dados e verificação visual

- **Dados fictícios** escritos dentro do ficheiro da *story*, com nomes genéricos
  (`Conta exemplo`, `Categoria exemplo`) e montantes sintéticos. Não se criam
  *fixtures* partilhadas antes de haver dois consumidores.
- **Tema.** Enquanto só existir o tema automático, a *story* usa o do sistema. Um
  seletor de tema forçado depende do lote T6 de [17](../plans/17-tokens-de-design.md)
  (decisão D-T6).
- **Pontos de largura.** Usar os valores de referência de [17](../plans/17-tokens-de-design.md)
  (D-T4, ainda pendente): por agora, 380 px e 820 px.
- **Regressão visual** com comparação de imagens só se for dependência aprovada e
  local. Serviços externos de comparação ficam fora (mandato F-DS).

---

## 5. Relação com os testes existentes

| Ferramenta | O que prova | O que o Storybook acrescenta |
| --- | --- | --- |
| Vitest e Testing Library (`ui.test.tsx`) | Comportamento e nomes acessíveis | Nada; continua a ser a fonte da verdade do comportamento |
| `contrast.test.ts` | Contraste de texto | Nada no primeiro lote; contraste de bordas e foco é o lote T3 de [17](../plans/17-tokens-de-design.md) |
| Percursos E2E (`scripts/e2e`) | Percursos completos com base descartável | Nada; as *stories* não entram nos percursos |
| Storybook (proposto) | Estados e casos-limite **visíveis** e consultáveis, para o proprietário e para revisão | Documentação executável e inspeção visual local |

Regra: se uma *story* quiser provar algo que um teste não prova, esse teste escreve-se
primeiro no Vitest.

---

## 6. Plano de implementação por lotes (planeamento, não iniciado)

Cada lote é um PR, com reversão por `git revert`. Nenhum começa antes da aprovação
indicada.

| Lote | Conteúdo | Pré-requisito | Verificação mínima |
| --- | --- | --- | --- |
| **S0** | Decisões D-S1 a D-S7 e um ADR de dependência (próximo número disponível) | Aprovação do proprietário | Documento e ADR revistos |
| **S1** | `.storybook/` com `main` e `preview`, scripts `storybook` e `build-storybook`, telemetria desligada, uma *story* (`Button`) | S0 | `build-storybook` local; `pnpm lint && pnpm typecheck && pnpm test`; `pnpm secret-scan` |
| **S2** | Família `formularios` (campos, `MoneyField`, `DecimalInput`, `FormCard`) | S1 | Idem; *stories* com dados fictícios |
| **S3** | Família `feedback` (alertas, estados, `ConfirmDialog`) | S1 | Idem |
| **S4** | Família `dados` (`StatCard`; `DataTable` e `NavMenu` só após D-S7) | S1 e, para tabela e navegação, lote A1 de 03 | Idem, mais verificação em ecrã estreito |
| **S5** | Addon de acessibilidade, se aprovado | D-S3 e lote A1 de 03 | Dependência própria, com a sua aprovação |
| **S6** | Tema forçado nas *stories* | T6 de 17 (D-T6) | Idem |
| **S7** | Entrada no CI, se o proprietário aprovar | S1 a S4 estáveis; D-S6 | Tempo de execução medido antes da alteração |

Quando o Storybook for instalado, o [estado atual](../operations/01-current-state.md)
é atualizado nessa altura, não antes.

---

## 7. Riscos

| Risco | Mitigação |
| --- | --- |
| Uma pessoa terá de manter mais uma dependência estrutural | Só o builder Vite já existente; S1 com uma *story*; revisão de atualizações como qualquer dependência |
| *Stories* ficam obsoletas se a biblioteca de design mudar (ADR-0003) | Lotes pequenos; *stories* só para `ui/`; a reabertura do ADR-0003 é decidida em separado |
| Duplicação da ficha de componente | A ficha em 02 é a fonte única; a *story* aponta para ela |
| Dados reais em *fixtures* ou capturas | Dados sintéticos escritos à mão; sem importação de dados de desenvolvimento |
| Telemetria ou tráfego externo | Telemetria desligada (D-S4); só build local; sem alojamento |
| Dependência estrutural sem autorização | Instalação só com decisão expressa do proprietário (D-S2) |

---

## 8. Limitações desta versão

- Não se verificou a compatibilidade de versões do Storybook com React 19 e Vite 6.
  Verifica-se no lote S0, antes de instalar.
- Não se mediu o tamanho da instalação nem o tempo do `build-storybook`.
- A telemetria e a sua opção de desativação não foram confirmadas na versão que se
  vier a instalar (D-S4).
- Não se leram as assinaturas completas de `QueryState` e `ConfirmDialog` para as
  *stories*; a matriz da secção 4.2 é o plano, não a lista final de *props*.
- Sem alterações ao código, às dependências ou à configuração.

---

## 9. Próxima execução

A área 6 está consolidada em [05](05-plano-de-implementacao.md) (15/12). Os lotes S0 a S7
deste documento são os L18 a L25 desse plano, na fase 4. Próxima execução (documental, sem código):

1. Reavaliar a fase 4 do 05 quando o proprietário responder a D-S1 a D-S7.
2. Se não houver resposta, registar a verificação de compatibilidade de versões
   para S0 como ficha de leitura, sem instalar nada.
