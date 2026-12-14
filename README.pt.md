> **Read this in English:** [README.md](README.md)

# Home ERP

ERP privado e self-hosted para gestão pessoal e familiar.

**Estado:** vertical financeiro funcional em desenvolvimento local. Frontend e
backend ligados, dados persistidos, fluxo completo verificado por smoke test.

---

## O que é

Um sistema privado para organizar informação pessoal e familiar sensível. O
primeiro vertical é **financeiro**; agenda, saúde, fitness e património vêm
depois, cada um atrás do seu Gate.

Não é mais um registador de despesas. O objetivo é saber **o que deveria
acontecer**, observar **o que aconteceu**, e explicar a **diferença** — com os
documentos, o histórico e as contas à vista. Ver
[estudo do vertical financeiro](docs/plans/05-financial-vertical-study.md).

## Arranque rápido

Requisitos: Node 22+, pnpm 10+, Docker.

```bash
pnpm setup     # instala, levanta o PostgreSQL, aplica migrations e cria dados de demonstração
pnpm dev       # arranca API e frontend
```

Depois abrir <http://127.0.0.1:5173> e entrar com:

```
email:    demo@home-erp.local
password: demonstracao-local-123
```

Os dados de demonstração são **inteiramente sintéticos**. Nenhum dado pessoal
real entra em seeds ou testes.

## Comandos

| Comando | O que faz |
| --- | --- |
| `pnpm dev` | API e frontend em modo de desenvolvimento |
| `pnpm dev:api` / `pnpm dev:web` | Apenas um deles |
| `pnpm build` | Build de produção de tudo |
| `pnpm typecheck` | Verificação de tipos |
| `pnpm test` | Testes unitários |
| `pnpm smoke` | Três suites de fluxo completo contra a API a correr |
| `pnpm check:quick` | Secret scan, typecheck e testes |
| `pnpm check:full` | O acima, mais build e smoke test |
| `pnpm secret-scan` | Procura segredos antes de commit |
| `pnpm db:up` / `pnpm db:down` | PostgreSQL em Docker |
| `pnpm db:migrate` | Aplica migrations |
| `pnpm db:reset` | Recria a base de dados do zero |
| `pnpm db:seed` | Dados de demonstração (idempotente) |
| `pnpm db:studio` | Prisma Studio |

A API fica em <http://127.0.0.1:3333/api/v1>, o OpenAPI em
<http://127.0.0.1:3333/api/docs> e o PostgreSQL na porta **5434** (a 5433 estava
ocupada nesta máquina).

## O que já funciona

Resumo. A lista completa, com limites e evidência, está no
[estado atual](docs/operations/01-current-state.md).

- Registo, sessões, isolamento por household e acessos (total ou só leitura)
- Contas e cartões em várias moedas e países, com saldos calculados
- Cartões de crédito com ciclos, faturas, pagamentos e saldo a favor
- Receitas, despesas, transferências e reembolsos ligados
- Recorrências, calendário financeiro, contratos e fornecedores
- Faturas de consumo, divergências e Financial Inbox
- Orçamentos mensais, relatórios e câmbio, sempre por moeda
- Importação CSV (Millennium BCP, Banco do Brasil e Bradesco) com deduplicação e confirmação humana
- Backup, restauro e atualização, com ensaio isolado ([documento 09](docs/operations/09-backup-e-restauracao.md))
- Pacote Docker de produção em [`deploy/`](deploy/), ainda não instalado numa máquina real

## O que ainda não existe

Autenticação de dois fatores, autorização por titular, importação OFX, XLSX,
CAMT ou MT940, conciliação geral de movimentos importados, anexos de contratos e
faturas, e operações de investimento. Ver a lista completa em
[estado atual](docs/operations/01-current-state.md#o-que-não-existe) e os
[mandatos em fila](docs/plans/04-queued-mandates.md).

## Arquitetura

| Camada | Decisão |
| --- | --- |
| Frontend | React + TypeScript + Vite |
| Backend | NestJS + TypeScript |
| Base de dados | PostgreSQL |
| ORM e migrations | Prisma |
| API | REST + OpenAPI |
| Organização | Monorepo com pnpm workspaces |
| Arquitetura | Monólito modular |

Cada decisão tem um ADR em [docs/decisions/](docs/decisions/).

### As três decisões que não são retroativas

1. **Partida dobrada simplificada.** Uma `Transaction` tem duas ou mais
   `Posting` cuja soma é zero. Transferências e pagamentos de fatura tocam
   apenas contas, nunca categorias — por isso **não podem** ser contados como
   despesa. Não é uma regra a lembrar; é uma consequência da estrutura.
2. **Multimoeda como caso normal.** Cada linha carrega o seu montante e moeda
   originais. A conversão é um campo adicional que nunca substitui o original, e
   as taxas ficam datadas para nunca recalcular o histórico.
3. **Decimal em todo o lado.** `numeric(20,6)` para montantes,
   `numeric(24,12)` para taxas. `number` está barrado de qualquer caminho de
   cálculo — aparece só na formatação final.

## Documentação

| Área | Conteúdo |
| --- | --- |
| [docs/constitution/](docs/constitution/) | Regras que o projeto não viola |
| [docs/architecture/](docs/architecture/) | Dossier, módulos, fluxos de dados |
| [docs/decisions/](docs/decisions/) | ADRs e registo de decisões |
| [docs/security/](docs/security/) | Threat model, classificação, segredos |
| [docs/operations/](docs/operations/) | Estado atual e descoberta de ambiente |
| [docs/plans/](docs/plans/) | Roadmap, estudo financeiro, riscos, mandatos |

Começa por [docs/operations/01-current-state.md](docs/operations/01-current-state.md)
para saber o que existe de facto.

Agentes de IA: ler [AGENTS.md](AGENTS.md) antes de tocar em código.

## Convenções

- Documentação em português europeu; código, identificadores e mensagens de
  commit em inglês.
- Conventional Commits, branches curtas, squash merge.
- Montantes viajam na API como **string** — um decimal não sobrevive a JSON como
  número.

## Licença

Home ERP é software livre, licenciado sob a **GNU Affero General Public License v3.0**
(`AGPL-3.0-only`). Ver [LICENSE](LICENSE).

A AGPL exige que, se executar uma versão modificada e a disponibilizar a outras pessoas pela
rede, lhes ofereça o código-fonte correspondente a essa versão.
