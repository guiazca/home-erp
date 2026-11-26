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

| Origem | Evento | Pessoa usada no filtro |
| --- | --- | --- |
| Fatura de cartão | vencimento; **previsto** enquanto o ciclo está aberto | titular do cartão |
| Fecho de cartão | informativo | titular do cartão |
| Parcela | detalhe; **não soma** se está numa fatura | titular do cartão |
| Fatura de serviço | pago só por débitos ligados; `bills.isPaid` não é usado | responsável, senão titular do contrato |
| Recorrência | datas futuras calculadas sem gravar; cada fatura de um contrato substitui **uma** cobrança prevista, a mais próxima (± tolerância, mínimo 10 dias). Só fica paga quando é **ligada** ao movimento que a pagou, o que se faz no detalhe do evento | responsável, senão titular da conta |
| Contrato | fim, fim de fidelização e fim de desconto (informativos) | responsável, senão titular |
| Carregamento de benefício | só com dia **e** valor definidos pelo utilizador; «recebido» só com carregamento confirmado | titular do cartão |
| Manual | previsto, ou confirmado se o valor não for estimativa | a indicada |

Garantias: os eventos derivados **não são guardados**, por isso mudar a origem
atualiza o calendário sem duplicados; ler não escreve nada; o tempo nunca paga;
«hoje» é a data no fuso do household; marcar um evento manual não cria despesa;
moedas nunca se somam; nada de datas ou valores inventados.

## Evidência

6 testes unitários de datas e estados (31/01, anos bissextos, passagem de ano),
13 de integração PostgreSQL (critérios 1–5, 7 e 8 do desenho; o 6 nos unitários;
o 9 não se aplica: não há interruptor de módulo), 23 verificações HTTP.

## Lacunas

- Sem alertas nem notificações (C5 e Gate 6).
- O critério «desligar o módulo» do Gate 6 não foi implementado.
- Um evento repetido com datas já marcadas não muda de calendário: termina-se e
  cria-se outro. Não há exportação nem integração com calendários externos.
- A ligação de uma cobrança ao pagamento é manual: sem ela, uma recorrência paga
  aparece vencida. Só as cobranças já geradas (as próximas seis à data de criação
  ou de geração) se podem ligar; datas apenas calculadas não.
- Uma cobrança substituída por uma fatura de outra pessoa não aparece no filtro
  pela pessoa da recorrência.
- O estado vencido de recorrências usa a data nominal; a tolerância só afeta o
  aviso «cobrança em falta» da Inbox.

## Alterações de 26/11/2026

- O dashboard lista os mesmos compromissos que o calendário
  ([ADR-0024](../decisions/ADR-0024-commitments-fees-and-provenance.md)).
- Uma fatura de serviço negativa é um crédito informativo; uma cobrança
  descartada aparece como cancelada, com o motivo
  ([ADR-0023](../decisions/ADR-0023-contract-prices-and-informative-items.md)).
