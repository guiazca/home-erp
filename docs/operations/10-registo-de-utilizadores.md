# Registo de utilizadores e administrador da instância (0.2.0)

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

## Como o administrador acrescenta utilizadores no futuro (avaliação)

Objetivo: adicionar pessoas sem reabrir o registo a todos.

| Opção | Prós | Contras |
| --- | --- | --- |
| **A. Convite de uso único** (recomendada): o administrador gera um código com validade (p. ex. 7 dias, guardado só o hash, uso único) e a pessoa regista-se com ele mesmo com o registo fechado | simples, sem e-mail nem palavra-passe temporária, revogável, auditável, o registo fica fechado | 1 tabela + 3 rotas + ecrã; o código tem de ser entregue por um canal seguro |
| B. O administrador cria a conta com palavra-passe temporária | sem tabela de convites | o administrador conhece/transmite uma palavra-passe; exige troca forçada no 1.º login (ainda não existe) |
| C. Abrir o registo por uma janela curta | nada a implementar | qualquer pessoa pode registar-se durante a janela; fácil de esquecer aberto |

O mesmo mecanismo serviria para **juntar uma pessoa a um household existente** (o convite indicaria o household e o papel), o que depende da decisão pendente sobre papéis (OWNER/ADMIN/MEMBER/VIEWER). Não foi implementado nesta versão: fica como a próxima etapa recomendada (opção A).

## Testes

- Unitários (`auth/register-instance.spec.ts`, `backup/backup.spec.ts`): lock antes de ler/escrever, primeiro utilizador administrador, fechado ⇒ 403 sem criar nada, e-mail repetido, autorização do administrador, estado público.
- Integração (`node scripts/test-registration.mjs`, PostgreSQL descartável + API compilada): backfill da migration, 8 registos simultâneos ⇒ 1 administrador, autorização (401/403), 5 registos simultâneos com o cadastro fechado ⇒ 5×403 e nenhum utilizador criado, login e sessões existentes intactos, **persistência após reiniciar a API**, reabertura, auditoria. 27 verificações.
