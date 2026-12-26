# Integridade financeira e de obrigações

Vale para dinheiro e para qualquer **registo que represente uma obrigação ou um
facto**: uma cobrança, um prazo, um pagamento, um estado «tratado».

## Ocorrências geradas: o que acontece quando a regra muda
QA-001: DOM-001, DOM-002, DOM-003, DOM-005, DOM-004, DOM-015, UI-019.
Pausar, editar ou regenerar apagou, ressuscitou ou esqueceu obrigações.
- **Prevenir:** identificar cada ocorrência pelo **período**; o que foi liquidado ou descartado não reaparece nem se apaga; **por decidir (D10):** se uma ocorrência vencida e por pagar é um registo que nunca se apaga e, portanto, se só se regenera o futuro (a recomendação da QA é sim); todas as vistas (orçamento, calendário, alertas) usam a mesma regra de «já está tratado».
- **Detetar:** pausar e retomar; mudar o dia para trás e para a frente; parar muito tempo e voltar; alterar com retroativos; confirmar que alertas antigos fecham.
- **Rever:** `deleteMany` ou regeneração sem condição por período e estado; duas vistas que calculam «pendente» de formas diferentes.

## Ações destrutivas: o que se perde e o que se recupera
QA-001: UI-019.
- **Prevenir:** identificar o que cada ação destrói e o que a anulação repõe, e levá-lo ao proprietário. **Por decidir (D11):** confirmação que diga o que se perde (recomendação da QA), reposição dos originais (funcionalidade, em congelamento) ou outra.
- **Detetar:** fazer e desfazer; verificar o que fica visível e recuperável depois, e se o ecrã o tinha dito.
- **Rever:** um clique que cancela ou substitui registos; assinalar o que se perde. A solução exigida é **por decidir (D11)**.

## Uma linha auxiliar não é o valor principal
QA-001: FIN-001, FIN-002, FIN-003, FIN-009, DOM-012, DOM-013.
A tarifa contou como capital; o destino perdeu-se por se identificar pelo nome; entradas contraditórias foram aceites; um tipo de conta misturou-se noutro total.
- **Prevenir:** classificar cada parcela pelo seu tipo; identificar por **id**, nunca pelo nome; recusar combinações incoerentes na fronteira; cada total diz o que inclui e o que exclui.
- **Detetar:** cenário com parcela acessória; dois registos com o mesmo nome; verificar **cada parcela**, não só a soma (o total certo escondeu o erro).
- **Rever:** somas sobre todas as linhas sem filtrar o tipo; junções por texto; campos opcionais que se contradizem.

## Números derivados explicam a sua causa
QA-001: DOM-007, DOM-008, DOM-014.
- **Prevenir:** comparar só o comparável (o mesmo contrato); não apresentar como explicado o que os dados não explicam (**por decidir, DE-13:** o que mostrar quando faltam dados); um estado que depende do tempo calcula-se na leitura ou é reavaliado.
- **Detetar:** dados em falta, itens pontuais, avanço do relógio, ordem diferente das mesmas operações.
- **Rever:** resíduo sempre perto de zero por construção; estado gravado que o tempo invalida.

## Um pagamento que repete um movimento já importado
QA-001: FIN-016.
Uma saída do extrato, importada como despesa, e o pagamento de fatura que a paga são o mesmo dinheiro. Registados em caminhos separados, pagam-no duas vezes e contam-no como gasto a somar às compras.
- **Prevenir:** qualquer caminho que grave uma saída de conta procura antes as despesas da mesma conta, valor e janela; o servidor recusa sem uma decisão explícita da pessoa (associar, que cancela a despesa com motivo e liga a linha importada, ou declarar outro movimento, auditado). Nunca automático.
- **Detetar:** importar a saída e depois registar o pagamento; e o inverso. Conferir a conta, o gasto e a fatura, não só o total de uma das pernas.
- **Rever:** um `INSERT` de saída numa conta sem leitura prévia das saídas da mesma conta; um alerta só na interface, sem recusa no servidor.

## Saldo de hoje e saldo previsto são números diferentes
QA-001: FIN-017, FIN-018.
Movimentos com data futura entravam no saldo da conta e no total do painel. Uma fatura de serviço sem contrato não tinha caminho para ficar paga e ficava «Vencido» para sempre.
- **Prevenir:** o saldo que o ecrã chama «atual» soma só movimentos até à data civil da casa (`householdToday`); o previsto é um campo à parte e só aparece quando difere. Uma fatura paga, com ou sem contrato, liga-se a um pagamento auditado e não se apaga.
- **Detetar:** conta com movimentos futuros, cancelados e em moeda estrangeira; fatura sem contrato paga por um débito já existente e pelo calendário, que deixa de a mostrar como em dívida.
- **Rever:** soma de `amount` sem filtro de data; total do painel que recalcula sem o campo atual; fatura sem contrato sem caminho de pagamento na interface.

## Rasto de quem mudou o quê
QA-001: CON-012, CON-013.
- **Prevenir:** evento na **mesma transação**, com autor e o valor anterior lido sob bloqueio; a cadeia de eventos sem saltos.
- **Detetar:** por cada rota de escrita, exigir evento e autor; duas alterações em paralelo formam uma cadeia sem saltos.
- **Rever:** escrita sem evento; evento escrito fora da transação.

## A documentação diz o que o código faz
QA-001: FIN-013.
- **Prevenir:** mudar a regra e o documento no mesmo PR.
- **Detetar:** confrontar cada afirmação com o comportamento.
- **Rever:** documento que promete outra regra.

O invariante I8 está nos
[invariantes de segurança](../../../../docs/constitution/03-security-invariants.md),
as regras de dinheiro no [AGENTS.md](../../../../AGENTS.md) e os testes
obrigatórios no
[Standard §3.2](../../../../docs/engineering/01-engineering-standard.md).
