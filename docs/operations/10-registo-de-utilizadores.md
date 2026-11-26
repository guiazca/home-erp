# Registo de utilizadores, convites e administrador da instância

## Dois papéis diferentes

| Papel | O que é | Onde vive |
| --- | --- | --- |
| **Proprietário/administrador de household** | gere os dados do *seu* agregado | `household_memberships.role` |
| **Administrador da instância** | gere o que afeta a instalação inteira: **backups/restauro** e o **registo de novos utilizadores** | `instance_settings.adminUserId` (linha única) |

O administrador da instância é o primeiro utilizador registado. É atribuído **de forma atómica** na transação do registo, sob `pg_advisory_xact_lock`: com N pedidos simultâneos numa instância vazia, exatamente um fica administrador (testado com 8 em paralelo). Em instalações existentes, a migration `20261122090000_instance_settings` atribui o utilizador mais antigo. Ser proprietário de um household **não** dá acesso a backups nem ao registo.

## Cadastro público

- `instance_settings.registrationOpen` (persistente na base de dados). **Aberto por omissão** (comportamento anterior); numa instância sem utilizadores está sempre aberto para criar o primeiro administrador.
- Fechado: `POST /auth/register` devolve **403** (mensagem neutra, sem revelar o administrador); a verificação e a criação do utilizador acontecem na mesma transação serializada, por isso pedidos simultâneos não furam o fecho. Quem já tem conta entra e usa a sessão normalmente.
- `GET /instance/public` (sem sessão) → `{registrationOpen}`; o ecrã de entrada esconde «Criar conta» quando fechado. `GET /instance` → `{registrationOpen, isInstanceAdmin}`. `PATCH /instance/registration {open}` → só o administrador da instância (403 para os restantes; 401 sem sessão); fica auditado (`instance.registration_opened|closed`).
- Ecrã: **Configurações → Utilizadores** mostra Aberto/Fechado e o botão para o administrador.
- **Recomendação:** depois de criar as contas da família, fechar o registo. Sem isso, qualquer pessoa na rede local cria uma conta (sem acesso a backups, mas com um agregado próprio).

## Limitações

- A definição vive na base de dados: um **restauro** devolve o valor que o backup tinha (se foi feito com o registo aberto, fica aberto). Verificar o estado depois de restaurar.
- Se o utilizador administrador for apagado, `adminUserId` fica nulo e ninguém administra a instância; reatribuir manualmente: `update instance_settings set "adminUserId" = '<id>' where id = 1;`.
- Não há ainda transferência de administração nem gestão de utilizadores (desativar, repor palavra-passe).

## Convites (desde a `0.4.0-alpha.0`, ainda sem release)

Acrescentam uma pessoa ao household **mesmo com o registo fechado**.
Modelo e razões em [ADR-0018](../decisions/ADR-0018-people-holders-and-invites.md).

- Só o administrador da instância emite e revoga, e só para o próprio household
  (ecrã **Família**; `GET/POST /invites`, `POST /invites/:id/revoke`).
- Utilização única; validade de 1 a 30 dias (7 por omissão). A base guarda só o
  hash; o código aparece uma vez, no momento da criação.
- A ligação leva o código no fragmento (`#convite=…`), que o browser não envia ao
  servidor. A pré-visualização usa `POST /auth/invites/preview`.
- As tentativas falhadas, na pré-visualização e no registo, contam para o limite.
- O convite pode ligar o novo login a uma pessoa que já existe, sem perder o
  historial.
- **Só cria utilizadores novos.** Quem já tem conta não pode juntar-se a outro
  household: a sessão usa a primeira ligação do utilizador.
- Entregar a ligação por um canal privado: quem a tiver pode usá-la. Não há envio
  de email.
- Quem entra **vê todos os dados do household**. Os papéis não restringem esse
  acesso.

## Testes

- Unitários (`auth/register-instance.spec.ts`, `backup/backup.spec.ts`): lock antes de ler/escrever, primeiro utilizador administrador, fechado ⇒ 403 sem criar nada, e-mail repetido, autorização do administrador, estado público.
- Integração (`node scripts/test-registration.mjs`, PostgreSQL descartável + API compilada): backfill da migration, 8 registos simultâneos ⇒ 1 administrador, autorização (401/403), 5 registos simultâneos com o cadastro fechado ⇒ 5×403 e nenhum utilizador criado, login e sessões existentes intactos, **persistência após reiniciar a API**, reabertura, auditoria. 27 verificações.
- Convites: `apps/api/test/integration/people.itest.ts` e `review-round2.itest.ts`; `node scripts/smoke-test-people.mjs` (base acabada de criar).
