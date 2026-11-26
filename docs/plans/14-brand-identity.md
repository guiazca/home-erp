# Identidade visual — execução HG Outline 06

Referência: [ADR-0021](../decisions/ADR-0021-brand-identity.md). Relacionado com [#5](https://github.com/guiazca/home-erp/issues/5) e [biblioteca existente](../../apps/web/src/ui/README.md).

## Entregáveis por ordem

- [ ] Arquivar a prancha aprovada de 26/11/2026 (HG Outline 06, não HG Conectado 04).
- [ ] Vetorizar fielmente o símbolo; comparar com a referência antes de aprovar a geometria.
- [ ] Criar SVG autónomos para fundos claros e escuros, monocromáticos e assinatura horizontal.
- [ ] Criar versão simplificada/preenchida para favicon; validar a 16, 24, 32 e 48 px.
- [ ] Gerar favicon ICO e PNG PWA de 192 e 512 px, incluindo variante maskable.
- [ ] Documentar área de proteção, tamanho mínimo, proporções e usos incorretos.
- [ ] Validar tipografia Inter e licença antes de incorporar ficheiros de fonte.
- [ ] Integrar tokens da marca na UI existente sem substituir cegamente tokens semânticos.
- [ ] Criar componente BrandLogo com nome acessível e variantes; testar ambos os temas.
- [ ] Documentar no Storybook apenas após autorização específica e aprovação de dependências.

## Regras

Preservar o contorno HG original, sem efeitos luminosos no uso normal. Gradiente e animação são opcionais para comunicação; respeitar prefers-reduced-motion. As cores de módulos são identificadores, não únicos indicadores de estado. Não implementar módulos futuros por causa dos ícones. SVG sem scripts, recursos remotos ou fontes remotas. Validar contraste de texto e controlos, legibilidade, teclado e regressão visual. Executar lint, typecheck, testes web e build antes de integrar alterações à aplicação.

## Estado

A direção visual está aprovada, não os vetores finais. A prancha original ainda precisa de ser anexada ao repositório. Este PR é documental, não altera UI, dependências, dados, releases ou infraestrutura.
