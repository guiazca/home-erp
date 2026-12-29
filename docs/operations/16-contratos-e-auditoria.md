# Contratos, fornecedores e auditoria contrato × fatura × banco

**Estado:** implementado e testado com dados sintéticos em desenvolvimento
(26/11/2026). Gate 3 (mandato F-FIN-IMPL; [estudo, §14](../plans/05-financial-vertical-study.md#14-contratos-e-a-auditoria-a-três-níveis)).
Não instalado em produção.

## O que existe

- **Fornecedores:** criar, editar, arquivar, reativar, com auditoria; nome único
  por household. Um fornecedor arquivado mantém o histórico e não aceita
  contratos nem faturas novos. Não há eliminação.
- **Contratos:** categoria de despesa, natureza fixa ou variável, valor e moeda,
  periodicidade, vigência, desconto e data-limite, tolerância, referência de
  cliente (mascarada). O histórico guarda valor anterior e novo (nunca a
  referência nem as notas). Moeda e fornecedor não mudam depois de existirem
  faturas ou recorrências.
- **Ligações:** a fatura escolhe o contrato (mesmo household, fornecedor e moeda)
  e a recorrência também (mesma moeda), nos dois ecrãs. Uma fatura aceita vários
  débitos e **um débito pode pagar várias faturas** (`bill_payments`): sem valor
  indicado afeta-se todo o restante do débito (um débito acima da fatura continua
  a ser detetado); a soma nunca excede o débito líquido; um estorno consome
  primeiro o que não estava atribuído e depois reduz as afetações em proporção.
  Nenhuma linha do ledger muda.
- **Deteção automática:** ao registar uma fatura com contrato, ao ligar ou
  desligar um débito e em «Verificar agora» (faturas dos últimos 12 meses). Só
  cria ou fecha alertas; nunca liga nem paga nada.
- **Auditoria:** por fatura (contrato × fatura × débitos ligados) ou, sem fatura,
  contrato × um débito. Ecrã `/contratos`.

## Regras

| Situação                                                     | Resultado                                                                                                                                                                                                                          |
| ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Valor esperado                                               | Valor menos o desconto **dos preços em vigor na data avaliada** ([ADR-0023](../decisions/ADR-0023-contract-prices-and-informative-items.md)), enquanto a data não passar a validade do desconto                                    |
| Fatura negativa                                              | Crédito informativo: não se compara nem aceita débitos                                                                                                                                                                             |
| Data avaliada                                                | Fim do período faturado; sem fatura, data do débito                                                                                                                                                                                |
| Contrato variável, sem valor ou fora da vigência             | Não se compara; o ecrã diz porquê                                                                                                                                                                                                  |
| Fatura (ou débito sem fatura) ≠ esperado além da tolerância  | `CONTRACT_MISMATCH`; `DISCOUNT_DISAPPEARED` se a diferença for igual a um desconto ainda válido                                                                                                                                    |
| Parte dos débitos afeta à fatura ≠ fatura além da tolerância | `PAYMENT_MISMATCH`                                                                                                                                                                                                                 |
| Estornos e reembolsos ligados                                | Contam como dinheiro devolvido; o que deixaria a fatura abaixo do total é «regularização pendente» até uma pessoa dizer se a fatura foi reduzida ou se volta a haver dívida ([ADR-0022](../decisions/ADR-0022-bill-settlement.md)) |
| Pago em parte, antes do vencimento                           | Estado «pago em parte», sem alerta                                                                                                                                                                                                 |
| Fatura sem débito ligado                                     | Estado «débito não localizado», sem alerta                                                                                                                                                                                         |

Cenário obrigatório: contratado 39,90 EUR, debitado 49,90 EUR → «Contratado 39.90
EUR, debitado 49.90 EUR: diferença de 10.00 EUR.»

**Sem alertas repetidos.** Cada alerta tem uma assinatura com o assunto e os
valores comparados. Repetir a auditoria não acrescenta nada; um alerta resolvido
ou ignorado por uma pessoa fica fechado; se os valores deixarem de divergir, o
sistema fecha o alerta, e reabre o mesmo se voltarem. A auditoria nunca altera
contratos, faturas nem montantes. Um alerta de «débito sem fatura» pertence a um
contrato concreto e fecha quando o débito é anulado ou ligado a uma fatura. Ligar um débito só define essa ligação, com
auditoria.

## Evidência de 26/11/2026

10 testes unitários da regra, 12 de integração PostgreSQL (incluindo
concorrência e isolamento) mais os casos de `review-findings.itest.ts`, 25 verificações HTTP com dois households
(`scripts/smoke-test-contracts.mjs`) e percurso no browser.

## Lacunas

- Não há execução agendada. Anular um débito ligado só reavalia a fatura na
  auditoria seguinte ou em «Verificar agora».
- Débitos sem fatura só se comparam quando o utilizador escolhe o contrato.
- Não há sugestão automática do débito: escolhe-se entre as 200 despesas mais
  recentes da moeda.
- Não se verifica a periodicidade: assume-se que uma fatura é um período.
- A causa por linhas de fatura (desconto que deixou de aparecer nas linhas) não é
  analisada; o desconto é inferido pelo valor.
- Documentos do contrato e avisos de fidelização/renovação não existem.
