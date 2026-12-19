# ADR-0041 — Identidade visual Home ERP (HG Outline 06)

| Campo | Valor |
| --- | --- |
| **Estado** | Aceite (19/12/2026) para cores e tipografia. O símbolo vetorial e os ficheiros de marca ficam pendentes |
| **Data** | 2026-12-19 |
| **Gate** | — (a 1.0.0 já foi publicada; a marca não abre Gate nem autoriza módulos novos) |
| **Aprovador** | Proprietário: conceito HG Outline 06 aprovado a 26/11/2026; reabertura pedida a 19/12/2026 |
| **Substitui** | — |
| **Substituído por** | — |

**Nota de numeração.** Esta decisão estava no PR #32 (fechado sem merge a 13/12/2026) como
`ADR-0021-brand-identity`, número que já pertence a `ADR-0021-card-credit-and-card-lines`.
O conteúdo foi recuperado a partir do commit `c2ccffb` e renumerado.

## Contexto

O proprietário aprovou o conceito HG Outline 06 a 26/11/2026: monograma que une H (Home) e
G (Guiazca) por um contorno geométrico modular. A interface usava uma paleta funcional sem
marca. Esta decisão adota a paleta da marca na interface, validada por contraste.

## Decisão

1. **Assinatura:** «Home ERP — by Guiazca». **Slogan:** «Vários módulos. Um único ecossistema.»
2. **Tipografia de referência:** Inter, com `system-ui` como fallback. Inter não é incorporada
   até a licença ser validada (plano 19).
3. **Paleta da marca** em `apps/web/src/styles.css`, como primitivos internos:
   azul profundo `#121C30`, turquesa `#16B8A6`, branco gelo `#F5F7FA`, cinza-azulado `#64748B`,
   turquesa para texto sobre claro `#087F76`.
4. **Uso por token, validado por contraste** (`ui/contrast.test.ts`):
   - **Acento (tema claro):** `#087F76`. O turquesa `#16B8A6` dá 2,49:1 sobre branco e não serve para texto.
   - **Acento (tema escuro):** `#16B8A6`, com texto `#121C30` (6,84:1).
   - **Fundo (tema claro):** gelo `#F5F7FA`. **Texto (tema claro):** navy `#121C30` (15,85:1 sobre gelo).
   - **Fundo (tema escuro):** navy `#121C30`. **Texto (tema escuro):** gelo `#F5F7FA`.
   - **Texto secundário:** mantém os valores atuais. O cinza-azulado da marca dá 4,43:1 sobre
     gelo no tema claro e 3,57:1 sobre navy no tema escuro, abaixo de 4,5:1.
5. **Sem símbolo nesta decisão.** O monograma não é desenhado nem aproximado aqui. Um logótipo
   feito à mão a partir de uma descrição seria inventado. Fica para o plano 19.
6. **Alterações de aspeto são intencionais.** Esta decisão muda a aparência da interface. A
   verificação visual cobre as histórias do Storybook; as páginas ficam por verificar.

## Alternativas consideradas

- **Usar a paleta da marca sem validação.** Recusada: o teal da marca falha o contraste de texto.
- **Manter a paleta funcional e só adotar o logótipo.** Recusada: o proprietário aprovou as cores.
- **Adotar o símbolo antes de cores.** Recusada: o símbolo não está vetorizado nem anexado.

## Consequências

- A marca passa a ser o ponto de partida dos tokens. Mudar a identidade outra vez muda os
  primitivos, não os componentes.
- Os ficheiros originais da prancha ainda não estão no repositório. Faltam a vetorização,
  os favicons, os ícones PWA e o componente `BrandLogo`.
