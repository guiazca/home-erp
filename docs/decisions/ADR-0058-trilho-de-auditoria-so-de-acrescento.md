# ADR-0058 — O trilho de auditoria guarda valores e a base de dados não o deixa reescrever

| Campo | Valor |
| --- | --- |
| **Estado** | Aceite |
| **Data** | 2026-12-26 |
| **Gate** | Fora de Gate (auditoria; invariante I8, complementa a ADR-0057) |
| **Aprovador** | Proprietário (26/12/2026, achado FIN-021 da auditoria financeira) |
| **Substitui** | — |
| **Substituído por** | — |

## Contexto

`core.audit_events` guardava nomes de campos, não valores: uma alteração de limite de
crédito não dizia de quanto para quanto. O pedido HTTP que a fez não ficava gravado, e
nada na base impedia `UPDATE` ou `DELETE` em `audit_events` e
`finance.transaction_revisions`.

## Decisão

1. `audit_events.changes` guarda `{campo: {before, after}}` só para o que mudou. Os
   números de conta, IBAN, referências de cliente e identificadores extra ficam
   reduzidos aos quatro últimos caracteres; segredos e ligações de documentos ficam
   `[redacted]`; números completos escritos em nomes ou notas são mascarados.
2. `audit_events.requestId` guarda o id de correlação do pedido (texto, porque o
   cliente pode enviar o seu). `correlationId` continua a ligar os eventos de uma
   operação.
3. Um *trigger* recusa `UPDATE` nas duas tabelas e recusa `DELETE` enquanto o
   agregado (auditoria) ou o movimento (revisões) existirem. A eliminação por
   *cascade* continua possível.
4. Os eventos antigos ficam como estão, sem valores nem id do pedido.

## Alternativas consideradas

### Retirar permissões ao utilizador da base

A aplicação liga-se como dono das tabelas, que pode sempre voltar a dar-se as
permissões. Exigiria dois utilizadores e mudar a instalação.

### Recusar qualquer `DELETE`

Impediria apagar um agregado e recriar os dados de demonstração.

## Consequências

### Positivas

A história dos registos fora dos movimentos pode ser reconstruída, e uma correção
feita por engano no código ou em SQL não a apaga.

### Negativas

Uma migration futura que precise de reescrever estas tabelas tem de desativar o
*trigger* de forma explícita. Os valores ocupam espaço e são dados pessoais que
acompanham o backup.

### Riscos aceites

Quem tenha acesso de dono à base pode desativar o *trigger* ou usar `TRUNCATE`: isto
protege contra erros, não contra um administrador mal-intencionado.

## Quando reconsiderar

Quando houver obrigação de apagar dados pessoais de um evento sem apagar o agregado,
ou quando a aplicação deixar de se ligar como dono das tabelas.
