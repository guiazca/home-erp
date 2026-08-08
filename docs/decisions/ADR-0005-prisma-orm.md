# ADR-0005 — Prisma para acesso a dados e migrations

| Campo | Valor |
| --- | --- |
| **Estado** | Aceite |
| **Data** | 2026-08-08 |
| **Gate** | 0 |
| **Aprovador** | Proprietário |

## Contexto

O sistema precisa de acesso tipado à base de dados e, sobretudo, de **migrations
fiáveis e versionadas**. Com dados financeiros e médicos reais, uma migration mal
gerida é uma perda de dados, não um inconveniente.

## Decisão

**Prisma** para acesso a dados e gestão de migrations.

Com duas restrições vinculativas:

1. Tipos gerados pelo Prisma **não atravessam** para a camada de domínio nem para
   os contratos públicos da API.
2. Onde o Prisma não servir, usa-se SQL controlado através dele, de forma
   deliberada e testada — não se contorna o esquema de migrations.

## Alternativas consideradas

### Drizzle

Considerado seriamente. Mais próximo do SQL, menos abstração, bom sistema de tipos.
Recusado por maturidade de migrations inferior à do Prisma no momento da decisão, e
porque a proximidade ao SQL é menos valiosa quando existe a regra de manter o
domínio independente do ORM de qualquer forma.

### TypeORM

Recusado. Histórico de instabilidade em migrations e um modelo de entidades que
encoraja precisamente a mistura entre domínio e persistência que este projeto quer
evitar.

### SQL puro com um construtor de queries

Recusado. Daria o máximo controlo e o mínimo de mágica, mas transferiria para o
mantenedor todo o trabalho de migrations, de tipagem e de coerência de schema —
tempo que, num projeto de uma pessoa, é melhor gasto no domínio financeiro.

## Consequências

### Positivas

- Migrations versionadas, revisíveis e reproduzíveis desde o primeiro dia.
- Esquema declarativo, legível como documentação do estado da base de dados.
- Tipos gerados que apanham erros de consulta em compilação.
- Boa integração com o fluxo de trabalho de testes contra base descartável.

### Negativas

- Funcionalidades avançadas do PostgreSQL — tipos de intervalo, exclusões, CTEs
  complexas, agregações analíticas — ficam fora do que o cliente gera.
- Camada de tradução adicional entre a consulta escrita e o SQL executado.
- Dependência estrutural com custo de remoção não trivial.

### Riscos aceites

O risco de o Prisma se tornar um constrangimento em consultas analíticas — que este
produto vai ter em quantidade, no vertical financeiro. Mitigação: a regra de manter
o domínio livre de tipos Prisma significa que a substituição da camada de
persistência é uma alteração de infraestrutura, não uma reescrita do sistema.

## Quando reconsiderar

- Se uma proporção significativa das consultas do módulo financeiro tiver de ser
  escrita fora do Prisma para ter desempenho ou expressividade aceitáveis.
- Se a gestão de migrations se tornar um obstáculo em vez de uma rede de segurança.
