# Contributing to Home ERP

Thank you for considering a contribution. Home ERP is a self-hosted personal and
family ERP, maintained by one person. Small, focused, well-tested changes are the
ones that get merged fastest.

> **Language.** Code, identifiers, commit messages and this file are in English.
> Project documentation under `docs/` is in European Portuguese. Both are welcome in
> issues and pull requests.

## Before you start

- For a bug, search the open issues first and open one if none matches.
- For a feature, open an issue **before** writing code. Features follow the
  roadmap and the current gate (see [docs/plans/00-roadmap-gates.md](docs/plans/00-roadmap-gates.md)).
  A pull request that does not fit the current gate may be declined, even if it works.
- For a security issue, **do not open a public issue**. See [SECURITY.md](SECURITY.md).

## Development setup

Requirements: Node.js 22+, pnpm 10+, Docker.

```bash
pnpm setup     # installs dependencies, starts PostgreSQL, applies migrations, seeds demo data
pnpm dev       # starts the API and the web app
```

The demo account and all seed data are fictional. Never use real personal or
financial data in fixtures, tests, screenshots or issues.

## Checks

Run these before you open a pull request:

```bash
pnpm check:quick   # secret scan, lint, typecheck, unit tests, release checks
pnpm check:full    # the above, plus build and smoke tests against a running API
```

CI runs the same checks on every pull request. A pull request is ready for review
when CI is green.

## Pull requests

- Keep one logical change per pull request. Split refactors from behaviour changes.
- Use [Conventional Commits](https://www.conventionalcommits.org/) for commit messages,
  for example `fix(imports): keep the category when a line is unmarked`.
- Add or update tests for every behaviour change. Bug fixes need a test that fails
  before the fix.
- Update the documentation and the changelog when behaviour, configuration or
  the public API changes.
- The maintainer merges with **squash merge**. The pull request title becomes the
  commit message, so make it descriptive.
- Do not edit migrations that have already been applied. Fix forward with a new migration
  (see [docs/constitution/05-change-protocol.md](docs/constitution/05-change-protocol.md)).

The full review checklist is in [docs/constitution/07-commit-and-review-policy.md](docs/constitution/07-commit-and-review-policy.md)
(in Portuguese).

## Contributions made with AI assistants

AI-assisted contributions are welcome. The person who opens the pull request is
responsible for every line in it, whatever tool wrote it.

- Read [AGENTS.md](AGENTS.md) before you start. It defines the rules that apply to
  AI agents working in this repository, including scope, forbidden operations and
  the data policy.
- Say in the pull request description that an AI assistant was used, and which parts.
- Do not include secrets, tokens, real data or internal network details in prompts,
  code, logs or screenshots shared with a tool.
- Nobody commits directly to `main`. Agents do not merge a pull request without an
  explicit instruction from the maintainer for that pull request.

## Licensing of contributions

By submitting a contribution you agree that it may be distributed under the project
licence. The licence is not yet defined. The maintainer will add it before the
repository is made public, and this section will then name it.

## Code of conduct

Participation is governed by the [Code of Conduct](CODE_OF_CONDUCT.md).
