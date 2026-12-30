# Home ERP

**A private, self-hosted ERP for personal and family finances.** Modular by design,
with finance as the first module.

[![CI](https://github.com/guiazca/home-erp/actions/workflows/ci.yml/badge.svg)](https://github.com/guiazca/home-erp/actions/workflows/ci.yml)
[![Latest release](https://img.shields.io/github/v/release/guiazca/home-erp?sort=semver)](https://github.com/guiazca/home-erp/releases/latest)

> Leia em português: [README.pt.md](README.pt.md)

---

## What it is

Home ERP is a system to organise sensitive personal and family information on your own
hardware. It does not send data to a hosted service.

The first module is **finance**. Its goal is to show what *should* happen to your money,
what *did* happen, and why the two differ, with the documents, the history and the
balances to support it. It is not just an expense tracker.

Future modules (calendar, health, fitness, property) are planned. They are
not implemented.

## Philosophy

- **Your data stays yours.** The software runs on your own server, in your network.
- **Correct by construction.** Money is decimal end to end, and every transaction is
  a set of postings that sum to zero. Transfers and card payments touch accounts, never
  categories, so they cannot be counted as spending by accident.
- **Multi-currency is the normal case.** Each line keeps its original amount and currency.
  Conversions are dated and never overwrite the original.
- **Fail closed.** When in doubt, deny access and fail the operation.
- **Evidence before claims.** A feature is described as done only when its tests and
  its documentation show it.

## Current features (v1.0.0)

See the [current state](docs/operations/01-current-state.md) for limits and evidence.

- Registration, sessions, per-household isolation, full or read-only access
- Accounts and cards in several currencies and countries, with calculated balances
- Credit cards with cycles, statements, payments and credit carry-over
- Income, expenses, transfers and linked refunds
- Recurring items, financial calendar, contracts and suppliers
- Service bills, variances and a financial inbox
- Monthly budgets, reports and exchange rates, always per currency
- CSV import for Millennium BCP, Banco do Brasil and Bradesco, with duplicate detection
  and explicit human confirmation
- Backup, restore and update, with an isolated rehearsal ([guide](docs/operations/09-backup-e-restauracao.md))
- A production Docker package in [`deploy/`](deploy/)

## Not yet available

Two-factor authentication, per-holder authorisation, OFX, XLSX, CAMT and MT940 import,
general reconciliation of imported movements, contract and invoice attachments, and
investment operations. The queue is in [queued mandates](docs/plans/04-queued-mandates.md).

## Screenshots

*Pending.* Screenshots will use fictional data only and will be added once the
demo environment is captured on a clean install.

## Architecture

| Layer | Choice |
| --- | --- |
| Frontend | React, TypeScript, Vite |
| Backend | NestJS, TypeScript |
| Database | PostgreSQL |
| ORM and migrations | Prisma |
| API | REST with OpenAPI |
| Repository layout | pnpm workspaces monorepo |
| Shape | Modular monolith |

Every decision has an ADR in [docs/decisions/](docs/decisions/).

## Quick start (development)

Requirements: Node.js 22+, pnpm 10+, Docker.

```bash
pnpm setup     # installs, starts PostgreSQL, applies migrations, seeds demo data
pnpm dev       # starts the API and the web app
```

Then open <http://127.0.0.1:5173> and sign in with the demo account:

```
email:    demo@home-erp.local
password: demonstracao-local-123
```

The demo data is fully synthetic and exists only for local development. Use your own
credentials in any other installation.

Useful commands:

| Command | Purpose |
| --- | --- |
| `pnpm check:quick` | Secret scan, lint, typecheck, unit tests, release checks |
| `pnpm check:full` | The above, plus build and smoke tests against a running API |
| `pnpm db:migrate` / `pnpm db:reset` | Apply migrations / recreate the database |

## Installation with Docker (production package)

The production package builds and runs three containers (web, API, PostgreSQL) with
no published database port and no secrets in the repository. The full guide is
[docs/operations/06-instalacao-producao.md](docs/operations/06-instalacao-producao.md).

In short:

1. Requirements: Docker Engine with Compose v2 and `openssl`.
2. Generate secrets with `deploy/scripts/gen-secrets.sh`, and store a copy outside the server.
3. Start with `docker compose -f compose.prod.yaml up -d`.
4. Open the web address, then create the household account.

> **Status.** The package has been validated on the maintainer's own server (see the
> [current state](docs/operations/01-current-state.md)). The installation guide still
> records older checks as historical. An independent installation, from the public
> documentation alone, has not been validated yet. Images are published to Docker Hub as `guiazca/home-erp`; check the
> repository visibility before you pull them.

Optional: secrets can be delivered by [Infisical](deploy/infisical/README.md). It is not required.

## Updates, backup and restore

- Updates, version by version from 1.0.0: [UPGRADE.md](UPGRADE.md)
- Rollback: [docs/operations/18-atualizacao-e-rollback.md](docs/operations/18-atualizacao-e-rollback.md)
- Backup, restore and isolated rehearsal: [docs/operations/09-backup-e-restauracao.md](docs/operations/09-backup-e-restauracao.md)

Run a restore rehearsal in an isolated environment before you rely on a backup.

## Release policy

- Versions follow [Semantic Versioning](https://semver.org/).
- Changes are recorded in [CHANGELOG.md](CHANGELOG.md), following
  [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).
- Three channels: **stable** (tags `vX.Y.Z`), **beta** and **development**, the last two
  published as pre-releases.
- Release decisions are recorded in [ADR-0016](docs/decisions/ADR-0016-release-management.md)
  and the [release contract](docs/operations/14-contrato-releases.md).

## Roadmap

Modules and priorities are in
[docs/plans/00-roadmap.md](docs/plans/00-roadmap.md). Items listed under
"Not yet available" above are planned, not implemented.

## Known limitations

- The maintainer is one person. Response times follow the table in [SECURITY.md](SECURITY.md).
- Over plain HTTP on a local network, cookies are not marked secure, so the session
  travels without TLS. Use a reverse proxy with HTTPS for any exposure beyond a private
  network. Built-in HTTPS is not implemented.
- The login rate limit is per instance and kept in memory. It resets when the container restarts.
- The production package has been validated only on the maintainer's hardware.
- Most project documents under `docs/` are in Portuguese.

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md) first. Report security issues privately, as
described in [SECURITY.md](SECURITY.md). Participation is governed by the
[Code of Conduct](CODE_OF_CONDUCT.md).

AI-assisted contributions are welcome under the rules in [AGENTS.md](AGENTS.md).

## Documentation

| Area | Content |
| --- | --- |
| [docs/constitution/](docs/constitution/) | Principles the project does not break |
| [docs/architecture/](docs/architecture/) | Architecture, module boundaries, data flow |
| [docs/decisions/](docs/decisions/) | ADRs and decision register |
| [docs/security/](docs/security/) | Threat model, classification, secrets |
| [docs/operations/](docs/operations/) | Current state, installation, backup, updates |
| [docs/plans/](docs/plans/) | Roadmap, financial study, risks |

## Licence

Home ERP is free software, licensed under the **GNU Affero General Public License v3.0**
(`AGPL-3.0-only`). See [LICENSE](LICENSE).

The AGPL requires that if you run a modified version and let others use it over a network,
you must offer them the corresponding source code of that version.
