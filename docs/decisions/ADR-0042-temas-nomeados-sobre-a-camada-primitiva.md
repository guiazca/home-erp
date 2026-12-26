# ADR-0042 — Temas nomeados sobrepõem a camada primitiva

| Campo | Valor |
| --- | --- |
| **Estado** | Aceite (19/12/2026) |
| **Data** | 2026-12-19 |
| **Gate** | — |
| **Aprovador** | Proprietário, pedido de 19/12/2026 (o design system tem de aceitar vários temas, com um tema central) |
| **Estende** | [ADR-0040](ADR-0040-tokens-de-tema-com-light-dark.md) |
| **Substitui** | — |
| **Substituído por** | — |

## Contexto

O tema central é a identidade HG Outline 06 ([ADR-0041](ADR-0041-identidade-visual-hg-outline.md)). Outras pessoas podem querer criar e usar temas próprios. Até agora o DS só distinguia claro e escuro, com `light-dark()` nos tokens semânticos (ADR-0040). Não havia forma de um tema nomeado entrar sem editar os tokens semânticos.

## Decisão

1. Um **tema** é um bloco `:root[data-theme='<id>']` em `apps/web/src/themes.css` que sobrepõe **apenas primitivos**: `--brand-*` e `--slate-*`.
2. Os tokens semânticos (`--color-*`, `--space-*`, etc.) não são redefinidos por temas. Continuam com uma única definição em `styles.css`, e obtêm os valores dos primitivos por `var()`.
3. O modo claro ou escuro continua a ser decidido por `color-scheme` (sistema ou `data-theme='light'|'dark'`). Um tema nomeado funciona nos dois modos, porque os primitivos são sobrepostos por igual.
4. Os ids de tema são registados em `apps/web/src/themes/registry.ts`. `light`, `dark` e `auto` são reservados.
5. Qualquer tema tem de passar, nos dois modos, os mesmos testes de contraste do tema central. O teste `themes.test.ts` falha se um tema registado não tiver bloco, se um bloco não estiver registado, ou se sobrepuser algo que não seja primitivo.
6. Exemplo incluído: `alto-contraste`. É uma escolha técnica minha, para provar o mecanismo; não é uma decisão de marca.

## Alternativas consideradas

### Alternativa A: redefinir os tokens semânticos em cada tema
Recusada: multiplica as definições por tema e é exatamente o problema que o ADR-0040 resolveu.

### Alternativa B: temas em runtime, com JavaScript a escrever variáveis CSS
Recusada por agora: exige um seletor na interface e um sítio para guardar a escolha, o que é uma funcionalidade. O mecanismo CSS fica pronto e o seletor pode vir depois.

## Consequências

### Positivas
- Um tema novo é um bloco de primitivos e passa a ser testado automaticamente.
- O tema central e os temas de terceiros usam o mesmo caminho.

### Negativas
- Um tema que altere primitivos afeta todos os tokens que os usam; isso só é controlável pelo teste de contraste, que cobre os pares de texto e de contorno, não todos os usos.
- Não há seletor de tema na aplicação. Só o Storybook o usa.

## Tema da instalação (Docker)

- A variável `HOME_ERP_THEME` (em `deploy/compose.prod.yaml`, por omissão `auto`) define o tema da instalação. Não é variável de build: o bundle é o mesmo para todas as instalações.
- No arranque, `deploy/web-entrypoint.d/10-home-erp-config.sh` escreve `/tmp/home-erp/config.js`, servido pelo nginx em `/config.js`. Só aceita letras minúsculas e hífen; a lista de temas válidos é a de `apps/web/src/themes/registry.ts`.
- Precedência: escolha da pessoa (localStorage) > `HOME_ERP_THEME` > automático.
- Sem `ThemeProvider` nem contexto: `apps/web/src/theme/theme.ts` resolve e aplica o tema antes de React montar.
- Não verificado com Docker a correr neste ambiente: a verificação foi do script de arranque e dos testes unitários.

## Revisão de 19/12/2026: temas extra são da instalação, não do bundle

- O tema central fica no bundle (`:root` de `styles.css`). Temas extra **não** são compilados: são ficheiros `<id>.css` montados pela instalação em `/srv/home-erp-themes` (`HOME_ERP_THEMES_DIR`, por omissão `deploy/themes`, só leitura).
- A lista de temas montados chega à aplicação em `/config.js`. O seletor mostra os modos do sistema e esses temas. A aplicação carrega `/themes/<id>.css` quando o tema é escolhido.
- Adicionar um tema não exige nova compilação nem mudar código: copiar o ficheiro, definir `HOME_ERP_THEME` se for o padrão, e reiniciar o contentor.
- O contrato não mudou: o tema só sobrepõe primitivos, e o teste de contraste (`src/ui/contrast.test.ts`) lê `deploy/themes-examples/` e `deploy/themes/`. **Antes de montar um tema novo, correr esse teste com o ficheiro no lugar** (`pnpm --filter @home-erp/web test contrast`). Um tema da instalação que falhe o contraste não é validado pelo build de produção.
- `alto-contraste` deixa de estar no bundle e passa a exemplo em `deploy/themes-examples/`.

## Completude dos temas instalados (26/12/2026)

- Substitui a regra de 19/12 («temas parciais herdam do tema central»). Um tema da instalação define **todos** os primitivos que a camada semântica usa (derivados de `styles.css`); um tema parcial falha o contrato de build.
- O contrato de build (`src/theme/installed-themes.test.ts`) verifica a forma (um bloco, só primitivos, nomes existentes, cores hex, sem regras fora do bloco), a completude e o contraste (`src/ui/contrast.test.ts`).
- Em runtime, o seletor continua a mostrar um aviso com os primitivos que faltam, para temas montados sem passar o contrato. O tema é aplicado na mesma; os valores em falta são os do tema central.
