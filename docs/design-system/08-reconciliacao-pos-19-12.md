# Reconciliação da documentação com o código (após 19/12/2026)

**Data da medição:** 21/12/2026, sobre `origin/main` `5157550`.
**Atualização 23/12/2026:** secção 4 (contagem de histórias) resolvida com histórico completo, sobre `origin/main` `69de74b`.
**Âmbito:** confrontar as afirmações da documentação da Component Library e do
Storybook com o estado real do código. Não altera código, dependências nem configuração.
Não corre testes nem o Storybook: a medição foi feita por leitura, `grep` e histórico Git.

## Porque existe

Entre 19 e 20/12 o Storybook foi instalado, o CI ganhou um job condicionado e vários
componentes passaram a ter histórias. Os documentos 01 a 07, o plano mestre 16, o índice
e o `ui/README.md` foram escritos em momentos diferentes. Alguns descrevem um estado já
ultrapassado. Este documento regista cada desvio com a evidência, para que a correção
seja feita de forma explícita e não por memória.

## 1. Afirmações desatualizadas

| # | Onde está escrito | O que diz | Estado real (evidência) | Ação |
| --- | --- | --- | --- | --- |
| R1 | [16](../plans/16-biblioteca-componentes-storybook.md) §5, registo de 19/12 | «Não feito: histórias de `DataTable` e `NavMenu`» | Existem `stories/padroes/tabela-dados.stories.tsx` e `menu-navegacao.stories.tsx`; ADR-0043 (atualização de 19/12) e o doc 04 (D-S7 revisto) dizem o mesmo | Acrescentar nota de atualização no registo. Não reescrever a entrada original |
| R2 | 16 §1, linha «Integração do Storybook» | «S5 (addon) e S7 (CI) por fazer» | S7 feito: job `storybook` em `.github/workflows/ci.yml` (linha 101), condicionado por `scripts/ci-scope.sh`. S5 por fazer: só existe `@storybook/addon-docs` | Corrigir a linha: S7 feito, S5 por fazer |
| R3 | [README da pasta](README.md), linha do doc 04 e decisão 1 | «addon e CI por fazer» | Igual a R2 | Corrigir para «addon de acessibilidade (S5) por fazer; CI feito» |
| R4 | [07](07-necessidades-por-modulo.md), secção 3, linha `DateField` | «Propor a entrada em `ui/` num lote próprio. Decisão D-M2» | `DateField` está exportado em `ui/index.tsx` e existe em `ui/fields/DateField.tsx`, criado no commit `dd3b606` (#378), sem decisão D-M2 registada | **Pedido ao proprietário**: ver secção 3 |
| R5 | [ui/README.md](../../apps/web/src/ui/README.md), tabela de componentes | Lista 14 linhas | `index.tsx` exporta 19 componentes e funções. Não estão na tabela: `DateField`, `Checkbox`, `Badge`, `UnsavedChangesGuard`, `useIsDirty` | Completar a tabela quando o README for tocado |
| R6 | [01](01-inventario-e-tokens.md) §2.6 e [17](../plans/17-tokens-de-design.md) §1 | «Iconografia não existe; sem `<svg>`» | Há um `<svg>` em `ui/BrandLogo.tsx` (linha 22), a marca da aplicação, não um sistema de ícones. Não há biblioteca de ícones | Precisar a frase: «sem biblioteca de ícones; uma marca SVG única em `BrandLogo`» |
| R7 | [01](01-inventario-e-tokens.md) §2.5 | `--shadow-sm` e `--shadow-md` declaradas, sem uso | Removidas em 19/12 (D-T1). Já registado em [17](../plans/17-tokens-de-design.md) §6a | Nenhuma no 01; o documento já está marcado como de 05/12 |

## 2. Afirmações confirmadas

- **Tokens removidos:** `--shadow-sm`, `--shadow-md` e `--font-mono` não aparecem em
  `apps/web/src` (pesquisa sem resultados), em linha com a secção 6a do doc 17.
- **Histórias por componente:** o ADR-0043 diz que um teste (`ui/completude.test.ts`)
  falha se um componente exportado não tiver história com documentação. Não foi
  executado nesta medição; a afirmação vem do ADR e do próprio ficheiro de teste.
- **Sem biblioteca de ícones:** confirmado. Nenhuma dependência de ícones em `package.json`.
- **Storybook local:** scripts `storybook` e `build-storybook` em `apps/web/package.json`,
  porta 6006, sem alojamento externo (mandato F-DS).

## 3. Decisão que falta ao proprietário

**R4 — entrada de `DateField` em `ui/` sem D-M2.** O componente foi criado junto com
a tela Entrada e registo (#378), uma alteração de textos e componentes, e não num lote
próprio como o doc 07 propõe. Pelos critérios do projeto (dois usos reais), o componente
cumpre a regra: 10 usos em 4 ficheiros. Mas a decisão de entrar em `ui/` não está
registada.

Pergunta concreta: o proprietário aceita `DateField` em `ui/` com o contrato atual,
retroativamente? Se sim, o doc 07 fecha D-M2 e o contrato passa para o doc 02. Se não, o
componente fica para revisão num lote próprio.

## 4. Números que não batem

- **Histórias: resolvido em 23/12 com histórico completo (568 commits, só leitura).** O
  registo de 19/12 (plano 16) diz **41 histórias**, e esse número **não se reproduz** em nenhum
  ponto medido. Contagem de `export const` em `apps/web/src/ui/stories/**/*.stories.tsx`:

  | Ponto medido | Commit | Ficheiros | Exportações |
  | --- | --- | --- | --- |
  | Instalação do Storybook (#301, 19/12, 12:38 UTC) | `8779636` | 20 | 57 |
  | Último commit de 19/12 | `8e83769` | 20 | 57 |
  | `origin/main` desta medição (23/12) | `69de74b` | 24 | 72 |

  Os 15 acréscimos vêm de quatro ficheiros criados a 20/12: `campos/caixa-selecao` (4),
  `campos/campos-data` (4) e `primitivos/estado-etiqueta` (5), em `c1494bb` (#371), e
  `padroes/alteracoes-nao-guardadas` (2), em `c90e16b` (#327). As 72 exportações são todas do
  tipo `: Story`. Conclusão: a contagem de 19/12 é **57** e a atual é **72**. A origem do 41
  não foi identificada. O plano 16 mantém a entrada original e recebe uma nota de correção.

## 5. Próxima execução

**Estado a 23/12:** R1, R2, R3 e R6 corrigidos (documentos 16, 01, 17 e README da pasta).
A contagem de histórias está resolvida (secção 4). Por aplicar: R5 (`ui/README.md`, dentro da
aplicação; fica para um lote que possa tocar esse ficheiro); R4 espera resposta do proprietário.

1. Responder a R4 (secção 3).
2. Só depois, retomar o addon de acessibilidade (S5). É dependência estrutural: exige
   aprovação prévia do proprietário, e não entra sem ela.

## 6. Limitações desta medição

- Não foram executados `pnpm test`, `build-storybook` nem o teste de completude.
- Não se verificou visualmente nenhuma história.
- A contagem de componentes e de histórias é textual (`grep`); pode incluir ocorrências
  que não são componentes.
