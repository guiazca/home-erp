# 14 — Funcionalidades ausentes, incompletas e dúvidas de produto

Referência: `origin/main` em `0f8d6547`. Este documento não contém defeitos: os defeitos estão em
[15-ISSUES-BACKLOG.md](15-ISSUES-BACKLOG.md). Aqui fica o que não existe, o que existe pela metade, e
as perguntas a que só o proprietário pode responder.

## 1. Ausentes

A coluna «Importância» é a apreciação desta auditoria para um ERP doméstico, não um requisito.

| Funcionalidade | O que existe hoje | Importância |
| --- | --- | --- |
| Corrigir, anular e detetar duplicados de uma fatura de serviço | só criar | **alta** (FIN-004) |
| Anular um plano de prestações inteiro | cancelar parcela a parcela | **alta** enquanto FIN-002 existir |
| Idempotência como mecanismo de plataforma | campo opcional em alguns DTO | **alta** (FIN-002, FIN-009) |
| Ecrã de gestão de categorias (renomear, arquivar) | só criar, dentro da importação; a API aceita editar | média |
| Desemparelhar no web | a API tem a rota; o ecrã diz que não existe | média (FIN-050) |
| Acerto de saldo e saldo de abertura como movimento | os tipos existem no enum, nenhum código os cria | média |
| Correção de receitas, transferências e compras em cartão | cancelar e relançar à mão, sem ligação entre os dois | média |
| Valores antes e depois na auditoria de contas, categorias e regras | só nomes de campos | média (FIN-021) |
| Proteção do livro e da auditoria na base de dados | só na aplicação | média (FIN-005, FIN-021) |
| Liquidação parcial de uma cobrança prevista; reverter um descarte | — | baixa |
| Desligar um movimento de uma cobrança sem o anular | — | baixa |
| Encerrar uma conta | só arquivar | baixa |
| Eliminar ou fundir categorias | só arquivar | baixa |
| Eliminar lotes de importação; retenção dos ficheiros de extrato | ficam para sempre | baixa (FIN-036) |
| Evento de auditoria na exportação | — | baixa (FIN-038) |
| Permissões por operação | só «escreve» ou «só lê» | baixa, por decisão (ADR-0035) |
| Troca de household para um utilizador com duas adesões | usa sempre a mais antiga | baixa |
| Contas a receber (clientes, faturação, recebíveis) | não existe o conceito | não aplicável a uso doméstico |
| Juros, multas e descontos calculados | não existe o conceito | não aplicável; ver dúvida 1 |
| Conciliação bancária formal (saldo do extrato contra saldo do sistema) | importação com deteção de duplicados; o estado `RECONCILED` nunca é escrito | média |
| Fecho de período (impedir alterações em meses fechados) | — | baixa |
| Investimentos além do registo de carteiras e ativos | registo, só em BRL | conforme o roadmap |
| Taxa de câmbio em compras no cartão | ausente por decisão (ADR-0047) | — |
| Aviso de limite de crédito ultrapassado | limite informativo, por decisão (ADR-0033) | — |
| Fila de trabalhos e outbox | tabelas criadas, sem uso | baixa (FIN-030) |
| Métricas e alertas operacionais | logs | baixa |

## 2. Incompletas

| Funcionalidade | O que falta |
| --- | --- |
| Importação de PDF | só aceita um formato sintético; nenhum extrato bancário real deve passar (FIN-016) |
| Compra em moeda estrangeira no cartão | a API aceita e devolve o valor original; o formulário não envia os campos e o detalhe da fatura não tem ecrã (FIN-042) |
| Desemparelhamento | só entre contas bancárias (ADR-0049, fase 1); pares com cartão, reembolso, prestação ou cobrança não se desfazem |
| Validade do saldo de benefícios | informativa; os avisos usam só os cartões partilhados |
| Reavaliação de uma fatura depois de anular o débito ligado | só na conferência seguinte |
| Orçamentos | sem agregação de subcategorias, sem cópia do mês anterior, sem total entre moedas |
| Conversão cambial | só taxas de relatório introduzidas à mão; `baseAmount` não é usado (FIN-020) |
| Regras de categorização no web | criar, ativar e apagar; a API aceita editar |
| Emparelhamento no web | sem filtro de período, que a API aceita |
| Deteção de cobranças em falta | só corre quando alguém chama `POST /finance/inbox/run-checks` |
| Ferramentas MCP | três devolvem 403 (FIN-008) |

## 3. Dúvidas de produto

Nenhuma destas foi tratada como defeito. Onde a resposta muda a severidade de uma issue, está
indicado.

1. **Encargo de uma compra a prestações.** O valor financiado acima do total vai inteiro para a
   categoria da compra. O comentário do schema diz que a diferença «é encargo, não consumo». Deve ter
   categoria própria?
2. **«Realizado» da projeção.** Deve ser o dinheiro que saiu ou o valor previsto da cobrança paga?
   (FIN-012)
3. **Saldo inicial negativo num cartão alimentação.** A edição aceita, a criação recusa. Qual é a
   regra? (FIN-003; o erro 500 é defeito em qualquer dos casos)
4. **Chave de idempotência obrigatória** para todos os clientes da API? (FIN-009)
5. **Fatura de serviço.** Deve validar que a soma das linhas é igual ao total e que o vencimento não
   é anterior à emissão?
6. **Documento fiscal e extrato da mesma compra.** A aprovação deve procurar um movimento existente e
   propor a ligação? (FIN-007)
7. **Cancelar um movimento** numa conta arquivada ou numa fatura de cartão já paga: permitido hoje,
   altera o saldo da conta arquivada ou gera crédito na fatura fechada. É o pretendido?
8. **Contas arquivadas** entram em `GET /finance/accounts/totals`. Pretendido?
9. **Repetir `POST …/:id/correct`** devolve 400 em vez do resultado da primeira vez. Aceitável?
10. **`correct` recusa** despesas que alguma vez tiveram uma ligação de reembolso, mesmo já desfeita.
    Intencional?
11. **Emparelhamento entre moedas sem taxa de relatório:** qualquer par dentro de cinco dias é aceite
    por confirmação humana. Está comentado como intencional; confirma-se?
12. **Dívida do cartão na lista** inclui prestações futuras (documentado). Deve mostrar também a
    dívida até à fatura corrente?
13. **Cobrança vencida sem fatura** sai do comprometido quando passa a «em falta», embora o
    calendário a mostre por pagar. Regra pretendida?
14. **Confirmação parcial de uma importação** fecha o lote; o resto do ficheiro exige novo
    carregamento. Desejado?
15. **Papéis só de leitura** podem exportar tudo. Coerente com poderem ver tudo; confirma-se?
16. **Um `MEMBER`** cancela, corrige, arquiva e confirma importações como o `OWNER` (ADR-0035).
    Confirma-se?
17. **Gestão de membros** exige ser administrador da instância, não `OWNER` do household. Num segundo
    household criado por outra pessoa ninguém gere membros. Pretendido?
18. **Rotas de calendário, recorrências e investimentos** devem abrir-se à credencial de leitura, ou
    as ferramentas devem sair do MCP? (FIN-008)
19. **Rejeitar um documento e ignorar um alerta** devem pedir confirmação? (FIN-056)
20. **Pré-visualização das prestações** no cliente pode diferir um cêntimo do que o servidor grava.
    Aceitável?
21. **Invariante I13 e migrations no arranque.** A prática (migrations aplicadas pelo contentor ao
    arrancar, com cópia de segurança obrigatória no guia de atualização) deve passar a ser o texto do
    invariante, ou o inverso? (FIN-033)
22. **Rotas do backend sem ecrã** (lista em [09](09-FRONTEND-REVIEW.md), secção 6): intencionais?
