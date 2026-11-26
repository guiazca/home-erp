# ADR-0018 — Pessoas, titularidade e convites, separados da autenticação

| Campo | Valor |
| --- | --- |
| **Estado** | **Aceite** quanto ao âmbito (autorização do proprietário de 26/11/2026); pormenores de implementação abertos a revisão |
| **Data** | 2026-11-26 |
| **Gate** | Extensão limitada de 2 e 3 (ver [roadmap](../plans/00-roadmap-gates.md#extensões-limitadas-de-26112026)); só dados fictícios |
| **Aprovador** | Proprietário |
| **Substitui** | A parte de titularidade da D10 do ADR-0015 (só no cadastro de carteiras) |

## Contexto

A única noção de pessoa era o membro com login. Não havia como acrescentar um
segundo membro, nem indicar um titular sem acesso. [Proposta](../plans/12-perfis-e-estrutura-familiar-proposta.md),
[issue #29](https://github.com/guiazca/home-erp/issues/29).

## Decisão

1. Quatro conceitos separados: **utilizador** (autenticação), **membership**
   (acesso a um household, com papel), **pessoa** (`people`, de quem é o dinheiro;
   não precisa de login) e **preferências** (do utilizador).
2. `household_memberships.personId` liga o login à sua pessoa (1:0..1).
3. **Titular** (`holderPersonId`): contas (inclui cartões alimentação e, pela conta
   de passivo, cartões de crédito), contratos e carteiras. **Responsável**
   (`responsiblePersonId`): contratos, recorrências e despesas. São papéis
   distintos; nenhum se deduz do outro nem de quem paga.
4. Ligações só por ID, validadas no servidor contra o household. Pessoas não se
   eliminam, arquivam-se.
5. **A política de visibilidade não muda:** todos os membros veem tudo; filtrar
   por pessoa não é controlo de acesso.
6. **Convites:** opcionais, de utilização única, validade de 1 a 30 dias (7 por
   omissão), guardados só como hash, criados pelo administrador da instância para
   o seu próprio household; funcionam com o registo fechado; o link leva o token
   no fragmento (`#convite=`), que o servidor nunca recebe; pré-visualização por
   `POST` com limite de tentativas.
7. **Migração:** cada membro passa a pessoa com o **mesmo ID**;
   `holderPersonId` copia `ownerMembershipId`, que fica intacto e deixa de ser
   lido ou escrito (a remover numa migration futura, depois de validado).
8. As preferências nunca alteram a moeda base, o fuso do household nem a moeda de
   um registo. A «página inicial» não concede acesso.

> **Atualização de 26/11/2026.** Os papéis passaram a ter efeito (acesso total ou
> só leitura) e o acesso pode ser retirado: [ADR-0020](ADR-0020-access-control.md).

## Alternativas consideradas

- **Titular = membership.** Obrigaria toda a pessoa a ter login. Recusada.
- **Pessoa identificada por nome ou email.** Renomear partiria ligações. Recusada.
- **Utilizador existente aceitar convite.** A sessão assume um household por
  utilizador (o primeiro membership); suportar vários é uma alteração de
  autorização que não é necessária agora.

## Consequências

- Positivas: família completa sem logins artificiais; histórico preservado.
- Negativas: o contrato da API mudou (`ownerMembershipId` → `holderPersonId`);
  a base de dados não impede, por si, uma ligação entre households — a garantia é
  do serviço, coberta por testes negativos.
- **Os papéis continuam sem efeito geral:** um `MEMBER` pode fazer tudo o que não
  seja reservado ao administrador da instância (convites, registo, backups). Um
  papel só de leitura é uma decisão pendente.

## Quando reconsiderar

Quando alguém precisar de pertencer a dois households, ou de ver só parte dos dados.
