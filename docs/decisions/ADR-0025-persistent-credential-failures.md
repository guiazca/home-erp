# ADR-0025 — Os limites de autenticação sobrevivem a um reinício da API

| Campo               | Valor                                                                                                     |
| ------------------- | --------------------------------------------------------------------------------------------------------- |
| **Estado**          | **Aceite** (25/12/2026), decisão do proprietário. Implementado em `origin/main` (PR #94)                  |
| **Data**            | 2026-11-26                                                                                                |
| **Gate**            | 2 (autenticação), no âmbito da exceção autorizada para a SEC-001                                          |
| **Aprovador**       | Proprietário: decisão de 25/12/2026                                                                       |
| **Substitui**       | Se aceite: em [ADR-0020](ADR-0020-access-control.md), «Contagens em memória: um reinício da API limpa-as» |
| **Substituído por** | —                                                                                                         |

## Contexto

Os contadores de falhas (8 por endereço e conta, 30 por endereço, em 10 minutos)
vivem em memória. Na [SEC-001](../operations/24-contencao-sec-001.md), quem não
tinha conta reiniciava a API quando queria: 48 palavras-passe avaliadas em 66 s.
A correção da SEC-001 fecha **essa** forma de reiniciar. Restam as outras:
qualquer defeito futuro que derrube o processo, falta de memória, um reinício do
contentor ou da máquina.

## Decisão

1. A decisão continua a ser tomada **em memória, num passo síncrono**, antes de
   qualquer espera: é o que impede rajadas, e não muda.
2. Cada tentativa é **gravada no PostgreSQL antes de o segredo ser verificado**.
   Se não se puder gravar, o segredo não é verificado (falha fechada, I15).
3. Ao arrancar, e antes de aceitar pedidos, a API recarrega os últimos 10 minutos.
4. Tabela `credential_failures`, sem `household_id`: são dados da instância,
   anteriores à autenticação. As chaves são **SHA-256**; não se guardam
   endereços nem emails em claro.
5. Um sucesso apaga a própria tentativa e desliga da conta as restantes, que
   **continuam a contar para o endereço** (regra do ADR-0020).
6. Só se gravam tentativas avaliadas; os pedidos recusados não escrevem, por isso
   o que um endereço pode acrescentar está limitado pelo próprio limite. As linhas
   com mais de 10 minutos são apagadas na escrita seguinte.
7. Uma falha ao limpar nunca estraga um login certo: fica a contagem mais
   estrita e um aviso no registo, sem chaves.

Os limites, a janela e as rotas abrangidas não mudam.

## Alternativas consideradas

- **Manter em memória** e depender da correção das quedas: cada novo defeito que
  derrube a API volta a anular o limite.
- **Limitar só no nginx** (`limit_req`): conta pedidos e não falhas, não conhece
  a conta, e o seu estado também se perde ao reiniciar o `web`. O contorno
  encontrado na mitigação da 0.3.0 mostra o risco de decidir por caminho.
- **Ficheiro num volume:** a API corre com o sistema só de leitura; misturaria
  estado de segurança com os ficheiros dos backups; sem atomicidade.
- **Redis ou semelhante:** dependência estrutural nova, para um agregado familiar.

## Consequências

### Positivas

Reiniciar a API deixa de dar tentativas novas. Sem dependências novas.

### Negativas

- **Deixa de haver desbloqueio por reinício.** Quem se enganar 8 vezes espera 10
  minutos, mesmo que o administrador reinicie a API.
- Uma escrita e uma limpeza por cada tentativa de autenticação, incluindo as
  certas (que depois se apagam).
- **Uma migration nova.** Para o restauro, um backup feito antes dela passa a ter
  um esquema mais antigo e só se restaura com `recover.sh --allow-older-schema`,
  reiniciando depois a API ([09](../operations/09-backup-e-restauracao.md)). A
  tabela não entra nas contagens de verificação do backup.
- Um restauro repõe as linhas do momento do backup; com mais de 10 minutos são
  ignoradas.

### Riscos aceites

- Continua a pressupor **uma** instância: duas não partilhariam a decisão em
  memória.
- SHA-256 sem segredo não esconde um endereço ou um email de quem já leia a base
  (que, de resto, contém os emails). Evita guardar texto escrito por um atacante.
- Não trava um ataque distribuído por muitos endereços (limite já no ADR-0020),
  nem o contorno da mitigação da 0.3.0, que é do nginx e do código da 0.3.0.

## Estado da implementação (13/12/2026)

Esta secção acrescenta evidência para a decisão de aceitar ou não o ADR. **Não
altera o estado**, que é do proprietário. Não foram reexecutadas suítes de testes
nesta consolidação: a evidência é leitura do código e do histórico.

- **Integrado:** PR #94, «Fix/sec 001 throttle persistence», fundida a 30/11/2026
  (commit `396f8d0`), em `origin/main`. Ainda não está numa release.
- **Migration:** `20261126300000_credential_failures`, tabela `credential_failures`
  sem `household_id`.

| Ponto da decisão                                                                            | Onde está                                                                                                                      | Cobertura                                                                                                                   |
| ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| 1. Decisão em memória, num passo síncrono, antes de qualquer espera                         | `credential-throttle.ts`, `begin()`: contagem e verificação do limite antes do primeiro `await`                                | `credential-throttle.spec.ts` e `login-throttle.bursts.spec.ts`                                                             |
| 2. Gravar antes de verificar; falha fechada                                                 | `begin()`: se `store.add` falha, a contagem é desfeita e o erro sobe; o segredo nunca é verificado                             | `credential-throttle.persistence.spec.ts`: «fails closed…» e «the attempt is stored before the caller may check the secret» |
| 3. Recarregar os últimos 10 minutos antes de aceitar pedidos                                | `onModuleInit()` chama `restore()`, que lê `since(agora − 10 min)`                                                             | «limits survive a restart…» (4 casos)                                                                                       |
| 4. Chaves em SHA-256, sem endereços nem emails em claro                                     | `hash()` em `credential-throttle.ts`; o modelo `CredentialFailure` só tem `accountKey`, `addressKey` (`Char(64)`) e `failedAt` | «stores no address and no e-mail in readable form»                                                                          |
| 5. Sucesso apaga a própria tentativa e desliga as da conta; o endereço continua a contar    | `succeeded()` faz `remove(id)` e `forgetAccount(key)`; o endereço só perde esta tentativa                                      | «a success clears the account and not the address, also after a restart»                                                    |
| 6. Só tentativas avaliadas são gravadas; limpeza dos mais de 10 minutos na escrita seguinte | Pedidos bloqueados lançam 429 antes de `add`; `PrismaFailureStore.add` apaga as linhas anteriores a `failedAt − 10 min`        | «the block still ends ten minutes…», «repeated restarts never add up…»                                                      |
| 7. Falha na limpeza não estraga um login certo; aviso sem chaves                            | `settle()` apanha o erro e regista `credential_failure_cleanup_failed`                                                         | «a failure to clean up never breaks a successful sign-in»                                                                   |

Testes de integração contra PostgreSQL: `apps/api/test/integration/credential-failures.itest.ts`
(não reexecutado nesta consolidação).

**Limites que a decisão já assume:** uma só instância da API; o desbloqueio por
reinício deixa de existir; uma migration nova que faz um backup anterior exigir
`recover.sh --allow-older-schema` ([09](../operations/09-backup-e-restauracao.md)).

**Onde a aceitação tem efeito documental:** o próprio ADR diz que substitui, em
parte, o ponto «Contagens em memória: um reinício da API limpa-as» do
[ADR-0020](ADR-0020-access-control.md). Se for aceite, essa parte do ADR-0020
passa a ser substituída por este; a anotação no ADR-0020 é decisão do proprietário,
como manda o [registo de decisões](README.md).

**Documentos que ainda descrevem o estado antigo (só para 0.3.0 e anteriores):**
[24](../operations/24-contencao-sec-001.md) e [07](../operations/07-auditoria-0.1.0.md)
são históricos e descrevem as instalações antigas. A contenção da 0.3.0 continua
válida para as instalações que não tenham a correção.

## Quando reconsiderar

Se houver mais do que uma instância da API, ou se a espera sem desbloqueio por
reinício se revelar um problema real.
