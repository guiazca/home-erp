# ADR-0045 — Ferramenta de testes E2E: decidir entre Cypress e Playwright antes de automatizar

| Campo | Valor |
| --- | --- |
| **Estado** | Aceite (19/12/2026) |
| **Data** | 2026-12-19 |
| **Gate** | Fora de Gate (ferramenta de teste) |
| **Aprovador** | Proprietário, em 19/12/2026: aprovação geral («aprovo tudo que você achar melhor»), que cobre esta recomendação |
| **Substitui** | — |
| **Substituído por** | — |

## Contexto

Hoje não há automatização E2E em CI. Existe um harness próprio, sem dependências,
em [scripts/e2e/](../../scripts/e2e/README.md): usa um Chrome ou Chromium instalado,
em modo headless, por DevTools Protocol, com perfil temporário. Cobre percursos
(cartões de alimentação, contratos, calendário, reembolsos, família, convite num
segundo browser), teclado, foco, contraste do texto desenhado e exceções em páginas
a 1280 e 390 px. **Não corre em CI** e exige uma base descartável e a aplicação
a correr.

Nem Cypress nem Playwright estão instalados como dependência do projeto. O Playwright
aparece em três sítios, sem decisão formal: como peer opcional do Vitest no lockfile
(`@vitest/browser-playwright`, não instalado); como E2E recomendado na tabela de
[estratégia de frontend](../architecture/04-frontend-strategy.md) (com Cypress como
alternativa); e como ferramenta prevista no [plano do Gate 1](../plans/01-gate-1-plan.md).
Esta decisão formaliza essa intenção, ou corrige-a.

A issue [#109](https://github.com/guiazca/home-erp/issues/109) fixa a ordem: primeiro
a validação funcional seletiva da QA-001, depois a Component Library e o Storybook
([#5](https://github.com/guiazca/home-erp/issues/5), já com [ADR-0043](ADR-0043-design-system-storybook-e-acessibilidade.md)),
e só então a escolha da ferramenta e a automatização. Nenhum teste E2E novo deve ser
escrito antes desta decisão.

Ainda não se sabe, medido neste projeto: estabilidade dos percursos, tempo de
execução no CI, custo de manutenção. Esta decisão baseia-se em características
conhecidas das ferramentas, não numa comparação executada.

## Decisão

Adotar **Playwright** como ferramenta E2E, quando o proprietário aprovar esta
decisão. Manter as verificações de acessibilidade e de contraste do harness atual
como código próprio do projeto, sobre o mesmo driver, e não as perder na migração.

Aprovado pelo proprietário a 19/12/2026. A aprovação cobre a escolha da ferramenta e não instala nada: a dependência só entra depois da prova de conceito do plano abaixo e de uma nova aprovação para adicionar a dependência ao projeto.

## Alternativas consideradas

### Manter só o harness atual (`scripts/e2e`)

Sem dependência nova e já útil. Recusada como solução final porque não corre em CI,
não tem paralelismo nem relatórios de falha por teste, e cada correção de
estabilidade fica por conta do projeto. Continua a ser o ponto de partida durante a
transição e o recurso se a aprovação não vier.

### Cypress

Modelo de execução com fila de comandos (não `async/await`), interface de depuração
forte e documentação extensa. Recusada, com as reservas seguintes, por motivos que
pesam neste projeto:

- Percursos com dois browsers ou duas sessões (o convite num segundo browser) são
  mais difíceis de expressar do que com contextos de browser independentes.
- A fila de comandos afasta o código de teste do modelo `async/await` do resto da
  base de código TypeScript, que é o que a equipa lê todos os dias.
- Um único mantenedor: conta mais a legibilidade do código de teste do que a
  depuração visual, que o Playwright também oferece (rastos e capturas por falha).

Estes pontos são **apreciações**, não medições. A comparação com os mesmos cenários
ainda não foi feita (ver «Quando reconsiderar»).

### Modo de browser do Vitest (não avaliado)

O Vitest pode correr testes num browser real, com o provider do Playwright, e
reutilizaria o runner já existente. Não foi avaliado: os percursos de E2E precisam
da aplicação completa a correr sobre uma base descartável, e o modo de browser do
Vitest está pensado sobretudo para testes de componentes. Fica como hipótese na
comparação do plano abaixo.

## Consequências

### Positivas

- Uma só linguagem de teste (TypeScript, `async/await`), alinhada com o resto da base.
- Execução em CI com relatórios de falha por teste, por browser e com rastos.
- Contextos isolados para percursos com várias sessões.

### Negativas

- Uma dependência de teste nova, com ciclo de atualização próprio. Não é framework,
  ORM, runtime nem base de dados, mas é nova e fica no lockfile. Exige aprovação
  explícita antes de ser adicionada.
- Migração do harness atual: os percursos e as verificações de contraste têm de ser
  reescritos ou portados, e não podem ser dados como cobertos enquanto não correrem.
- Browsers a instalar no CI e no ambiente local, com custo de tempo e de minutos de
  CI. Medido só depois de existir um primeiro percurso.

### Riscos aceites

- A decisão pode vir a revelar-se errada na comparação. A reversão é barata se
  ainda não houver muitos testes escritos: a fase de implementação começa em PRs
  pequenos.
- As verificações de contraste e de teclado do harness atual não têm equivalente
  pronto no Playwright; ficam como código próprio, com custo de manutenção.

## Quando reconsiderar

- A comparação com os mesmos três cenários (um financeiro, um de dois browsers e um
  de teclado) mostrar uma ferramenta claramente mais estável ou mais barata no CI.
- Playwright deixar de ser mantido ativamente, ou exigir runtime que o projeto não
  suporte.
- O harness atual tornar-se o único meio de validar um percurso crítico que a
  ferramenta escolhida não consiga reproduzir.

## Plano se for aprovado

1. Comparação de prova de conceito com os mesmos três cenários, nas duas
   ferramentas, medindo tempo, instabilidade e linhas de código. Registar o resultado
   neste ADR, em nova secção, antes de adicionar a dependência.
2. Só depois, instalar a ferramenta escolhida num PR próprio, com um percurso, e
   correr no CI em `workflow_dispatch` antes de o ligar a PRs.
3. Não substituir o harness atual até os percursos equivalentes passarem.
