# ADR-0004 — PostgreSQL como base de dados única

| Campo | Valor |
| --- | --- |
| **Estado** | Aceite |
| **Data** | 2026-08-08 |
| **Gate** | 0 |
| **Aprovador** | Proprietário |

## Contexto

O sistema precisa de transações fiáveis, precisão decimal exata para valores
monetários, tipos de data e hora com timezone, consultas analíticas sobre
histórico, e uma trilha de auditoria append-only.

Precisa também, mais tarde, de fila de tarefas duráveis, pesquisa estruturada e,
possivelmente, pesquisa semântica.

## Decisão

**PostgreSQL** como base de dados única do sistema.

Serve simultaneamente de armazenamento transacional, motor de consultas
analíticas iniciais, suporte da outbox de tarefas duráveis e mecanismo de bloqueio.

## Alternativas consideradas

### MySQL ou MariaDB

Recusado. O suporte a tipos ricos, a `timestamptz`, a tipos JSON com indexação, a
tipos de intervalo e a extensões — incluindo pesquisa vetorial no futuro — é
inferior para este perfil de uso.

### SQLite

Recusado. Atrativo para um sistema doméstico de um utilizador, mas a concorrência
de escrita, a ausência de `numeric` verdadeiro com a semântica pretendida e o
caminho de crescimento para múltiplos utilizadores e tarefas em background tornam-no
uma escolha que teria de ser revertida.

### PostgreSQL mais um motor especializado (Redis, Elasticsearch)

Recusado **por agora**, não em definitivo. Cada motor adicional traz operação,
backup, monitorização e um modo de falha próprio. Entram quando houver um problema
medido que o PostgreSQL não resolva.

## Consequências

### Positivas

- Um único sistema a instalar, configurar, monitorizar, cifrar e restaurar.
- Transações reais entre módulos dentro da mesma fronteira transacional.
- `numeric` com precisão exata para dinheiro, `timestamptz` para instantes.
- Caminho de evolução conhecido para pesquisa textual e vetorial via extensões.

### Negativas

- Um único ponto de falha para todo o sistema.
- Consultas analíticas pesadas competem com carga transacional na mesma instância.
- O Prisma não expõe elegantemente todas as funcionalidades avançadas — ver
  [ADR-0005](ADR-0005-prisma-orm.md).

### Riscos aceites

Concentração de risco na base de dados. Mitigação: backup cifrado com restore
testado é critério de aprovação do Gate 5, e não uma tarefa adiável.

## Quando reconsiderar

- Se a carga analítica degradar mensuravelmente a carga transacional, considerar
  réplica de leitura antes de considerar outro motor.
- A adoção de qualquer segundo sistema de armazenamento exige ADR próprio com o
  problema medido.
