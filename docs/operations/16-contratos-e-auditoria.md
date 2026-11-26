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
- **Ligações:** a fatura escolhe o contrato (mesmo household, fornecedor e moeda).
  A API de recorrências aceita `contractId` (mesma moeda); o ecrã de
  recorrências ainda não o mostra. Uma fatura aceita vários débitos.
- **Auditoria:** por fatura (contrato × fatura × débitos ligados) ou, sem fatura,
  contrato × um débito. Ecrã `/contratos`.

## Regras

| Situação | Resultado |
| --- | --- |
| Valor esperado | `contractedAmount` menos o desconto, enquanto a data não passar `promoEndsOn` (sem data: sempre) |
| Data avaliada | Fim do período faturado; sem fatura, data do débito |
| Contrato variável, sem valor ou fora da vigência | Não se compara; o ecrã diz porquê |
| Fatura (ou débito sem fatura) ≠ esperado além da tolerância | `CONTRACT_MISMATCH`; `DISCOUNT_DISAPPEARED` se a diferença for igual a um desconto ainda válido |
| Débitos ≠ fatura além da tolerância | `PAYMENT_MISMATCH` |
| Débito com estornos ligados (cartão alimentação) | Conta o valor líquido |
| Pago em parte, antes do vencimento | Estado «pago em parte», sem alerta |
| Fatura sem débito ligado | Estado «débito não localizado», sem alerta |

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

- A auditoria é pedida pelo utilizador; não corre sozinha. Anular um débito
  ligado a uma fatura não reavalia a fatura até nova auditoria.
- Corrida estreita não protegida: mudar a moeda ou o fornecedor de um contrato
  no mesmo instante em que se regista a sua primeira fatura.
- Um débito que paga várias faturas (agregado) não é suportado.
- Não há sugestão automática do débito: escolhe-se entre as 200 despesas mais
  recentes da moeda.
- Não se verifica a periodicidade: assume-se que uma fatura é um período.
- A causa por linhas de fatura (desconto que deixou de aparecer nas linhas) não é
  analisada; o desconto é inferido pelo valor.
- Documentos do contrato e avisos de fidelização/renovação não existem.
