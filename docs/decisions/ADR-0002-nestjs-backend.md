# ADR-0002 — NestJS e TypeScript no backend

| Campo | Valor |
| --- | --- |
| **Estado** | Aceite |
| **Data** | 2026-08-08 |
| **Gate** | 0 |
| **Aprovador** | Proprietário |

## Contexto

O frontend em React e TypeScript é requisito fixo. O backend estava em aberto. O
sistema é maioritariamente CRUD, validação, autorização, importação de ficheiros e
relatórios, com um único mantenedor e dados sensíveis.

Foram avaliados três candidatos contra dezassete critérios ponderados, com maior
peso em tipagem ponta a ponta, facilidade de manutenção, curva de aprendizagem,
produtividade com apoio de IA e segurança estrutural.

| Candidato | Resultado |
| --- | --- |
| NestJS / TypeScript | 92,2% |
| Go | 86,0% |
| FastAPI / Python | 85,5% |

## Decisão

**NestJS com TypeScript** no backend.

## Alternativas consideradas

### Go

Segundo classificado. Excelente em manutenção previsível, consumo de recursos,
concorrência, observabilidade e deploy. Recusado porque a produtividade em CRUD
extenso — que domina este sistema — é menor, o código é mais explícito e verboso, os
contratos continuariam a precisar de geração para TypeScript, e a integração com
bibliotecas de processamento documental e IA é menos direta. O custo de
aprendizagem não traz benefício ao primeiro vertical.

### FastAPI / Python

Terceiro classificado. Continua a ser a melhor opção do trio para processamento
documental, dados e IA. Recusado porque introduziria uma segunda linguagem e um
segundo ecossistema para uma pessoa manter, porque a tipagem de Python não oferece
as mesmas garantias de compilação, e porque a probabilidade de os modelos Python e
TypeScript divergirem ao longo do tempo é real e cara.

Fica reservado para um componente **isolado** de processamento ou IA no futuro,
mediante ADR próprio que demonstre necessidade.

## Consequências

### Positivas

- Uma linguagem principal em todo o produto; menos mudança de contexto.
- OpenAPI gerado a partir do código, diretamente consumível pelo frontend.
- Arquitetura modular explícita, alinhada com [ADR-0001](ADR-0001-modular-monolith.md).
- Injeção de dependências e estrutura de testes prontas.
- Bom apoio de ferramentas de IA para quem programa sozinho.

### Negativas

- Consumo de memória superior ao de Go.
- O framework convida ao excesso de decorators e de abstrações.
- Runtime Node exige atenção a operações bloqueantes em processamento de ficheiros.

### Riscos aceites

Excesso de abstração é o risco mais provável. Mitigação: o princípio "explícito
acima de mágico" nos
[princípios de arquitetura](../architecture/../constitution/02-architecture-principles.md),
e a regra de não introduzir abstrações para um único caso de uso.

## Quando reconsiderar

- Se surgir um componente cujo perfil de processamento seja incompatível com Node —
  aí a decisão é isolar esse componente, não substituir o backend.
- Se o consumo de memória se tornar um problema medido no host de produção real.
