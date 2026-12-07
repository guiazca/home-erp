# Biblioteca de componentes e Storybook — plano mestre

**Estado:** planeamento. Sem implementação. O Storybook **não está aprovado** e
`packages/ui` **não existe**. A biblioteca atual vive em `apps/web/src/ui/`
(extensão E3, 26/11/2026).
**Última atualização:** 06/12/2026.

Este documento é o ponto de continuidade das execuções de planeamento. Cada área
tem o seu documento aprofundado; aqui fica o estado de cada uma e o que falta.

## 1. Estado das áreas

| Área | Estado | Documento | Próxima ação |
| --- | --- | --- | --- |
| Inventário de componentes e duplicações | Feito (26/11/2026) | [13](13-design-system-proposta.md) | Migração por página, uma de cada vez |
| Design tokens | Inventário e propostas (06/12/2026) | [17](17-tokens-de-design.md) | Decisões D-T1 a D-T6 |
| Organização no monorepo | Proposta: manter em `apps/web` | Secção 3 | Rever quando houver segundo consumidor |
| Padrões de documentação dos componentes | Por fazer | — | Próxima execução |
| Acessibilidade e testes dos componentes | Por fazer; contraste de texto já testado (36 verificações) | — | Próxima execução, depois de 17 |
| Integração do Storybook | Por fazer; dependência por aprovar | Secção 4 | Não iniciar sem aprovação |
| Plano de implementação por lotes | Esboço de tokens (17, secção 5) | 17 | Consolidar quando as áreas estiverem feitas |

## 2. Restrições que se aplicam

- **Congelamento funcional até à 1.0.0.** O Storybook está no backlog
  ([14](14-congelamento-funcional-1.0.0.md)). Só o proprietário o levanta.
- **Só entra um componente com dois usos reais** ([`ui/README.md`](../../apps/web/src/ui/README.md)).
- **Dependências estruturais exigem aprovação.** Storybook, addons de
  acessibilidade e bibliotecas de ícones são dependências estruturais.
- **Sem dados reais.** Exemplos e *stories* usam dados fictícios, nunca montantes,
  contas ou nomes reais.
- **Sem alojamento externo.** O Storybook, se aprovado, corre só em build local
  (mandato F-DS da proposta 13).
- **Documentação, não código.** Esta fase não altera código, dependências nem
  configuração.

## 3. Organização proposta no monorepo

**Situação atual.** Componentes em `apps/web/src/ui/` e a folha de estilos em
`apps/web/src/styles.css`. Não há outro pacote que consuma estes componentes.

**Proposta.** Manter tudo em `apps/web` enquanto não houver um segundo consumidor
de código. Um Storybook dentro do mesmo pacote lê os mesmos componentes e
estilos; não justifica um pacote separado.

**Condição para mudar.** Criar `packages/ui` quando existir um segundo pacote que
precise dos componentes. Até lá, a extração é custo sem benefício, e a regra de
não criar abstrações para um só caso aplica-se.

## 4. Storybook: o que fixar antes de instalar

Estas regras são propostas para quando o proprietário aprovar a dependência. Não
há instalação nem configuração.

- *Stories* só para componentes de `ui/`, com dados fictícios.
- Build local, sem publicação externa.
- Os tokens são documentados numa página de fundações gerada a partir do
  inventário de [17](17-tokens-de-design.md); não se mantém uma segunda lista.
- Qualquer addon de acessibilidade é dependência própria e pede aprovação
  separada. Até lá, a acessibilidade verifica-se com os testes existentes.
- A decisão de adotar o Storybook regista-se num ADR quando for tomada.

## 5. Histórico de execuções

- **06/12/2026.** Missão de Component Library e Storybook. Criado o inventário de
  tokens e de problemas ([17](17-tokens-de-design.md)) e este plano mestre. Sem
  alterações ao código.
  - Próximas áreas, por ordem: padrões de documentação dos componentes; testes e
    acessibilidade dos componentes.
