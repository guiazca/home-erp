# QA-001 — Inventário de funcionalidades

Gerado a partir do código no commit `71db752`. É o universo a cobrir; estar na
lista **não** significa que foi testado.

## Ecrãs

| Rota | Ecrã |
| --- | --- |
| (sem sessão) | Login, registo, aceitação de convite |
| (ligação de recuperação) | Nova palavra-passe |
| (manutenção) | Em manutenção |
| `/` | Dashboard |
| `/atencao` | Precisa de atenção |
| `/calendario` | Calendário financeiro |
| `/transacoes` | Transações e reembolsos |
| `/importar` | Importação |
| `/conciliacao` | Conciliação de transferências |
| `/contas` | Contas |
| `/cartoes` | Cartões de crédito |
| `/beneficios` | Cartões alimentação |
| `/investimentos` | Investimentos (só cadastro) |
| `/recorrencias` | Recorrências |
| `/servicos` | Contas de serviços |
| `/contratos` | Contratos |
| `/orcamento` | Orçamento |
| `/relatorio` · `/relatorio-anual` | Relatórios mensal e anual |
| `/familia` · `/perfil` | Família, acessos e perfil |
| `/regras` · `/cambio` | Regras de categorização e taxas |
| `/configuracoes/utilizadores` · `/configuracoes/backup` | Configurações (administrador) |

## Rotas da API (155, prefixo `/api/v1`; `health` sem prefixo)

- **accounts** (7): `GET /accounts`, `GET /accounts/totals`, `GET /accounts/:id`, `POST /accounts`, `PATCH /accounts/:id`, `POST /accounts/:id/archive`, `POST /accounts/:id/reactivate`
- **auth** (16): `GET /members`, `PATCH /members/:id`, `POST /members/:id/revoke`, `POST /members/:id/restore`, `POST /members/:id/password-reset`, `POST /auth/password`, `POST /auth/password-reset`, `POST /auth/register`, `POST /auth/login`, `POST /auth/logout`, `GET /auth/me`, `GET /auth/members`, `GET /invites`, `POST /invites`, `POST /invites/:id/revoke`, `POST /auth/invites/preview`
- **backup** (9): `GET /backup/status`, `PUT /backup/config`, `GET /backup/backups`, `POST /backup/backups`, `POST /backup/backups/:name/verify`, `POST /backup/backups/:name/rehearse`, `POST /backup/backups/:name/restore`, `GET /backup/jobs`, `GET /backup/jobs/:id`
- **benefit-cards** (10): `GET /benefit-cards`, `GET /benefit-cards/report`, `POST /benefit-cards`, `PATCH /benefit-cards/:id`, `POST /benefit-cards/:id/archive`, `POST /benefit-cards/:id/reactivate`, `GET /benefit-cards/:id/movements`, `POST /benefit-cards/:id/top-ups`, `POST /benefit-cards/:id/purchases`, `POST /benefit-cards/:id/purchases/:purchaseId/reversals`
- **bills** (7): `POST /bills`, `GET /bills/:id/settlement`, `POST /bills/:id/adjustments`, `POST /bills/:id/adjustments/:adjustmentId/revoke`, `GET /bills/history/:providerId`, `GET /bills/:id/variance`, `POST /bills/:id/analyse`
- **budgets** (4): `GET /budgets`, `GET /budgets/status`, `PUT /budgets/limits`, `DELETE /budgets/limits`
- **calendar** (5): `GET /calendar`, `GET /calendar/events/:id`, `POST /calendar/events`, `PATCH /calendar/events/:id`, `PUT /calendar/events/:id/occurrences/:date`
- **cards** (9): `GET /cards`, `POST /cards`, `PATCH /cards/:id`, `POST /cards/:id/archive`, `POST /cards/:id/reactivate`, `GET /cards/:id/statements`, `GET /cards/:id/unassigned-movements`, `POST /cards/:id/unassigned-movements/:transactionId/assign`, `GET /cards/statements/:statementId`
- **categories** (4): `GET /categories`, `GET /categories/flat`, `POST /categories`, `PATCH /categories/:id`
- **categorization** (4): `GET /categorization/rules`, `POST /categorization/rules`, `PATCH /categorization/rules/:id`, `DELETE /categorization/rules/:id`
- **contracts** (11): `GET /contracts`, `GET /contracts/:id/history`, `GET /contracts/:id/bills`, `GET /contracts/:id/debits/:transactionId/audit`, `POST /contracts/:id/debits/:transactionId/audit`, `POST /contracts`, `PATCH /contracts/:id`, `GET /bills/:id/audit`, `POST /bills/:id/audit`, `POST /bills/:id/payments`, `DELETE /bills/:id/payments/:transactionId`
- **dashboard** (1): `GET /dashboard/summary`
- **exchange-rates** (2): `GET /exchange-rates`, `POST /exchange-rates`
- **health** (2): `GET /health/live`, `GET /health/ready`
- **imports** (4): `GET /imports`, `POST /imports`, `GET /imports/:id/preview`, `POST /imports/:id/confirm`
- **inbox** (5): `GET /inbox`, `GET /inbox/counts`, `POST /inbox/run-checks`, `PATCH /inbox/:id/resolve`, `PATCH /inbox/:id/snooze`
- **instance** (3): `GET /instance/public`, `GET /instance`, `PATCH /instance/registration`
- **investments** (13): `GET /investments/institutions`, `GET /investments/portfolios`, `POST /investments/portfolios`, `GET /investments/portfolios/:id`, `PATCH /investments/portfolios/:id`, `POST /investments/portfolios/:id/archive`, `POST /investments/portfolios/:id/reactivate`, `GET /investments/assets`, `POST /investments/assets`, `GET /investments/assets/:id`, `PATCH /investments/assets/:id`, `POST /investments/assets/:id/archive`, `POST /investments/assets/:id/reactivate`
- **maintenance** (1): `GET /maintenance`
- **people** (5): `GET /people`, `POST /people`, `PATCH /people/:id`, `GET /profile`, `PATCH /profile`
- **providers** (3): `GET /providers`, `POST /providers`, `PATCH /providers/:id`
- **recurring** (6): `GET /recurring`, `POST /recurring`, `PATCH /recurring/:id`, `POST /recurring/:id/generate`, `POST /recurring/charges/:chargeId/match`, `POST /recurring/charges/:chargeId/dismiss`
- **refunds** (4): `POST /refunds/links`, `POST /refunds/links/:id/unlink`, `GET /refunds/candidates`, `GET /transactions/:id/refunds`
- **reports** (6): `GET /reports/monthly`, `GET /reports/balances`, `GET /reports/annual`, `GET /reports/export/transactions`, `GET /reports/export/transactions.json`, `GET /reports/export/annual`
- **system** (1): `GET /system/version`
- **transactions** (11): `GET /transactions`, `PATCH /transactions/:id/category`, `PATCH /transactions/:id/responsible`, `GET /transactions/:id/rule-proposal`, `POST /transactions/expense`, `POST /transactions/income`, `POST /transactions/transfer`, `POST /transactions/card-payment`, `POST /transactions/card-refund`, `POST /transactions/installment-purchase`, `DELETE /transactions/:id`
- **transfers** (2): `GET /transfers/candidates`, `POST /transfers/pair`

## Fontes de regras

| Área | Fonte |
| --- | --- |
| Invariantes de segurança I1–I15 | [03-security-invariants](../../constitution/03-security-invariants.md) |
| Acessos, sessões, recuperação, CSRF, limites, restauro (D12) | [ADR-0009](../../decisions/ADR-0009-internal-session-auth.md), [ADR-0018](../../decisions/ADR-0018-people-holders-and-invites.md), [ADR-0020](../../decisions/ADR-0020-access-control.md) |
| Dinheiro decimal | [ADR-0013](../../decisions/ADR-0013-decimal-money.md) |
| Cartões de crédito e importação de linhas (C2–C11) | [ADR-0021](../../decisions/ADR-0021-card-credit-and-card-lines.md), [parcelas](../../operations/08-regra-parcelamentos.md), [dúvidas](../../operations/21-duvidas-em-aberto.md) |
| Reembolsos (C7, C10) | [ADR-0019](../../decisions/ADR-0019-refund-links.md), [ADR-0022](../../decisions/ADR-0022-bill-settlement.md) |
| Cartões alimentação | [ADR-0017](../../decisions/ADR-0017-meal-benefit-cards.md), [estado](../../operations/15-cartoes-alimentacao.md) |
| Contratos, preços, faturas (D13, D17) | [ADR-0023](../../decisions/ADR-0023-contract-prices-and-informative-items.md), [estado](../../operations/16-contratos-e-auditoria.md) |
| Compromissos, tarifas, proveniência (D14–D16) | [ADR-0024](../../decisions/ADR-0024-commitments-fees-and-provenance.md), [calendário](../../operations/17-calendario-financeiro.md) |
| Orçamentos e câmbio | [orçamentos](../../operations/12-orcamentos-mensais.md), [câmbio](../../operations/05-politica-cambio-relatorios.md) |
| Backup, atualização, rollback | [09](../../operations/09-backup-e-restauracao.md), [18](../../operations/18-atualizacao-e-rollback.md) |

**Limitações conhecidas à partida** (não são defeitos novos): C8 e adiantamentos
de cartão por validar com extrato real; sem autorização por titular; sem 2FA;
registo aberto permite saber se um email existe.
