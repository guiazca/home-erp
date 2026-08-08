# Home ERP

ERP privado e self-hosted para gestão pessoal e familiar.

**Estado atual:** Gate 0 — fundação documental. Não existe aplicação executável.

---

## O que é

O Home ERP é um sistema privado, mantido por uma única pessoa, para organizar
informação pessoal e familiar sensível. O primeiro vertical é **financeiro**;
agenda, saúde, fitness, património e automações vêm depois, cada um atrás do seu
próprio Gate.

O sistema é self-hosted por decisão explícita: os dados são financeiros, médicos
e familiares, e não devem sair de infraestrutura controlada pelo proprietário.

## O que ainda não existe

Neste momento o repositório contém **apenas documentação normativa**. Não há
frontend, backend, base de dados, containers nem migrations. Isso é intencional
— ver [Definição dos Gates](docs/constitution/06-gates-definition.md).

## Arquitetura decidida

| Camada | Decisão |
| --- | --- |
| Frontend | React + TypeScript + Vite |
| Backend | NestJS + TypeScript |
| Base de dados | PostgreSQL |
| ORM e migrations | Prisma |
| API | REST + OpenAPI |
| Organização | Monorepo com pnpm workspaces |
| Arquitetura | Monólito modular |
| Ambientes | Docker Compose |
| Autenticação | Interna com sessões, preparada para OIDC |
| Ficheiros | Filesystem através de um adapter de storage |
| Tarefas duráveis | Outbox em PostgreSQL |

Cada uma destas decisões tem um ADR em [docs/decisions/](docs/decisions/).

## Documentação

| Área | Conteúdo |
| --- | --- |
| [docs/constitution/](docs/constitution/) | Documentos normativos — regras que o projeto não viola |
| [docs/architecture/](docs/architecture/) | Dossier de arquitetura, módulos, fluxos de dados |
| [docs/decisions/](docs/decisions/) | ADRs e registo de decisões |
| [docs/security/](docs/security/) | Threat model, classificação de dados, política de segredos |
| [docs/operations/](docs/operations/) | Estado atual, descoberta de ambiente, runbooks |
| [docs/plans/](docs/plans/) | Roadmap, planos de Gate, escopo do MVP, riscos |
| [docs/reports/](docs/reports/) | Relatórios de Gate e evidências |
| [docs/history/](docs/history/) | Snapshots históricos |

Começa por [docs/operations/01-current-state.md](docs/operations/01-current-state.md)
para saber o que existe de facto, e por
[docs/constitution/01-project-constitution.md](docs/constitution/01-project-constitution.md)
para saber o que é permitido fazer.

## Setup

Ainda não aplicável. O ambiente reproduzível a partir de clone limpo é o critério
de aprovação do Gate 1 e será documentado quando esse Gate abrir.

Ferramentas verificadas na máquina de desenvolvimento — ver
[docs/operations/02-environment-discovery.md](docs/operations/02-environment-discovery.md).

## Convenções

- Documentação em português europeu; código, identificadores, nomes de ficheiros
  de código e mensagens de commit em inglês.
- Conventional Commits.
- Branch principal `main`, protegida; trabalho em branches curtas.
- SemVer, com releases `0.x` até o MVP estabilizar.

Ver [Protocolo de mudança](docs/constitution/05-change-protocol.md).

## Licença

Projeto privado. Todos os direitos reservados. Não se destina a distribuição
pública.
