# Correção dos problemas conhecidos (26/11/2026)

Ronda pedida pelo proprietário antes da auditoria funcional profunda. Cada
correção: reprodução, teste de regressão, correção e validação. Dados sempre
inventados; nada em produção, sem releases. Regras por decidir:
[21](21-duvidas-em-aberto.md).

## 1. P0 — Limite de tentativas de login

Ver [20](20-mitigacao-login-0.3.0.md): dois contornos reproduzidos nas imagens
0.3.0, corrigidos, com regressões que correm no CI e no workflow de release.

## 2. Devoluções e faturas dos cartões de crédito

**Reprodução:** nenhum movimento lançado diretamente na conta de um cartão
entrava numa fatura: devoluções, receitas e despesas pela API e linhas
importadas. A dívida do cartão ficava certa e a fatura errada.

**Correção:**

| Movimento na conta do cartão                                                    | Fatura                                                               |
| ------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Compra (API com `accountId`, ou linha negativa importada)                       | A do ciclo da data, como uma compra feita pelo cartão                |
| Devolução (receita pela API) que **cabe** no que falta pagar na fatura do ciclo | Entra e reduz o total; a resposta traz `cardCredit: APPLIED`         |
| Devolução que não cabe, fatura paga ou ciclo sem fatura                         | Não entra; `cardCredit: NOT_APPLIED` ([C2](21-duvidas-em-aberto.md)) |
| Linha positiva importada                                                        | Não entra ([C4](21-duvidas-em-aberto.md))                            |
| Movimentos antigos                                                              | Não são alterados ([C3](21-duvidas-em-aberto.md))                    |

A devolução usa o mesmo bloqueio de linha da fatura que o pagamento. Não há
migration.

**Alcance:** na interface não há forma de lançar movimentos na conta de um
cartão ([C5](21-duvidas-em-aberto.md)); a correção vale para a API e a
importação por API.

**Testes:** `card-statements.itest.ts` (11, incluindo concorrência e
isolamento); 7 falhavam antes.

> **Substituída no mesmo dia** pelas decisões C2–C6:
> [ADR-0021](../decisions/ADR-0021-card-credit-and-card-lines.md). A tabela acima
> descreve a correção intermédia.

## 3. Reembolsos na auditoria de contratos e nas faturas de serviços

**Reprodução:** as ligações de reembolso eram ignoradas. Um débito a mais,
depois devolvido, mantinha o alerta «débito acima da fatura»; um débito sem
fatura continuava comparado pelo valor bruto.

**Regra aplicada** (função `settleDebit`):

1. o reembolso consome primeiro o que **sobra** do débito sem fatura atribuída;
2. depois o que cada fatura recebeu **acima do seu total**, em proporção;
3. o que passasse daí **não altera a fatura** e é assinalado nas notas
   ([C7](21-duvidas-em-aberto.md)).

O resultado não depende de se ligar primeiro a fatura ou o reembolso.

> **Atualizado no mesmo dia** pela decisão C7-C
> ([ADR-0022](../decisions/ADR-0022-bill-settlement.md)): o ponto 3 passa a
> «regularização pendente», e os estornos seguem a mesma regra.

| Comparação                                            | Reembolsos                               |
| ----------------------------------------------------- | ---------------------------------------- |
| Contratado × faturado                                 | Não contam: não mudam o que foi faturado |
| Faturado × debitado, e estado da fatura no calendário | Pela regra acima                         |
| Contrato × débito sem fatura                          | Débito líquido                           |

Ligar, desfazer ou anular a entrada **reavalia** as faturas e os alertas
afetados; como a deteção anterior, só abre ou fecha alertas.

Sem migration. Os estornos de cartão alimentação mantêm a regra anterior.

**Testes:** `refunds-contracts.itest.ts` (9; 7 falhavam antes), 5 unitários da
regra e 4 verificações HTTP.

## 4. «Hoje» no fuso do household

**Reprodução** (relógio fixo, São Paulo e Auckland): o dashboard, relatórios,
orçamentos, cartões alimentação e exportações abriam no mês em UTC; o relatório
anual no ano seguinte; a geração de recorrências **saltava o vencimento de
hoje**; uma cobrança era dada como em falta com o último dia ainda a decorrer;
um alerta adiado voltava na véspera; um desconto que acabava hoje já não
contava; contas novas ficavam com a data de amanhã. O dashboard comparava datas
com o instante atual e **escondia o que vence hoje**, em qualquer fuso. No
frontend, todas as datas por omissão eram a data em UTC.

**Correção:** `householdToday` (backend) e `todayIso` (frontend, com o fuso do
household) são a única forma de obter o dia. `new Date()` fica para instantes.
Uma data indicada num pedido é respeitada tal como vem.

**Fica como estava:** as preferências de fuso do **perfil** não mudam a data dos
dados, que é sempre a do household. Dados já gravados não são alterados.

**Testes:** `household-today.itest.ts` (11; 10 falhavam antes) e
`today.test.ts` no frontend.

## 5. Papéis e isolamento dos dados familiares

**Isolamento entre households:** `scripts/smoke-test-isolation.mjs`
(`pnpm smoke:isolation`, base vazia e descartável), contra a API real:

| Verificação                                                                                                         | Resultado                                    |
| ------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| 134 rotas não públicas sem sessão                                                                                   | todas 401; as 8 públicas são só as esperadas |
| Todas as rotas com identificador, com os de outro household (o teste falha se surgir uma rota nova por cobrir)      | nenhuma aceite, nenhum dado devolvido        |
| 55 referências alheias no corpo dos pedidos, mais 3 na confirmação de importação, cada grupo com um controlo válido | todas recusadas                              |
| Listas, filtros, pesquisas e exportações                                                                            | nada de outro household                      |
| Dados do household atacado depois dos ataques                                                                       | iguais                                       |
| Rotas de administrador, para outro dono e para um membro convidado                                                  | 403                                          |

**Não foi encontrada nenhuma falha de isolamento.** Este varrimento não prova a
ausência de falhas: não cobre condições de corrida entre households nem o
serviço de backup, que é partilhado por desenho e reservado ao administrador.

**Papéis:** não há autorização por papel além do administrador da instância. Não
é um defeito de implementação: as regras estão por decidir
([R1](21-duvidas-em-aberto.md)). Faltam também retirar acessos e mudar
palavras-passe ([R2, R3](21-duvidas-em-aberto.md)). Nada foi decidido.

## 6. CI

[`ci.yml`](../../.github/workflows/ci.yml), separado do workflow de release; não
publica nada nem usa segredos. Um único job (cada job é faturado arredondado ao
minuto): secret scan, coerência de release e testes de release sempre; lint,
typecheck, testes unitários e build quando há código; integração PostgreSQL
quando muda a API ou as dependências. Só num PR uma execução nova cancela a
anterior; na `main` e nas execuções manuais não (R1.9, 27/11/2026; este
comportamento está por observar no GitHub). A decisão do que correr
(`scripts/ci-scope.sh`) tem testes. Verificado no GitHub, antes da R1.9, em dois
pushes à `main` (a primeira execução completa demorou 3 min 13 s); o gatilho de
_pull request_ correu com êxito em PR de 27/11/2026. Smokes, varrimento de isolamento, browser e
imagens Docker continuam manuais.

## 7. Interface: usabilidade e acessibilidade

| Problema conhecido                                                   | Correção                                                                                                                         |
| -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| 6 `window.confirm` em cinco páginas                                  | `ConfirmDialog`, já existente; um teste impede novos diálogos nativos. Em Regras, o botão «Apagar» passa a dizer que regra apaga |
| Histórico de reembolsos inacessível numa despesa sem ligações ativas | A lista indica que há histórico (`refundHistory`) e mantém o botão                                                               |

Não foi acrescentado nenhum componente. **Leitor de ecrã continua por testar:**
não há essa verificação neste ambiente.
