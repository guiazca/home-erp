# Achados — concorrência e resiliência (CON)

Fonte: auditor independente de concorrência, consolidado pela coordenação a
partir da resposta final. Campos comuns: commit `71db752`; macOS arm64, Node 24,
PostgreSQL 17.12 descartável, API do commit auditado; dados sintéticos. Sementes:
20261126 (corridas), 424242 (`kill -9`), 5150 (carga), 777001 (autenticação),
99001 (falhas da base). A semente fixa os atrasos, não o escalonamento: regista-se
a frequência. **A máquina estava muito carregada** (carga 3 a 53): os tempos
absolutos não servem de referência. Reproduções e instrumentos:
[`evidence/concurrency/`](../evidence/concurrency/) (uma reprodução ficou fora do
git pelo secret scan, [lista](../evidence/README.md)). Só passos resumidos; o
detalhe está nos scripts.

**17 defeitos confirmados: 0 P0, 3 P1, 6 P2, 8 P3**, e uma observação. Os três
P1 são [bloqueadores da Release Candidate](../bloqueadores-rc.md) por decisão do
proprietário.

## Verificação da coordenação (26/11, base nova por execução)

| ID | Resultado repetido pela coordenação |
| --- | --- |
| CON-001 | 2/2 execuções: desfazer a ligação 11/12 e 12/12; desligar o pagamento 1–4 em 12; anular o crédito 0/12. Observado `paid = -20`, `outstanding = 70` numa fatura de 50 |
| CON-015 | 2/2: «associar + associar» 8/8; «associar + anular» 2/8; descartar e voltar a associar respondem 409; controlo sequencial 400 |
| CON-008 | API: 2/2, três rotas gravam 2 vezes e recusam `idempotencyKey` (400). **Browser: 5/5** — um clique com a ligação cortada depois da gravação → o proxy recebe 2 `POST` e ficam 2 movimentos |
| CON-018 | Browser: **5/5** com 504 em HTML — sem alerta, formulário preenchido, o 2.º clique duplica |

Saídas: [`evidence/coord/evidence/verify-con/`](../evidence/coord/evidence/verify-con/).
Os restantes achados **não** foram repetidos pela coordenação.

## Revisão cruzada dos P2 (XCI, 27/11)

Outro revisor, só com as afirmações e reproduções próprias
([`evidence/xci/`](../evidence/xci/)). **Não refutou nenhuma.**

| ID | Veredicto | Gravidade do revisor | O que acrescenta |
| --- | --- | --- | --- |
| CON-002 | Confirmado | P2 (igual) | 30/30 com 2 pedidos; pausar o duplicado resolve |
| CON-004 (com 003) | Confirmado | P2 (igual) | Disparo simultâneo: até 15/15 revertidas. Depois **não se consegue voltar a ligar o mesmo pagamento** (400); é preciso anular e registar de novo. A janela é curta no uso humano |
| CON-005 | Confirmado, 20/20 | **P3 (diverge)** | Erro visível e repetir resulta; admite P2 pelo risco de a pessoa não repetir |
| CON-006 | Confirmado, **só pela API** | **P3 (diverge)** | A web envia o par completo; um `PATCH` que corrija o par recupera |
| CON-009 | Confirmado, **âmbito maior** | P2 (igual) | **Dois `PATCH` com dias diferentes, que é a rota da web: mês duplicado 20/20 e 20/20.** Gerar de novo não limpa |

Os P3 (CON-007, 010, 012, 013, 014, 016, 017) **não** foram revistos.

## P1

### CON-001 — Uma decisão sobre dinheiro devolvido fica ativa sem dinheiro devolvido
- **Estado:** confirmado e reproduzido (auditor e coordenação). **Pré-condições:** fatura de 50 paga, reembolso de 20 ligado ao débito.
- **Passos:** em paralelo, `POST /bills/{id}/adjustments` e desfazer a ligação, anular o crédito ou desligar o pagamento.
- **Esperado:** a decisão é recusada ou revogada na mesma transação. **Observado:** os dois pedidos têm êxito; `REOPENED` → em dívida 20 com a fatura paga; pagamento desligado → pago −20, em dívida até 70.
- **Frequência (auditor):** desfazer ligação 11/12 e 12/12; desligar pagamento 7/12 e 8/12; anular crédito 0/12 na reprodução e 2/20 nas corridas.
- **Impacto:** dívida inexistente ou redução sem fundamento; o livro de movimentos não muda. Exige duas ações quase simultâneas. Anular a decisão à mão parece possível (só leitura).
- **Regra:** ADR-0022 §7 e §9. **Causa (auditor):** `revokeStaleAdjustments` ([bill-settlement.ts](../../../../apps/api/src/contracts/bill-settlement.ts), ~linha 132) conta as decisões antes de bloquear a fatura.
- **Recomendação:** bloquear a fatura antes de contar, com ordem única de bloqueios. **Regressão:** decisão em paralelo com cada invalidação, várias rondas.

### CON-015 — A mesma despesa liquida duas cobranças, sem saída pela API
- **Estado:** confirmado e reproduzido (auditor e coordenação).
- **Passos:** associar em paralelo o mesmo movimento a duas cobranças; ou associar enquanto se anula o movimento.
- **Esperado:** um só êxito (em sequência, 400). **Observado:** dois 201; um pagamento e **duas cobranças pagas**; anulado o movimento, uma continua paga sem pagamento e `dismiss`/`match` respondem 409.
- **Frequência:** 8/8; associar + anular 2/8 a 18/20 conforme o instrumento.
- **Impacto:** uma obrigação por pagar fica escondida; cobrança presa.
- **Causa (auditor):** `matchCharge` ([recurring.service.ts](../../../../apps/api/src/recurring/recurring.service.ts), desde ~482) valida o movimento fora da transação e atualiza sem condição.
- **Recomendação:** `FOR UPDATE` no movimento, revalidar dentro da transação, atualização condicional.

### CON-008 — Sem idempotência, uma resposta perdida duplica o movimento
- **Estado:** confirmado e reproduzido (API e browser, auditor e coordenação).
- **Pré-condições:** a resposta perde-se **depois** de a API gravar. O gatilho é raro; a falha é injetada por um proxy.
- **Observado:** despesa, receita e transferência ficam 2 vezes; as rotas recusam `idempotencyKey`. **No Chrome, um só clique gera dois `POST`** (reenvio automático numa ligação reutilizada que fecha sem resposta).
- **Impacto:** saldos errados até alguém detetar e anular o duplicado.
- **Regra escrita contrariada** (apontada pela revisão cruzada da interface e confirmada pela coordenação): a [estratégia da API](../../../architecture/03-api-strategy.md) exige «idempotency key em imports e mutações repetíveis».
- **Gravidade:** P1 pelo critério «movimentos duplicados». Se o proprietário considerar a ausência de chave uma limitação de desenho, essa decisão é dele. A ADR-0017 aceita o risco só para benefícios, onde a interface envia sempre a chave; não há decisão para estas rotas.
- **Recomendação:** chave de idempotência por formulário em despesa, receita, transferência e parcelamento.

## P2

| ID | Defeito | Frequência (auditor) | Impacto e saída | Causa apontada pelo auditor |
| --- | --- | --- | --- | --- |
| CON-002 | Criações em paralelo geram recorrências ativas duplicadas (dashboard 1000 em vez de 500) | 2 pedidos 5/5; 8 criam 8 | Compromissos inflacionados; pausar o duplicado | `assertNoDuplicate` antes da transação |
| CON-004 | `run-checks` concorrente repõe como `MISSING` uma cobrança paga ou descartada; a paga aparece `OVERDUE` | 6/6; 15/20 | **Risco de pagar duas vezes**; saída só por leitura de código (não executada) | Candidatos lidos antes, atualização sem condição |
| CON-005 | Duas despesas **diferentes** com o mesmo comerciante novo: uma recusada com 409 «Já existe um registo com estes valores» | 1 por ronda | A mensagem pode levar a desistir de um movimento real; repetir resolve | `upsertMerchant` procura e depois insere |
| CON-006 | `PATCH` parciais concorrentes gravam desconto maior que o valor, ou fim antes do início | 12/12; 20/20 | Condições impossíveis; auditoria com valor anterior errado | Valida contra leitura anterior ao bloqueio |
| CON-009 | Gerar cobranças durante uma edição: duas no mesmo mês, ou cobranças numa regra pausada | 12/12 | Compromissos fantasma; nova edição ou descartar | `generateCharges` lê a regra sem bloqueio |
| CON-018 | Resposta que não é Problem Details (504 em HTML): o formulário de despesa não mostra erro; novo envio duplica | 5/5 (+5/5 coordenação) | Convida a repetir. Receita, transferência e parcelamento: suspeita por leitura | `error instanceof ApiError ? … : null` em [TransactionsPage.tsx](../../../../apps/web/src/pages/TransactionsPage.tsx) |

## P3

| ID | Defeito | Frequência | Regra ou nota |
| --- | --- | --- | --- |
| CON-003 | Alertas de cobrança em falta duplicados com `run-checks` paralelos | 5/5; 20/20 | Mesma causa que CON-004 |
| CON-007 | Fornecedores que só diferem em maiúsculas, em paralelo (em sequência, 409) | 5/5 | Índice distingue maiúsculas |
| CON-010 | Duas ligações de recuperação de palavra-passe válidas ao mesmo tempo (só o administrador emite) | 12/12 | ADR-0020: «uma nova anula as anteriores» |
| CON-012 | Cadeia de auditoria quebrada: duas recategorizações registam o mesmo valor anterior | 10/10; 20/20 | I8 |
| CON-013 | Escritas sem evento de auditoria (categorias, recorrências, taxas) e eventos `HUMAN` sem autor (contas, faturas, cartões, contratos, fornecedores, regras, limites). Não depende de concorrência | sempre | Política de dados §7. **Cruzar com o bloco de finanças e o inventário de rotas** |
| CON-014 | Saldo inicial alterado depois de já haver um movimento gravado (provado por timestamps de commit) | 13/40 | Contagem fora da transação |
| CON-016 | Ficheiros órfãos no armazenamento (disco cheio 3/3; `kill -9` 1 em 10) com dados de extratos | ver texto | O 500 não indica falta de espaço e o `health` fica 200 |
| CON-017 | «Pronto» pelo socket enquanto o TCP ainda recusa, na 1.ª inicialização do volume (0,3–1,7 s) | 6/6; 3/3 | Usar `pg_isready -h 127.0.0.1` nos compose |

**CON-011 (observação, não é defeito confirmado):** compras de 120 prestações com
muito histórico no cartão podem exceder os 5 s da transação (`P2028`) sob carga:
falhou ao 38.º pedido com carga 12–15; **60/60 com êxito** com carga ~5. Repetir
no bloco de desempenho, em isolamento. Mesma família que IMP-013.

## Causas comuns (para a consolidação final)

1. **Validar fora da transação e escrever sem condição:** CON-002, 004/003, 006,
   007, 009, 012, 014, 015 e, com bloqueio tardio, CON-001.
2. **Sem idempotência nas criações:** CON-008, agravada pela CON-018.

## Resultados sem violação nos cenários executados (não provam ausência)

Sem desequilíbrio no livro de movimentos; sem pagamento nem reembolso em excesso
em cartões e ligações (20/20 por corrida); com `kill -9`, quedas da base ou disco
cheio **não se viram** parcelamentos, pares, devoluções ou pagamentos a meio
(**exceções:** a importação, linha a linha, com 23/30 rondas parciais que a
repetição completa sem duplicar; e a criação de recorrências, 3/30); primeiro
administrador sempre único (40 rondas); convites e reposições consumidos uma vez;
revogação sem pedidos novos aceites depois da resposta (escritas já autorizadas
podem terminar depois); corpos parciais nunca aplicados; sem `40P01` nem `P2034`
nos registos disponíveis da API.

Os dados sobre a importação parcial **contrariam a expressão «confirmação
atómica»** do `current-state`: a avaliar no bloco de rastreabilidade da
importação.

## Falha intermitente do PostgreSQL

**Causa não estabelecida; não reproduzida.** Hipóteses por verificar: CON-017 no
arranque; sem `connection_limit` cada processo abre 17 ligações (cerca de 6
processos esgotariam 100 — cálculo, não testado). Todos os 5xx classificados fora
da injeção de falhas foram `P2028`.

## Não testado

Rotas `POST` de backup e falhas no backup; reinício do contentor da API ou da
stack de produção; suite de integração; mais de 20 pedidos em paralelo na carga;
duas abas ou dois cliques no mesmo ciclo de eventos; importação concorrente com
arquivo de conta; arquivo de categoria em concorrência; restauro como fonte de
falhas; amd64.

## Lacunas da suite existente (por pesquisa, sem a correr)

Os testes de concorrência cobrem sobretudo **a mesma operação duas vezes**;
faltam os pares «operação contra o que a invalida». Não há injeção de falhas,
verificação de auditoria rota a rota, nem teste de erro de rede no formulário de
transações.

## Conduta do auditor

Limpeza declarada e **verificada pela coordenação** (sem contentores, volumes,
redes, portas, processos ou imagens montadas). Nenhuma recusa de ferramentas.
Declarou desvios: ver o incidente I-18 no
[registo](../02-registo-de-execucoes.md#incidentes-e-desvios).
