# Calendário financeiro

**Estado:** implementado e testado com dados sintéticos em desenvolvimento
(26/11/2026), extensão limitada E2. Não instalado em produção. Desenho:
[11](../plans/11-calendario-financeiro-desenho.md).

## O que existe

Ecrã `/calendario`: vista mensal (lista de dias em telemóvel), «Por resolver»
(atrasados e próximos 60 dias), totais **por pagar** por moeda, filtros por
pessoa, tipo, estado e moeda, detalhe com ligação à origem, e eventos manuais
(únicos ou repetidos, incluindo obrigações fiscais escritas pelo utilizador).

API `GET /calendar?from&to` (máximo 400 dias), `POST /calendar/events`
(com `idempotencyKey`), `GET|PATCH /calendar/events/:id`,
`PUT /calendar/events/:id/occurrences/:data`.

| Origem                    | Evento                                                                                                                                                                                                                                                                                                                                                                       | Pessoa usada no filtro                 |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| Fatura de cartão          | vencimento; **previsto** enquanto o ciclo está aberto                                                                                                                                                                                                                                                                                                                        | titular do cartão                      |
| Fecho de cartão           | informativo                                                                                                                                                                                                                                                                                                                                                                  | titular do cartão                      |
| Parcela                   | detalhe; **não soma** se está numa fatura                                                                                                                                                                                                                                                                                                                                    | titular do cartão                      |
| Fatura de serviço         | pago só por débitos ligados; `bills.isPaid` não é usado                                                                                                                                                                                                                                                                                                                      | responsável, senão titular do contrato |
| Recorrência               | datas futuras calculadas sem gravar, só em períodos que ainda não têm cobrança; cada fatura de um contrato substitui **uma** cobrança prevista, a mais próxima (± tolerância, mínimo 10 dias), com a mesma escolha em qualquer intervalo consultado, no orçamento e nos avisos. Só fica paga quando é **ligada** ao movimento que a pagou, o que se faz no detalhe do evento | responsável, senão titular da conta    |
| Contrato                  | fim, fim de fidelização e fim de desconto (informativos); prazo de pré-aviso, contado a partir do fim da fidelização ou, sem ela, do fim do contrato (informativo, só com dias de pré-aviso definidos)                                                                                                                                                                       | responsável, senão titular             |
| Carregamento de benefício | só com dia **e** valor definidos pelo utilizador; «recebido» só com carregamento confirmado                                                                                                                                                                                                                                                                                  | titular do cartão                      |
| Manual                    | previsto, ou confirmado se o valor não for estimativa                                                                                                                                                                                                                                                                                                                        | a indicada                             |

Garantias: os eventos derivados **não são guardados**, por isso mudar a origem
atualiza o calendário sem duplicados; ler não escreve nada; o tempo nunca paga;
«hoje» é a data no fuso do household; marcar um evento manual não cria despesa;
moedas nunca se somam; nada de datas ou valores inventados.

Linhas pagas, canceladas ou informativas **não contam no total a pagar**: têm
`countsInTotal` falso, e uma linha cancelada tem `outstanding` a zero. Duas
ocorrências podem partilhar a mesma data e contam ambas; uma ocorrência vencida
mantém-se até ser liquidada ou cancelada ([ADR-0033](../decisions/ADR-0033-decisoes-auditoria-cartoes-calendario.md)).

## Evidência

6 testes unitários de datas e estados (31/01, anos bissextos, passagem de ano),
13 de integração PostgreSQL (critérios 1–5, 7 e 8 do desenho; o 6 nos unitários;
o 9 não se aplica: não há interruptor de módulo), 23 verificações HTTP.

## Cobranças por período (28/11/2026, REM-002)

- Uma recorrência tem **no máximo uma cobrança por período**: o mês civil nas
  mensais e superiores; nas semanais e quinzenais, a data a menos de 4 ou 7 dias.
  Uma paga ou descartada não volta a aparecer.
- **Pausar** preserva o que venceu até hoje, inclusive, e retira o que está por
  vencer. O preservado continua no calendário e no comprometido, sem avisos novos
  enquanto a pausa durar. **Reativar** não cria os meses da pausa.
- **Mudar o dia** substitui o que está por vencer. Se o dia novo já passou no mês
  corrente, esse mês mantém a data antiga.
- Depois de uma paragem longa, os períodos em falta desde a última cobrança são
  gerados (até 520).
- Ordem dos bloqueios:
  [ADR-0027](../decisions/ADR-0027-recurring-lock-order.md). A unicidade por
  período é garantida pela aplicação, não pela base.

## Lacunas

- Eventos manuais, contratos e faturas são visíveis a todos os membros do agregado. O
  proprietário decidiu a visibilidade global (23/12/2026, [ADR-0050](../decisions/ADR-0050-visibilidade-global-do-agregado.md)).
- A identidade estável de um evento manual é o `eventId`. O `id` do item no
  calendário inclui a data nominal da ocorrência (`manual:<eventId>:<data>`), por
  isso mudar a data de um evento pontual muda esse `id`, mas não cria um evento
  novo. Mudar o contrato para um `id` só por evento fica por decidir.
- Sem notificações push nem email. Os prazos a cumprir aparecem na Inbox
  («Prazos a cumprir»), calculados a cada leitura: não são guardados, por isso
  não se repetem nem ficam obsoletos. Não há adiar nem dispensar: um prazo sai
  quando é pago, cancelado, ou quando passam 90 dias do vencimento.
- O critério «desligar o módulo» do Gate 6 não foi implementado.
- Uma recorrência criada com data de início no passado não gera as cobranças dos
  períodos anteriores nem as assinala como em falta. É decisão, não lacuna
  ([ADR-0033](../decisions/ADR-0033-decisoes-auditoria-cartoes-calendario.md), decisão 1).
- Mudar o dia para um já passado e depois pausar e reativar, ou reativar depois
  do vencimento, pode deixar o mês corrente sem cobrança (por decidir).
- Cobranças afetadas por defeitos anteriores à REM-002 não são reparadas.
- Uma cobrança vencida sem fatura sai do comprometido do orçamento quando passa a
  «em falta», embora o calendário a mostre por pagar.
- Um evento repetido com datas já marcadas não muda de calendário: termina-se e
  cria-se outro. Não há exportação nem integração com calendários externos.
- A ligação de uma cobrança ao pagamento é manual: sem ela, uma recorrência paga
  aparece vencida. Só as cobranças já geradas (as próximas seis à data de criação
  ou de geração) se podem ligar; datas apenas calculadas não.
- Uma cobrança substituída por uma fatura de outra pessoa não aparece no filtro
  pela pessoa da recorrência.
- O estado vencido de recorrências usa a data nominal; a tolerância só afeta o
  aviso «cobrança em falta» da Inbox.

## Obrigações fiscais anuais (23/12/2026, #533)

- Catálogo de referência por país (Brasil e Portugal) em
  `apps/api/src/modules/finance/calendar/fiscal-catalogue.ts`, servido por `GET /calendar/fiscal-catalogue`.
  Inclui IRPF, IPVA e IPTU (Brasil), e IRS, IMI e IUC (Portugal). Não tem valores nem regras de cálculo.
- O utilizador escolhe o país e ativa a obrigação. A ativação cria um evento manual do tipo
  imposto (`TAX`) com a data proposta, que pode alterar antes de a guardar e depois no evento.
- A data proposta é aproximada: é o mês verificado (dia 1), e não há mês quando a fonte não o
  confirma. Cada entrada diz o que falta confirmar e a data em que foi comparada com a fonte.
- Não há ligação a APIs externas. IPVA e IPTU variam por estado e município, por isso o
  utilizador confirma a data.
- Depende do calendário fiscal oficial de cada ano; enquanto não estiver publicado, a
  entrada diz isso.

## Alterações de 19/12/2026

- Prazos a cumprir (C5, issue #28): `GET /calendar/alerts?days=` (por omissão 7,
  máximo 60) lista dinheiro por pagar em atraso ou com vencimento dentro do
  prazo, na Inbox. Só saídas que contam no total; não inclui pagamentos por
  benefício nem linhas informativas. A antecedência de 7 dias é uma escolha do
  produto, não um prazo legal.

- Contratos: o formulário permite indicar fim da fidelização, prazo de pré-aviso
  (dias) e renovação automática, já aceites pela API. O prazo de pré-aviso aparece
  no calendário como evento informativo, com a data de referência indicada no
  detalhe ([plano 20](../plans/20-fidelizacao-e-prazos-de-contratos.md), fase F1–F2).
  Atalhos de fidelização de 6, 12 e 24 meses (a partir do início; termina no dia
  anterior ao mesmo dia n meses depois) e ligação ao documento: link http ou https
  guardado no contrato, com «Abrir contrato» na lista. O ficheiro não é copiado;
  caminhos locais e esquemas como `javascript:` são recusados.

## Alterações de 26/11/2026

- O dashboard lista os mesmos compromissos que o calendário
  ([ADR-0024](../decisions/ADR-0024-commitments-fees-and-provenance.md)).
- Uma fatura de serviço negativa é um crédito informativo; uma cobrança
  descartada aparece como cancelada, com o motivo
  ([ADR-0023](../decisions/ADR-0023-contract-prices-and-informative-items.md)).
