# Fronteiras de Módulos

**Estado:** aprovado no Gate 0

Os módulos abaixo são um mapa de destino. **Nenhum existe hoje.** Cada um é criado
no seu Gate, com os casos de uso desse Gate — não antes.

---

## Catálogo de módulos

| Módulo | Responsabilidade | Gate |
| --- | --- | --- |
| `identity` | Credenciais, sessões, login, recuperação, atores | 2 |
| `households` | Unidade de isolamento dos dados e memberships | 2 |
| `users` | Perfil das pessoas e preferências | 2 |
| `finance` | Coordenação do bounded context financeiro | 3 |
| `accounts` | Contas bancárias, caixas e saldos de referência | 3 |
| `transactions` | Receitas, despesas, transferências e correções | 3 |
| `cards` | Cartões, ciclos, limites e referências de faturas | 3 |
| `budgets` | Orçamentos e limites por período | pós-MVP |
| `goals` | Metas financeiras e progresso | 3 (simples) |
| `subscriptions` | Contratos recorrentes e alterações de preço | pós-MVP |
| `documents` | Significado documental e associação ao domínio | 4 |
| `files` | Blobs, hashes, metadados técnicos e storage | 4 |
| `audit` | Trilha append-only de ações e alterações | 4 |
| `notifications` | Criação e entrega de notificações | 6 |
| `calendar` | Eventos, tarefas, recorrências e lembretes | 6 |
| `health` | Informação médica por pessoa | 7 |
| `fitness` | Treinos, medidas, cargas e evolução | 8 |
| `assets` | Bens, garantias, veículos, casa e seguros | 9 |
| `investments` | Carteiras, ativos, operações, posições e reconciliação com o ledger; nunca guarda cotações nem calcula impostos | 5B (só o cadastro autorizado) |
| `integrations` | Adapters para serviços externos | 9+ |
| `ai` | Sugestões e resultados assistidos, nunca fonte de verdade | 10 |

## Dependências permitidas

- Módulos de negócio consultam **interfaces públicas** de `identity` e
  `households`.
- Módulos publicam eventos para `audit`, `notifications` e o outbox.
- Módulos usam `files` através de uma **porta de storage**.
- `documents` referencia ficheiros e entidades de domínio por associações
  controladas.
- `ai` lê projeções aprovadas e produz sugestões num espaço separado.
- `integrations` converte formatos externos em comandos internos.

## Dependências proibidas

Cada uma destas é um defeito, não uma preferência de estilo:

- Aceder diretamente às tabelas de outro módulo.
- Importar repositórios internos de outro módulo.
- Usar modelos Prisma como DTOs partilhados.
- `ai` alterar diretamente dados financeiros, médicos ou pessoais.
- `audit` participar em decisões de negócio.
- `notifications` modificar entidades de domínio.
- Módulos futuros dependerem de detalhes internos de `finance`.
- Lógica de negócio no frontend.
- Qualquer leitura de dados privados sem filtro de `household_id`.

## Fronteiras transacionais

1. Uma transação de base de dados pertence a **um único módulo**.
2. Operações entre módulos comunicam por eventos internos.
3. Efeitos duráveis posteriores passam por **outbox transacional**.
4. O worker inicial consulta PostgreSQL; não há Redis.
5. Transações distribuídas não são permitidas.
6. **Uma falha em notificações ou IA nunca reverte um lançamento financeiro já
   aceite.**

O ponto 6 é a razão prática de existir o outbox: o efeito secundário é registado na
mesma transação do facto de negócio, mas executado depois e de forma independente.

## Entidades principais iniciais

Estas entidades são conhecidas hoje. **Não se desenham todas as tabelas antes dos
casos de uso do Gate correspondente.**

| Entidade | Gate |
| --- | --- |
| `Identity` | 2 |
| `Credential` | 2 |
| `Session` | 2 |
| `User` | 2 |
| `Household` | 2 |
| `HouseholdMembership` | 2 |
| `Account` | 3 |
| `Card` | 3 |
| `Category` | 3 |
| `Transaction` | 3 |
| `TransactionRevision` | 3 |
| `Goal` | 3 |
| `ImportBatch` | 4 |
| `ImportedSourceRecord` | 4 |
| `FileObject` | 4 |
| `Document` | 4 |
| `AuditEvent` | 4 |
| `OutboxEvent` | 4 |

## Eventos internos iniciais

- `HouseholdCreated`
- `HouseholdMemberAdded`
- `AccountCreated`
- `TransactionCreated`
- `TransactionImported`
- `TransactionCorrected`
- `ImportBatchCompleted`
- `PossibleDuplicateDetected`
- `FileStored`
- `GoalProgressChanged`

## Como as fronteiras são verificadas

A partir do Gate 1, lint arquitetural com regras de fronteira entre pastas de
módulo. Uma importação proibida falha o build, não a revisão humana — uma regra que
depende apenas de disciplina acaba por ser violada.
