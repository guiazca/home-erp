# Registo de utilizadores, convites e administrador da instância

## Dois papéis diferentes

| Papel                                       | O que é                                                                                           | Onde vive                                     |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| **Proprietário/administrador de household** | gere os dados do _seu_ agregado                                                                   | `household_memberships.role`                  |
| **Administrador da instância**              | gere o que afeta a instalação inteira: **backups/restauro** e o **registo de novos utilizadores** | `instance_settings.adminUserId` (linha única) |

No primeiro acesso, o cadastro pode indicar o idioma da instalação (`language`: pt-PT, pt-BR, en, es ou pl). Um cadastro posterior que o indique é recusado; o idioma troca-se depois em Configurações → Utilizadores, só pelo administrador ([ADR-0048](../decisions/ADR-0048-idioma-da-instalacao.md)).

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
- Não há transferência de administração. A gestão de acessos e de palavras-passe está [abaixo](#permissões-acessos-e-palavras-passe).
- **Base de desenvolvimento (`pnpm setup` / `pnpm db:seed`):** o seed cria a conta de demonstração sem passar pelo registo, por isso atribui-lhe o administrador da instância **só se** não houver outro (ou se a própria demonstração já era administradora numa execução anterior). Nunca substitui um administrador definido. Numa base com outros utilizadores e sem administrador, não promove a conta de demonstração (cuja palavra-passe é pública) e regista um aviso. Recusa correr com `NODE_ENV=production`. Cobertura: `apps/api/test/integration/seed-demo.itest.ts`.

## Convites (desde a `0.4.0-alpha.0`, ainda sem release)

Acrescentam uma pessoa ao household **mesmo com o registo fechado**.
Modelo e razões em [ADR-0018](../decisions/ADR-0018-people-holders-and-invites.md).

**Verificado no browser (13/12/2026, base de desenvolvimento descartável, dados fictícios):** o administrador cria um convite «Só leitura» para um email; a pré-visualização mostra a casa e o email; a aceitação cria a conta e entra no agregado; o início de sessão seguinte funciona; a pessoa convidada não vê Configurações; a escrita (`POST /people`, `POST /invites`) devolve 403 «O seu acesso é só de leitura» e a leitura devolve 200. **Não verificado:** reutilização do mesmo link depois de aceite; convite com validade expirada; o ecrã de Transações com a permissão de só leitura (não foi percorrido).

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
- Quem entra **vê todos os dados do household**, com o nível escolhido no
  convite.

## Permissões, acessos e palavras-passe

Modelo em [ADR-0020](../decisions/ADR-0020-access-control.md). No ecrã
**Família → Acessos** (só o administrador da instância):

| Ação                                  | Efeito                                                                                |
| ------------------------------------- | ------------------------------------------------------------------------------------- |
| Permissão: acesso total ou só leitura | Vale no pedido seguinte; o servidor recusa as alterações a quem só lê                 |
| Retirar acesso (com motivo)           | Termina as sessões e recusa novos logins neste agregado; a pessoa e o histórico ficam |
| Restaurar acesso                      | Permite entrar de novo; sessões antigas não regressam                                 |
| Recuperar palavra-passe               | Ligação de uma utilização, válida uma hora; entregar só à própria pessoa              |

Cada pessoa muda a sua palavra-passe em **O meu perfil**.

**Se o administrador se esquecer da palavra-passe**, no servidor:

```bash
docker compose -f compose.prod.yaml exec api node dist/cli/reset-password.js <email>
```

Mostra o fim de uma ligação (`/#recuperar=…`) a abrir no endereço do ERP. Quem
pode correr este comando já controla o servidor e a base.

## Testes

- Unitários (`auth/register-instance.spec.ts`, `backup/backup.spec.ts`): lock antes de ler/escrever, primeiro utilizador administrador, fechado ⇒ 403 sem criar nada, e-mail repetido, autorização do administrador, estado público.
- Integração (`node scripts/test-registration.mjs`, PostgreSQL descartável + API compilada): backfill da migration, 8 registos simultâneos ⇒ 1 administrador, autorização (401/403), 5 registos simultâneos com o cadastro fechado ⇒ 5×403 e nenhum utilizador criado, login e sessões existentes intactos, **persistência após reiniciar a API**, reabertura, auditoria. 27 verificações.
- Convites: `apps/api/test/integration/people.itest.ts` e `review-round2.itest.ts`; `node scripts/smoke-test-people.mjs` (base acabada de criar).
