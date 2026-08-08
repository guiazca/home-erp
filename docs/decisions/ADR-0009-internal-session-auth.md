# ADR-0009 — Autenticação interna com sessões, preparada para OIDC

| Campo | Valor |
| --- | --- |
| **Estado** | Aceite |
| **Data** | 2026-08-08 |
| **Gate** | 0 |
| **Aprovador** | Proprietário |

## Contexto

Sistema self-hosted, com poucos utilizadores — os membros de uma família. Guarda
dados financeiros e médicos. O proprietário quer minimizar dependências externas,
mas não quer fechar a porta a um fornecedor de identidade no futuro.

| Abordagem | Vantagens | Riscos |
| --- | --- | --- |
| Interna | Self-hosted, sem dependência externa, simples para poucos utilizadores | Responsabilidade por passwords, sessões e recuperação |
| OIDC externo | MFA e gestão de identidade delegados | Dependência de fornecedor, maior complexidade operacional |
| Híbrida ativa | Flexibilidade e migração | Duas superfícies de autenticação, mais modos de falha |

## Decisão

**Autenticação interna baseada em sessões**, com a fronteira desenhada para
permitir OIDC mais tarde.

**Não se inicia com duas formas ativas de login.**

## Alternativas consideradas

### OIDC externo desde o início

Recusado. Introduz dependência de um serviço externo — ou de mais um serviço
self-hosted a manter — para um sistema que tem cinco utilizadores no máximo. Se o
fornecedor de identidade estiver em baixo, ninguém acede aos seus próprios dados
financeiros na sua própria casa.

### Híbrida desde o início

Recusado. Duplica a superfície de autenticação e multiplica os cenários de falha e
de teste, para benefício nulo no arranque. É a pior das três: paga os dois custos.

### JWT sem estado

Recusado. Tokens sem estado não se revogam de forma fiável. Num sistema com dados
médicos e financeiros, a revogação imediata de uma sessão — dispositivo perdido,
password alterada — vale mais do que a escalabilidade sem estado, que este sistema
não precisa.

## Decisão de implementação

Controlos mínimos, todos vinculativos:

- **Argon2id** para passwords, com parâmetros versionados para permitir rehash.
- Tokens de sessão **opacos**; a base de dados guarda apenas o **hash** do token.
- Cookies `HttpOnly`, `Secure` em produção, `SameSite` restritivo.
- Rotação de sessão após login e após alterações sensíveis.
- Expiração absoluta **e** por inatividade.
- Revogação por dispositivo.
- Proteção CSRF obrigatória.
- Rate limiting em login e recuperação.
- Mensagens que não revelam se uma conta existe.
- Autorização sempre no backend.

MFA é avaliada depois de o fluxo base estar estável, não no Gate 2.

## Consequências

### Positivas

- Nenhuma dependência externa no caminho crítico de acesso aos próprios dados.
- Revogação imediata e real de sessões.
- Superfície de autenticação única, testável de forma exaustiva.

### Negativas

- O projeto assume a responsabilidade por armazenamento de passwords, recuperação
  de conta e gestão de sessões — precisamente onde erros são caros.
- MFA terá de ser implementada, não delegada.

### Riscos aceites

Implementar autenticação é uma fonte clássica de vulnerabilidades. Mitigação: os
controlos acima são critérios de aprovação do Gate 2, com testes negativos
obrigatórios de CSRF, revogação, expiração e limites de tentativas.

## Quando reconsiderar

- Se o número de utilizadores crescer para lá do círculo familiar.
- Se a exigência de MFA robusta tornar a delegação mais barata do que a
  implementação.
- A fronteira de autenticação deve permanecer suficientemente isolada para que
  acrescentar OIDC seja um adapter, não uma reescrita.
