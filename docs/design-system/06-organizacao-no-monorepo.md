# Organização da biblioteca de componentes no monorepo

**Estado (16/12/2026):** planeamento. Medido em `origin/main` `8b15195`. Nada foi
movido, criado nem configurado. `packages/ui` **não existe**; os componentes vivem
em `apps/web/src/ui/`.

Esta área é a segunda do [roteiro](README.md) e estava pendente, com uma única
secção de três linhas no [plano mestre 16](../plans/16-biblioteca-componentes-storybook.md#3-organizacao-proposta-no-monorepo).
Aprofunda-a. Não repete a regra dos dois usos nem o inventário de componentes:
aponta para eles.

---

## 1. O que existe hoje

### 1.1 Estrutura do monorepo (medido)

| Item | Estado medido |
| --- | --- |
| `pnpm-workspace.yaml` | Declara `apps/*` e `packages/*`. A declaração de `packages/*` já existe, mas **não há nenhum pacote** nessa pasta. |
| Pastas em `packages/` | Inexistente. Zero ficheiros rastreados pelo Git. |
| Apps | `api`, `web`, `mcp-server`, `backup-agent`. Todas com nome `@home-erp/*` e `private: true`. |
| Quem declara React | Só `apps/web`. `mcp-server` e `backup-agent` não o usam. |
| Scripts da raiz | `build`, `test` e `typecheck` usam `pnpm -r`, portanto cobrem qualquer pacote futuro. **`lint` usa `eslint apps`**, portanto um pacote fora de `apps/` ficaria sem lint. |
| Lint | `eslint.config.mjs` usa `projectService` com `tsconfigRootDir` na raiz. Um pacote novo teria de ser incluído na configuração. |
| CI | `scripts/ci-scope.sh` trata qualquer caminho fora de `docs/` e `*.md` como alteração de código (`code=true`). Só `apps/api/*` e alguns ficheiros de raiz ativam a base de dados. Um `packages/ui/` correria lint, typecheck, testes e build, sem ativar a base de dados. |

### 1.2 Componentes em `apps/web/src/ui/` (medido)

| Ficheiro | Conteúdo |
| --- | --- |
| `index.tsx` | Todos os componentes exportados pelo *barrel* |
| `DataTable.tsx`, `NavMenu.tsx` | Componentes em ficheiros próprios |
| `ui.test.tsx` | Testes de comportamento |
| `contrast.test.ts` | Teste de contraste sobre os tokens (ver [03](03-acessibilidade-e-testes.md)) |
| `README.md` | Regras de entrada (dois usos, nome acessível, sem dinheiro calculado) e tabela de componentes |

Os estilos vivem em `apps/web/src/styles.css`, importado só por `main.tsx`. Os
componentes usam classes e tokens semânticos desse ficheiro, não o importam.

### 1.3 Acoplamentos de `ui/` com o resto da aplicação (medido)

Este é o ponto que decide se a extração é barata ou não.

| Dependência | Onde | Efeito numa extração |
| --- | --- | --- |
| `../lib/amount` (`amountRule`, `readField`, `DecimalRule`) | `ui/index.tsx` | `DecimalInput` e `MoneyField` dependem de regras decimais da aplicação. Um pacote não pode importar `apps/web/src/lib`. |
| `../lib/api` (`ApiError`, `ProblemDetails`) | `ui/index.tsx`; teste em `ui.test.tsx` | `QueryState` e `ErrorAlert` conhecem o formato de erro da API. Esta é uma dependência de **domínio de transporte** dentro de um componente visual. |
| `react-router-dom` | `NavMenu.tsx` | Dependência de terceiros, declarada em `apps/web`. Um pacote teria de a declarar como `peerDependency` ou dependência própria. |
| `styles.css` | Classes e variáveis usadas por todos os componentes | Ou o pacote traz a sua folha de tokens, ou a aplicação continua a ser dona dos estilos. |

Nenhum destes acoplamentos é grave hoje, porque tudo está dentro de `apps/web`.
Cada um passa a ser um problema no momento em que `ui/` sair dessa pasta.

### 1.4 Consumidores (medido)

- **35 ficheiros** em `apps/web/src` importam o *barrel* `ui` (contagem por
  `from '…ui'`; não foram contadas importações dinâmicas).
- **Nenhum** consumidor fora de `apps/web`.
- **Nenhuma** aplicação React prevista no [roadmap](../plans/00-roadmap.md)
  para além da web. O roadmap não menciona um segundo cliente de interface.

Storybook não conta como segundo consumidor. Vive em `apps/web/.storybook/`
(decisão D-S5 do [planeamento](04-planeamento-storybook.md)) e lê o mesmo código.

---

## 2. Discrepâncias na documentação (a resolver pelo proprietário)

Encontradas ao cruzar as ADR com o repositório. **Não foram corrigidas aqui:** as
ADR aceites só se alteram por decisão do proprietário.

| Documento | O que diz | O que se mede |
| --- | --- | --- |
| [ADR-0007](../decisions/ADR-0007-pnpm-workspaces-monorepo.md) (Aceite) | Monorepo com «duas aplicações e quatro pacotes» | Há quatro aplicações e nenhum pacote em `packages/`. |
| [ADR-0008](../decisions/ADR-0008-generated-api-client.md) (Aceite) | O cliente gerado chama-se `packages/api-client` | Esse pacote não existe. O [estado atual](../operations/01-current-state.md) (linha 150) diz que o cliente atual é **escrito à mão e provisório**. |
| [plano 16](../plans/16-biblioteca-componentes-storybook.md), secção 3 | «Manter em `apps/web`» | Coerente com o medido. Sem discrepância. |

A ADR-0008 é a única ADR que prevê um pacote partilhado com a aplicação. Se essa
parte nunca for implementada, a passagem a `packages/ui` seria o **primeiro**
pacote partilhado do projeto, e o precedente tem de ser decidido em conjunto.

---

## 3. Opções

| Opção | Descrição | Vantagem | Custo |
| --- | --- | --- | --- |
| **A. Manter em `apps/web/src/ui/`** | Estado atual. Storybook dentro de `apps/web`. | Zero configuração nova. Uma só cadeia de lint, tipos e testes. Cumpre a regra de não abstrair para um caso só. | Se um segundo cliente surgir, a extração terá de ser feita nessa altura, com os acoplamentos da secção 1.3. |
| **B. `packages/ui` já** | Extrair agora, com `package.json`, `tsconfig` e exportações próprias. | Fronteira explícita entre biblioteca e aplicação. | Sem segundo consumidor, é custo sem benefício. Exige resolver os acoplamentos da secção 1.3 **antes**. Obriga a ajustar lint, `projectService` e o CI. |
| **C. `packages/ui` e `packages/api-client` juntos** | Cumpre a ADR-0008 e a ADR-0007 de uma vez. | Resolve a discrepância da secção 2. | Duas extrações numa só alteração. Viola o princípio de lotes pequenos. Não recomendada. |

**Recomendação: A.** Manter em `apps/web` até cumprir o critério da secção 4.
Esta recomendação segue a secção 3 do plano 16, o princípio de não criar
abstrações para um só caso e a regra de que um componente entra com dois usos
reais. Acrescenta o que faltava: os acoplamentos que tornariam a passagem cara.

---

## 4. Critério de passagem a `packages/ui`

A passagem só se justifica quando **todas** estas condições forem verdade e
ficarem registadas:

1. **Existe um segundo consumidor de interface React** que precisa dos componentes
   e que não é a aplicação web. Um Storybook, um protótipo ou um teste não contam.
2. **O consumidor está aprovado ou no roadmap** por decisão registada do
   proprietário, não apenas imaginado.
3. **Os acoplamentos da secção 1.3 estão resolvidos** ou têm plano próprio
   (lote M1 abaixo). Em particular, `ui/` não importa `lib/api` nem `lib/amount`.
4. **Há uma decisão registada** em ADR, porque a passagem altera a estrutura do
   monorepo e a configuração de lint e de CI.

Enquanto faltar uma condição, a passagem fica por fazer. A medida de pressão seria
um consumidor real, não o desejo de arrumar.

Não há medida objetiva de tempo de build que justifique passar a `packages/`.
Esse critério pertence à ADR-0007 e não está atingido.

---

## 5. Impacto no monorepo, se a passagem acontecer

Lista de verificação para quando a condição da secção 4 se verificar. Cada item
é um ponto de falha se for esquecido.

| Área | Alteração necessária | Risco se faltar |
| --- | --- | --- |
| `package.json` da raiz, script `lint` | Passar de `eslint apps` a incluir `packages` | Código da biblioteca sem lint. Falha silenciosa: o CI continua verde. |
| `eslint.config.mjs` | Incluir o novo pacote no `projectService` e garantir o `tsconfigRootDir` correto | Regras de tipo deixam de ser aplicadas. |
| `pnpm-workspace.yaml` | Já declara `packages/*`. Sem alteração. | — |
| `apps/web/package.json` | Declarar `@home-erp/ui` como `workspace:*`. A dependência tem de ser explícita: o pnpm não aceita dependências não declaradas (ADR-0007). | Build falha ao importar. |
| `pnpm-lock.yaml` | Atualizar com `pnpm install` | Lockfile desalinhado; o CI usa `--frozen-lockfile`. |
| `scripts/ci-scope.sh` | Caminhos `packages/ui/*` caem em `code=true`, o que é correto. Não é preciso alterar, mas confirmar com um teste. | Se for alterado sem teste, pode deixar de correr o código. |
| `vite.config.ts` e `vitest` | Testes e cobertura de `packages/ui/src/**`; o `include` atual só cobre `apps/web/src`. | Cobertura medida sem a biblioteca. |
| `tsconfig` | Pacote com `tsconfig` próprio; `paths` `@/*` não se herda | Erros de resolução de módulos. |
| Estilos | Decidir se a folha de tokens vai para o pacote ou fica em `apps/web` | Componentes sem estilo na aplicação, ou o contrário. |
| Documentação | Atualizar o [estado atual](../operations/01-current-state.md) **no momento da passagem**, não antes | Documento a descrever o que ainda não existe. |

A classe de risco de um PR de passagem é, muito provavelmente, **R3**: toca em
dependências, lockfile e configuração de lint e de build. O [Engineering Standard](../engineering/01-engineering-standard.md)
impõe revisão independente nesse caso.

---

## 6. Decisões em aberto

Nenhuma destas é tomada nesta execução. Cada uma tem um efeito diferente.

| Id | Decisão | Recomendação | Efeito |
| --- | --- | --- | --- |
| **D-M1** | Manter `ui/` em `apps/web` até cumprir a secção 4 | Sim | Nenhuma alteração ao código. |
| **D-M2** | Aceitar o critério de segundo consumidor da secção 4 | Sim, com a precisão de que Storybook não conta | Fixa a condição de passagem. |
| **D-M3** | Estado da ADR-0008 (`packages/api-client` como existente) e da ADR-0007 («quatro pacotes») | Decidir se ficam como intenção com nota de estado, ou se são substituídas por ADR nova | Corrige a discrepância da secção 2. Não é urgente. |
| **D-M4** | Onde vivem as regras decimais (`amountRule`, `readField`) quando `ui/` sair de `apps/web` | Adiar até haver consumidor. Se for preciso antes, um módulo puro sem dependências de aplicação | Desbloqueia o lote M1. |
| **D-M5** | `ui/` pode importar `ApiError`? | Não. `QueryState` e `ErrorAlert` deveriam receber a mensagem já traduzida (`problemMessage`), como a proposta 13 prevê | Desbloqueia o lote M1. |

---

## 7. Lotes condicionais

Só se iniciam depois de D-M1 ser revertida pelo proprietário **e** existir um
consumidor. Sem consumidor, nenhum destes lotes é elegível para a rotina.

| Lote | Conteúdo | Classe | Reversível por |
| --- | --- | --- | --- |
| **M1** | Desacoplar `ui/` de `lib/api` e `lib/amount` **dentro de `apps/web`**, sem mover ficheiros. Depende de D-M4 e D-M5. | R2 | `git revert` de um PR |
| **M2** | Criar `packages/ui` com `package.json`, `tsconfig` e exportações, mover os componentes sem alterar comportamento. Depende de ADR. | R3 | `git revert` do PR |
| **M3** | Ajustar lint, `projectService`, cobertura e dependência em `apps/web`. Um PR separado de M2 para que a falha de configuração seja isolada. | R3 | `git revert` do PR |
| **M4** | Storybook passa a ler `packages/ui`, em vez de `apps/web/src/ui`. Depende de aprovação das dependências (ver [04](04-planeamento-storybook.md)). | R2 | `git revert` do PR |

**Regra de tamanho.** Cada lote é um PR. M2 e M3 não se fundem: se a passagem
partir o lint, o `git revert` de M3 não deve arrastar a extração.

---

## 8. Quando reconsiderar

Reabrir esta área quando **qualquer** destes for verdade e estiver medido:

- chegar um segundo consumidor React (secção 4);
- o tempo de lint, typecheck ou testes de `apps/web` for um obstáculo medido;
- o proprietário decidir o estado de ADR-0007 e ADR-0008 (D-M3), o que pode
  mudar o precedente de `packages/`.

---

## 9. Histórico desta área

- **16/12/2026.** Primeira análise aprofundada. Medidos: pastas de pacotes, ciclo
  de lint e CI, acoplamentos de `ui/` com `lib/api` e `lib/amount`, e
  discrepâncias entre ADR-0007, ADR-0008 e o estado atual. Recomendação: manter em
  `apps/web`. Sem alterações ao código.
- **17/12/2026.** Correção de ligações: a referência ao roadmap de gates
  (`00-roadmap-gates.md`), removido na `main` por `55b58f9`, passa a apontar para
  `00-roadmap.md`. Rebase sobre `origin/main` `55b58f9`. Sem alterações ao código.
