# ADR-0011 — Outbox em PostgreSQL para tarefas duráveis, sem Redis

| Campo | Valor |
| --- | --- |
| **Estado** | Aceite |
| **Data** | 2026-08-08 |
| **Gate** | 0 |
| **Aprovador** | Proprietário |

## Contexto

Algumas ações produzem efeitos que não devem correr dentro da transação que os
originou: notificações, processamento de ficheiros importados, deteção de
duplicados, recálculos e, mais tarde, sugestões de IA.

O requisito crítico é este: **uma falha em notificações ou em IA nunca pode reverter
um lançamento financeiro já aceite.**

O volume esperado é de dezenas a centenas de tarefas por dia, não milhares por
segundo.

## Decisão

**Outbox transacional em PostgreSQL**, consumida por um worker que consulta a base
de dados.

O evento de outbox é escrito **na mesma transação** que o facto de negócio. A
execução acontece depois, de forma independente e com retentativas.

Inicialmente o worker corre no mesmo processo da API. Um entrypoint separado será
extraído quando o volume o justificar — não antes.

## Alternativas consideradas

### Redis com uma biblioteca de filas

Recusado. Acrescenta um serviço a instalar, proteger, monitorizar, incluir no
backup e manter. Pior: o Redis fica **fora** da transação da base de dados, o que
reintroduz exatamente o problema que o outbox resolve — a tarefa é enfileirada mas
a transação faz rollback, ou a transação passa mas o enfileiramento falha.

### RabbitMQ ou Kafka

Recusado com folga. Ordem de magnitude de complexidade operacional acima do
necessário para o volume previsto.

### Executar os efeitos secundários dentro da transação

Recusado. Viola diretamente o requisito crítico: uma notificação falhada reverteria
um lançamento financeiro válido.

### Cron a varrer tabelas de domínio

Recusado. Sem registo explícito de intenção, é impossível distinguir "ainda não
processado" de "processado e sem efeito", e as retentativas tornam-se ambíguas.

## Propriedades exigidas

- Escrita do evento na mesma transação do facto de negócio.
- Entrega **pelo menos uma vez**; os consumidores têm de ser idempotentes.
- Retentativas com recuo exponencial e limite.
- Fila de eventos falhados, inspecionável, sem perda silenciosa.
- Bloqueio entre instâncias com `SELECT ... FOR UPDATE SKIP LOCKED`.
- Correlation ID propagado do facto original até ao efeito.

## Consequências

### Positivas

- Zero infraestrutura adicional.
- Consistência real entre facto de negócio e intenção de efeito secundário.
- O backup da base de dados inclui a fila; um restore não perde trabalho pendente.
- Depuração com SQL comum.

### Negativas

- Consulta periódica gera carga de base de dados constante, ainda que baixa.
- Latência de execução limitada pelo intervalo de consulta.
- Não escala para volumes elevados de mensagens.
- A tabela de outbox precisa de política de limpeza para não crescer sem limite.

### Riscos aceites

O crescimento da tabela e a carga de consulta. Ambos são geríveis no volume
previsto e ambos serão medidos antes de se considerar qualquer alternativa.

## Quando reconsiderar

- Se o volume de tarefas tornar a consulta periódica um custo mensurável.
- Se surgir necessidade de latência muito baixa em efeitos secundários.
- Se um consumidor externo, fora deste sistema, precisar dos eventos.
