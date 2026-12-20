# ADR-0040 — Tokens de tema com `light-dark()`, uma definição por token

| Campo | Valor |
| --- | --- |
| **Estado** | Aceite (19/12/2026) |
| **Data** | 2026-12-19 |
| **Gate** | — |
| **Aprovador** | Proprietário, pedido de 19/12/2026 («começar bem» a organização dos tokens). Altera a forma de implementar D-T6 de [17](../plans/17-tokens-de-design.md) |
| **Estende** | [ADR-0043](ADR-0043-design-system-storybook-e-acessibilidade.md) (o seletor de tema deixa de ser um espelho duplicado; resolução de tema em [ADR-0042](ADR-0042-temas-nomeados-sobre-a-camada-primitiva.md)) |
| **Substitui** | — |
| **Substituído por** | — |

## Contexto

Em `apps/web/src/styles.css` cada cor do tema escuro estava definida duas vezes: no
`@media (prefers-color-scheme: dark)` e no seletor `:root[data-theme='dark']`. Um teste
de contraste só garantia que os dois valores não divergiam. Além disso, havia uma
referência a `--border` que não existia e fallbacks com cores fixas em páginas.

## Decisão

1. **Uma definição por token.** Os tokens que mudam com o tema usam
   `light-dark(valor-claro, valor-escuro)`. Não há media query de tema nem bloco duplicado.
2. **O tema segue `color-scheme`.** `:root` declara `color-scheme: light dark`, o que
   segue o sistema. `:root[data-theme='light']` e `[data-theme='dark']` só mudam
   `color-scheme`, para forçar um tema.
3. **Sem tokens sem uso.** `--color-surface-raised` foi removido. Tokens sem uso não ficam
   à espera de um componente futuro.
4. **Sem fallbacks.** Nenhum `var(--x, valor)` nas páginas nem nos componentes. Um token em
   falta tem de falhar à vista, não passar em silêncio.
5. **Espaçamento contínuo.** `--space-7` (2,5 rem) preenche o hiato entre `--space-6` e
   `--space-8`. Os valores existentes não mudam.
6. **Identidade fora deste ADR.** Os valores de cor são os atuais. Não são uma identidade
   visual aprovada: essa decisão tem frente própria e, quando for tomada, muda só os valores.

## Verificação

- `ui/contrast.test.ts` lê os dois temas a partir de cada `light-dark()`, e um teste
  garante que não há `prefers-color-scheme` nem seletor duplicado.
- 82 capturas do Storybook (41 histórias × 2 temas), comparadas com o build anterior: 80
  iguais pixel a pixel. As restantes diferenças são nas histórias de `ConfirmDialog`, que
  também diferem entre duas capturas do mesmo build (ruído da captura).
- Não verificado: as páginas reais, a 1280 e 390 px, nos dois temas. Fica para a rotina de
  percursos de browser.

## Compatibilidade

`light-dark()` exige Chrome 123+, Safari 17.5+ ou Firefox 120+. Browsers mais antigos
ignoram a declaração e ficam sem cor de tema. A aplicação é de uso pessoal e o
proprietário usa browsers atuais. Se isto mudar, um fallback de tema claro cabe num
commit próprio.

## Alternativas consideradas

### A — Manter media query e espelho manual

Recusada. Obriga a manter dois blocos iguais, e o teste só apanha a divergência depois.

### B — Tema só por JavaScript (`data-theme` definido no arranque)

Recusada. Acrescenta um script inline antes da primeira pintura e uma dependência de estado
que a CSS não precisa.
