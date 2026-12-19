# Identidade visual — execução HG Outline 06

**Estado (19/12/2026):** cores aplicadas aos tokens semânticos ([ADR-0041](../decisions/ADR-0041-identidade-visual-hg-outline.md)).
Ficheiros originais, vetores e favicons continuam por fazer. Ver os itens abaixo.

Referência: [ADR-0021](../decisions/ADR-0021-brand-identity.md). Relacionado com [#5](https://github.com/guiazca/home-erp/issues/5) e [biblioteca existente](../../apps/web/src/ui/README.md).

## Entregáveis por ordem

- [ ] Arquivar a prancha aprovada de 26/11/2026 (ainda não anexada ao repositório) (HG Outline 06, não HG Conectado 04).
- [ ] Vetorizar fielmente o símbolo; comparar com a referência antes de aprovar a geometria.
- [ ] Criar SVG autónomos para fundos claros e escuros, monocromáticos e assinatura horizontal.
- [ ] Criar versão simplificada/preenchida para favicon; validar a 16, 24, 32 e 48 px.
- [ ] Gerar favicon ICO e PNG PWA de 192 e 512 px, incluindo variante maskable.
- [ ] Documentar área de proteção, tamanho mínimo, proporções e usos incorretos.
- [ ] Validar tipografia Inter e licença antes de incorporar ficheiros de fonte.
- [x] Integrar tokens da marca na UI existente sem substituir cegamente tokens semânticos (cores, validadas por contraste; ver ADR-0041).
- [ ] Criar componente BrandLogo com nome acessível e variantes; testar ambos os temas.
- [ ] Documentar no Storybook apenas após autorização específica e aprovação de dependências.

## Regras

Preservar o contorno HG original, sem efeitos luminosos no uso normal. Gradiente e animação são opcionais para comunicação; respeitar prefers-reduced-motion. As cores de módulos são identificadores, não únicos indicadores de estado. Não implementar módulos futuros por causa dos ícones. SVG sem scripts, recursos remotos ou fontes remotas. Validar contraste de texto e controlos, legibilidade, teclado e regressão visual. Executar lint, typecheck, testes web e build antes de integrar alterações à aplicação.

## Estado

A direção visual está aprovada, não os vetores finais. A prancha original ainda precisa de ser anexada ao repositório. Este PR é documental, não altera UI, dependências, dados, releases ou infraestrutura.

## Símbolo HG — versão provisória (19/12/2026)

- O ficheiro vetorial original não foi encontrado. Foi criada uma reconstrução em `apps/web/public/brand/hg-symbol.svg` a partir da prancha PNG.
- A moldura usa `currentColor` (funciona em tema claro e escuro); o G usa o teal `#16B8A6`.
- Limitações conhecidas: o encontro H/G tem uma costura de 0,5 px no traço do H; o brilho (glow) da prancha não foi reproduzido; não foi comparado píxel a píxel com a prancha.
- Feito (provisório): favicon (`apps/web/public/favicon.svg`, ligado no `index.html`), ícones PWA 192 e 512 (`apps/web/public/brand/`), componente `BrandLogo` (`apps/web/src/ui/BrandLogo.tsx`, com testes). O `BrandLogo` não está ligado a nenhuma página nem à barra lateral.
- Por fazer: manifest PWA (não existe no projeto); substituir o símbolo pela versão vetorial original se for encontrada.
