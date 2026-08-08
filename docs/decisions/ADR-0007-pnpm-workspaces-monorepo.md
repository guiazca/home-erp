# ADR-0007 — Monorepo com pnpm workspaces, sem Nx nem Turborepo

| Campo | Valor |
| --- | --- |
| **Estado** | Aceite |
| **Data** | 2026-08-08 |
| **Gate** | 0 |
| **Aprovador** | Proprietário |

## Contexto

O projeto tem duas aplicações — web e API — mais pacotes partilhados de
configuração e o cliente da API gerado. Frontend e backend partilham linguagem e
evoluem em conjunto.

## Decisão

**Monorepo com pnpm workspaces**, com scripts explícitos no `package.json` da raiz.

Sem Nx, sem Turborepo, sem Lerna.

## Alternativas consideradas

### Repositórios separados

Recusado. Uma alteração de contrato passaria a exigir coordenação entre dois
repositórios, duas pull requests e duas versões — atrito permanente para uma pessoa,
sem benefício algum quando o único consumidor da API é o frontend do mesmo produto.

### Monorepo com Nx ou Turborepo

Recusado **por agora**. Ambos resolvem problemas reais — cache de build, execução
por grafo de dependências, coordenação entre muitos pacotes — que este projeto não
tem com duas aplicações e quatro pacotes.

O custo é imediato: mais configuração, mais conceitos, mais uma ferramenta a
atualizar e a compreender depois de meses sem lhe tocar.

### npm ou yarn workspaces

Recusado por eficiência de instalação e por rigor: o pnpm impede o acesso a
dependências não declaradas, o que evita a classe de bugs em que um pacote funciona
por acidente de hoisting.

## Consequências

### Positivas

- Uma alteração de contrato e o seu consumo cabem numa única pull request.
- Uma versão do TypeScript, do ESLint e das regras, partilhada por todo o projeto.
- Instalação eficiente em disco, relevante numa máquina com 89% de ocupação.
- Dependências não declaradas falham em vez de funcionarem por acaso.

### Negativas

- Sem cache de build entre execuções; `pnpm -r build` reconstrói tudo.
- Ordenação entre pacotes é responsabilidade dos scripts, não de um grafo
  automático.
- O repositório cresce com todo o histórico junto.

### Riscos aceites

À medida que os módulos entrarem, o tempo de build e de testes vai crescer sem
cache. Aceita-se até que se torne um incómodo medido.

## Quando reconsiderar

Adotar uma ferramenta de build de monorepo quando **pelo menos um** destes for
verdade e medido:

- o tempo de build ou de testes em CI se tornar um obstáculo real ao ritmo de
  trabalho;
- a coordenação de ordem entre pacotes deixar de caber em scripts simples;
- o número de pacotes crescer ao ponto de a execução sem grafo desperdiçar tempo
  significativo em cada alteração.
