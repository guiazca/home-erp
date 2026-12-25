# ADR-0032 — Ordem de bloqueios entre ligações de recuperação, uso e retirada de acesso

| Campo               | Valor                                                                                                                  |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| **Estado**          | Aceite (25/12/2026)                                                                                                    |
| **Data**            | 2026-12-13                                                                                                             |
| **Gate**            | Fora de Gate: correção de defeitos de segurança durante o congelamento funcional (CON-019, #186; CON-010 já integrado) |
| **Aprovador**       | Proprietário: decisão de 25/12/2026                                                                                    |
| **Substitui**       | —                                                                                                                      |
| **Substituído por** | —                                                                                                                      |

## Contexto

Três operações mudam as ligações de recuperação de um utilizador e as suas sessões:

- **emitir** uma ligação (administrador, `PasswordService.issue`);
- **usar** uma ligação para definir a palavra-passe (`PasswordService.reset`);
- **retirar o acesso** a um membro de um household (`MembersService.revoke`).

Sem uma ordem comum de bloqueios, duas delas podem concorrer de duas formas:

1. **Emissão contra retirada (CON-019, #186).** A emissão lê a pertença como ativa, insere a ligação e só depois faz commit. Se a retirada correr nesse intervalo, o seu `updateMany` não vê a ligação ainda não confirmada e fecha commit sem a revogar. A ligação fica válida para um acesso retirado. Reproduzido de forma determinística com uma pausa entre a escrita da ligação e o commit.
2. **Uso contra retirada (deadlock).** O uso bloqueia primeiro a linha da ligação e depois as sessões. A retirada bloqueia primeiro as sessões e depois as ligações. Com as duas em simultâneo, o PostgreSQL aborta uma delas com `40P01 deadlock detected`. Confirmado no log do servidor de desenvolvimento, com os dois statements.

O CON-010 já usa um bloqueio de advisory por utilizador (`home-erp:password-reset:<userId>`) para serializar a emissão. A retirada não o usava.

## Decisão

1. **Uma ordem única para qualquer operação sobre as ligações e sessões de um utilizador:**
   1. a linha da pertença (`household_memberships … FOR UPDATE`), quando a operação parte de uma pertença (emitir, retirar);
   2. o bloqueio de advisory por utilizador (`lockResetsOf`), tomado **antes** de qualquer linha de ligação ou de sessão;
   3. as linhas de ligações (`password_reset_tokens`) e de sessões (`sessions`).
2. **Emitir** toma o bloqueio da pertença e verifica `revokedAt` depois de o tomar. **Retirar** toma o bloqueio de advisory depois do da pertença. **Usar** toma o bloqueio de advisory no início da sua transação.
3. Nenhuma operação toma um bloqueio de linha de ligação ou de sessão antes do bloqueio de advisory.

Esta ordem é verificada por testes de integração: a retirada espera pela emissão em curso, e 8 rondas de emissão, retirada e uso em simultâneo não geram erros de base de dados.

## Consequências

- A retirada espera, por utilizador, pelo uso ou pela emissão em curso. Como são operações raras e de um só utilizador, a espera não é perceptível.
- As operações sobre um utilizador ficam serializadas. Um uso que demore (por exemplo, a palavra-passe a ser calculada) não entra na transação antes do bloqueio, por isso a espera não inclui o `argon2`.
- A regra «uma ligação nova anula as anteriores» (CON-010) mantém-se: continua a ser feita sob o mesmo bloqueio.

## Alternativas rejeitadas

- **Reconfirmar a pertença depois de emitir.** Não fecha a janela: a ligação pode ainda não estar confirmada quando a retirada corre.
- **Bloquear só a linha do utilizador (`users … FOR UPDATE`).** O uso já bloqueia a ligação e depois o utilizador; o comentário de CON-010 em `password-reset.ts` regista que a ordem inversa podia dar deadlock.
- **Revogar as ligações do utilizador em todos os households na retirada.** Muda o comportamento acordado (R2-A: a retirada só afeta o household em causa) e não é necessário para a correção.

## Limitações conhecidas

- A linha de comando do servidor (`apps/api/src/platform/cli/reset-password.ts`) emite a ligação para o **primeiro household ativo** do utilizador (a pertença não revogada mais antiga), e nunca sem household. A retirada de acesso a esse household revoga-a, porque o filtro é por `householdId`. Uma retirada de acesso a outro household do mesmo utilizador não a revoga. Esta é a regra em vigor, decidida pelo proprietário a 25/12/2026 (CON-019-LC).
- A alteração de palavra-passe pelo próprio utilizador (`change`) toma o bloqueio de advisory no início da sua transação (L2-01), antes das linhas do utilizador e das sessões. Este documento não verifica essa operação em concorrência com a retirada nem com a emissão.

## Relacionados

- [ADR-0020](ADR-0020-access-control.md): controlo de acesso e retirada de acesso.
- CON-010 em [catálogo de defeitos](../reports/qa/catalogo-de-defeitos.md).
