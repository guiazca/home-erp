# Perfis e estrutura familiar — proposta

**Estado:** documento **histórico**. A 26/11/2026 o proprietário autorizou o
trabalho (extensão E1 do [roadmap](00-roadmap.md)) e a primeira versão foi
implementada. O que existe está no
[ADR-0018](../decisions/ADR-0018-people-holders-and-invites.md) e no
[estado atual](../operations/01-current-state.md). O texto abaixo descreve a
situação **anterior** à implementação. A política de visibilidade familiar não
mudou: todos os utilizadores do household veem tudo.
[Issue #29](https://github.com/guiazca/home-erp/issues/29).

## 1. O que existia antes da implementação

| Conceito | Hoje |
| --- | --- |
| Utilizador | `users`: email, `displayName`, credenciais |
| Household | nome, moeda base, fuso, locale |
| Membro | `household_memberships`: liga utilizador a household; `role` não é aplicado |
| Titular | `financial_accounts.ownerMembershipId` (contas e cartões alimentação); nulo = partilhado |
| Sem titular | cartões de crédito (herdável da conta de passivo), contratos, faturas, recorrências, carteiras, transações |
| Perfil | não há página nem API de perfil |
| Segundo membro | **impossível**: não há convites e cada registo cria um household |

## 2. O bloqueio real

Sem forma de acrescentar um segundo membro, a titularidade não serve uma família.
Isto afeta já os cartões alimentação (prazo 31/12/2026). Há dois caminhos, que não
se excluem:

- **A. Convites** (já no âmbito da [#7](https://github.com/guiazca/home-erp/issues/7)):
  convite de utilização única, com validade, emitido pelo administrador, com o
  registo público fechado. Resolve duas pessoas com login. Não precisa de entidade
  nova. **Recomendado primeiro.**
- **B. Pessoas sem login** (dependentes, titulares externos): entidade nova
  `Person`.

## 3. Modelo-alvo (para quando B for aprovado)

```
User (login, opcional) ─┐
                        ├─ HouseholdMembership (acesso e papel)
Person (identidade no household) ──┘  Membership.personId (1:0..1)
Person ◄── holderPersonId   (contas, cartões, contratos, carteiras)
Person ◄── responsiblePersonId (faturas, recorrências)
```

Papéis distintos, que não se copiam uns dos outros: **titular legal**, **responsável
pela despesa**, **titular da conta que paga** (já derivado) e **quem registou**
(já em `audit_events.actorId`). Exemplo: luz no Brasil, contrato em nome de A,
despesa familiar, paga por conta de B em BRL → uma só despesa; «pago por» vem da
conta; o contrato guarda o titular.

Regras: ligações por ID, nunca por nome ou email; desativar em vez de apagar; uma
pessoa não ganha acesso por existir; filtrar por pessoa não é controlo de acesso.

## 4. Preferências

`user_preferences` (uma linha por utilizador): `locale`, `displayCurrency`,
`timezone`, `startModule`. Não substituem a moeda base do household nem a moeda
original dos movimentos. O seletor de módulos só faz sentido quando existir um
segundo módulo integrado; hoje seria um menu com uma opção.

Nota de implementação (23/12/2026 em diante): a página inicial preferida só é aberta no
login se o módulo correspondente continuar visível para a pessoa (não escondido no perfil
e não reservado a quem só lê). Ver `startPathFor` em `apps/web/src/platform/modules/navigation.ts`.

## 5. Migrations propostas (não criadas nem aplicadas)

Todas aditivas: (1) `household_invites`; (2) `persons` + `memberships.personId`,
com preenchimento de uma pessoa por membro existente; (3) `holderPersonId` e
migração de `ownerMembershipId` com verificação de contagens, mantendo a coluna
antiga até estar validado; (4) `user_preferences`.

## 6. Incrementos

| # | Entrega | Requer |
| --- | --- | --- |
| P1 | Convites + página «Meu perfil» (nome de apresentação) | âmbito da #7; confirmar prioridade e Gate 2 |
| P2 | Papéis aplicados no servidor (pelo menos leitura vs. escrita) | decisão sobre papéis (pendente desde o Gate 2) |
| P3 | `Person` e titularidade em contratos e faturas | aprovação deste desenho (ADR) |
| P4 | Preferências e seletor de módulos | um segundo módulo |

## 7. Decisões do proprietário

1. Fazer **P1** antes de 31/12, para o MVP de alimentação servir as duas pessoas?
2. Visibilidade: manter «todos veem tudo», ou haverá contas privadas? (pendente nº 5)
3. Que papéis são necessários na primeira versão?
