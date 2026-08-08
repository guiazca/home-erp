# Dossier de Arquitetura

**Estado:** aprovado no Gate 0
**Origem:** relatório F0 de descoberta, 4 de agosto de 2026, revisto com a
descoberta do host real em 8 de agosto de 2026.

---

## 1. Resumo da decisão

```
React + TypeScript + Vite
NestJS + TypeScript
PostgreSQL
Prisma
REST + OpenAPI
pnpm workspaces
Monólito modular
Docker Compose
Autenticação interna com sessões, preparada para OIDC
Filesystem abstraído por adapter para ficheiros
Outbox em PostgreSQL para tarefas duráveis
```

O primeiro produto utilizável é **exclusivamente o vertical financeiro**:
identidade, household, lançamentos, importação CSV básica, proveniência, auditoria
e restore validado.

## 2. Como se chegou aqui

Foram avaliados três backends contra dezassete critérios ponderados, com pesos que
refletem um projeto sensível, mantido por uma pessoa, com frontend obrigatório em
TypeScript.

| Candidato | Resultado |
| --- | --- |
| NestJS / TypeScript | **92,2%** |
| Go | 86,0% |
| FastAPI / Python | 85,5% |
| | |

Os critérios com maior peso foram tipagem ponta a ponta (10), facilidade de
manutenção (10), curva de aprendizagem (8), produtividade com apoio de IA (8) e
segurança e estrutura (8).

**Porque NestJS ganhou.** Uma só linguagem em todo o produto, contratos OpenAPI
diretamente consumíveis pelo frontend, arquitetura modular explícita que suporta as
fronteiras que este projeto precisa, e menor mudança de contexto para uma pessoa a
manter tudo.

**Porque Go ficou em segundo.** Excelente em manutenção previsível, consumo de
recursos e tarefas em background, mas menor produtividade para o CRUD extenso que
domina este sistema, e os contratos continuariam a precisar de geração para
TypeScript. O custo de aprendizagem não traz benefício imediato ao primeiro
vertical.

**Porque FastAPI ficou em terceiro.** Continua a ser a melhor opção para
processamento documental e IA, mas introduziria uma segunda linguagem, um segundo
ecossistema e a probabilidade real de os modelos Python e TypeScript divergirem.
Fica reservado para um componente isolado no futuro, se surgir necessidade
demonstrada.

**Riscos aceites com NestJS.** Consumo de memória superior ao de Go; tendência para
excesso de decorators e abstrações; o Prisma não cobre elegantemente todas as
funcionalidades avançadas do PostgreSQL; um monorepo TypeScript mal governado gera
acoplamento. Os princípios em
[02-architecture-principles.md](../constitution/02-architecture-principles.md)
existem em boa parte para conter estes riscos.

## 3. Porquê monólito modular

O projeto não tem, nesta fase: equipas independentes, requisitos distintos de
escala, necessidade de deploy separado, tráfego elevado, fronteiras operacionais
maduras nem necessidade de tolerância a falhas distribuídas.

Microserviços introduziriam **imediatamente** autenticação entre serviços,
consistência distribuída, observabilidade distribuída, múltiplos pipelines,
versionamento de contratos, custo acrescido de backup e restore, e uma superfície
de segurança maior — para uma pessoa manter.

O monólito modular preserva as fronteiras de domínio sem assumir esses custos. As
condições para extrair um módulo estão definidas nos princípios de arquitetura e
exigem evidência objetiva.

## 4. Arquitetura lógica

```
Browser
   |
   v
React Web (Vite)
   |
REST / OpenAPI
   |
NestJS Modular Monolith
   |
   +-- Identity / Households / Authorization
   +-- Finance (accounts, transactions, cards, budgets, goals, subscriptions)
   +-- Documents / Files / Imports
   +-- Audit / Outbox
   +-- Calendar / Health / Fitness / Assets
   +-- Notifications / Integrations / AI
   |
   +-- PostgreSQL
   +-- Storage adapter (filesystem -> S3/MinIO no futuro)
```

## 5. Camadas internas

Cada módulo segue quatro camadas, proporcionalmente à sua complexidade:

1. **Interface** — controllers, DTOs, autenticação, autorização, serialização.
2. **Application** — casos de uso, orquestração, comandos e queries, fronteiras
   transacionais.
3. **Domain** — entidades, value objects, regras, eventos de domínio.
4. **Infrastructure** — Prisma, PostgreSQL, storage, email, integrações externas.

## 6. Componentes explicitamente excluídos da fundação

Microserviços, Kubernetes, Redis, Kafka ou RabbitMQ, object storage obrigatório,
Elasticsearch, GraphQL, OCR, motores de IA, integração bancária e aplicações móveis
nativas.

Nenhum destes está proibido para sempre. Cada um entra mediante ADR que demonstre
um problema atual e medido.

## 7. Estrutura do monorepo

```
home-erp/
├── apps/
│   ├── web/                 # Gate 1
│   └── api/                 # Gate 1
├── packages/
│   ├── api-client/          # cliente gerado do OpenAPI
│   ├── config/
│   ├── eslint-config/
│   └── tsconfig/
├── docs/                    # existe hoje
├── infrastructure/docker/   # Gate 1
├── scripts/                 # existe hoje
├── tests/e2e/               # Gate 1
└── ficheiros normativos da raiz
```

### Decisões de estrutura que divergem da proposta inicial

**`contracts` passou a `api-client`.** Não se partilham classes e DTOs internos
entre backend e frontend. O cliente é gerado a partir do OpenAPI publicado. Ver
[ADR-0008](../decisions/ADR-0008-generated-api-client.md).

**Não existe `apps/worker` agora.** Um entrypoint de worker será extraído da API
quando existirem tarefas assíncronas reais. Criar uma aplicação vazia por
antecipação não traz benefício.

**Não entram Nx nem Turborepo.** pnpm workspaces e scripts explícitos chegam. Uma
ferramenta de build de monorepo só entra se o tempo de build ou a coordenação entre
pacotes se tornarem um problema medido.

**Acrescentaram-se `docs/constitution`, `docs/security`, `docs/history` e
`SECURITY.md`,** para separar documentos normativos, área de segurança, snapshots
históricos e política de vulnerabilidades.

## 8. Alteração de sequência face à proposta inicial

**Backup, restore e hardening foram antecipados para o Gate 5.** Não é aceitável
esperar que todos os módulos estejam concluídos para validar recuperação
operacional. O Gate 5 é a fronteira a partir da qual o sistema pode receber dados
reais, e essa fronteira exige um restore demonstrado num ambiente limpo.

## 9. Documentos relacionados

- [Fronteiras de módulos](01-module-boundaries.md)
- [Fluxos de dados](02-data-flow.md)
- [Estratégia da API](03-api-strategy.md)
- [Estratégia do frontend](04-frontend-strategy.md)
- [Registo de decisões](../decisions/README.md)
