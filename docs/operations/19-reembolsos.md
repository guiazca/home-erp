# Reembolsos

**Estado:** implementado e testado com dados sintéticos em desenvolvimento
(26/11/2026) e integrado na `main`. Não está em nenhuma release nem instalação.
Decisão: [ADR-0019](../decisions/ADR-0019-refund-links.md). Regras e cenários:
[10](../plans/10-reembolsos-desenho.md).

## Como se usa

1. Em **Transações**, numa receita, escolher **Reembolso…**.
2. **Identificar como reembolso** pede sugestões de despesas na mesma moeda. Há
   pesquisa pela descrição.
3. Escrever quanto desse dinheiro reembolsa cada despesa. Os campos começam
   vazios; **Preencher elegível** copia o valor que a API devolve. Numa compra
   parcelada, há um botão para preencher todas as prestações.
4. **Associar** grava tudo ou nada.

Uma ligação desfaz-se no mesmo painel, com motivo obrigatório, e fica no
histórico. Numa despesa com reembolsos, ativos ou desfeitos, **Ver reembolsos** mostra bruto,
estornos, reembolsos e líquido.

## Onde aparece

| Sítio                                                       | O que mostra                                                                                                                                   |
| ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Relatório mensal e anual, CSV anual                         | Receita sem a parte ligada; despesas brutas, reembolsos e líquidas, no total e por categoria                                                   |
| Dashboard                                                   | Receita e despesa líquidas; bruto e reembolsos quando existem; maiores categorias pelo líquido (as que ficam a zero ou negativas não aparecem) |
| Orçamentos                                                  | O limite é avaliado pelo líquido; mostram bruto e reembolsado                                                                                  |
| Contas, saldos, faturas de cartão, exportação de movimentos | Sem alteração                                                                                                                                  |

## Proteções

| Ação                                  | Com ligações ativas                                     |
| ------------------------------------- | ------------------------------------------------------- |
| Anular a despesa                      | Recusada: desfazer primeiro                             |
| Anular o crédito                      | Desfaz as ligações, com motivo «Crédito anulado: …»     |
| Emparelhar como transferência         | Não é sugerido e é recusado                             |
| Estornar compra de cartão alimentação | Estornos + reembolsos nunca passam o bruto              |
| Mudar a categoria da despesa          | Permitido; o reembolso passa a contar na categoria nova |

## Evidência de 26/11/2026

| Verificação                      | Resultado                                                                                                                           |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Testes unitários                 | **422** API (8 da regra pura), **77** web, **88** backup-agent                                                                      |
| Integração PostgreSQL            | **195**, 0 `todo`, 3 execuções seguidas; 35 são de reembolsos (os 17 cenários antes pendentes, com o R4 alterado, e os novos)       |
| Concorrência                     | 9 testes, repetidos em várias rondas. **Sem o `FOR UPDATE`, 7 testes falham** (verificado e reposto)                                |
| Smoke HTTP e auditoria funcional | 16 conjuntos, 644 verificações (45 de reembolsos, com dois households e 8 pedidos iguais em simultâneo), 0 falhas e 0 respostas 5xx |
| Browser                          | **37/37**; ligar, recusar excesso, repartir e desfazer pela interface; painel a 1280 e 390 px                                       |
| Esquema                          | Migrations aplicam desde base vazia; sem desvio face ao `schema.prisma`                                                             |

| Atualização desde a 0.3.0, backup, restauro e rollback | **70/70**; uma ligação ativa e uma desfeita sobreviveram ao backup e ao restauro, e o rollback removeu a tabela, repondo os dados anteriores ([18](18-atualizacao-e-rollback.md)) |
| Backup e restauro | **136/136** em arm64 e em `linux/amd64` emulado |
| `linux/amd64` | Smoke de reembolsos (45) através do nginx |

**Não executado:** leitor de ecrã; hardware amd64 ou Debian 13; qualquer
instalação real. A base de desenvolvimento anterior foi apagada na limpeza do
Docker, por isso não há comparação antes e depois sobre ela; essa comparação é a
do ensaio de atualização. A integridade «os originais não mudam» está também em
integração (H3 e H4) e no smoke HTTP.

## Limites

- **Faturas de cartão:** a ligação de reembolso não altera faturas. Quando uma
  devolução reduz uma fatura, está em [22](22-correcoes-problemas-conhecidos.md);
  os casos por decidir, em [21](21-duvidas-em-aberto.md).
- Só se ligam entradas registadas como **receita**. Uma entrada registada de outra
  forma (transferência, carregamento) não se identifica como reembolso.
- Não há reembolsos entre moedas diferentes.
- Uma devolução anterior à compra não se pode ligar (C10,
  [ADR-0019](../decisions/ADR-0019-refund-links.md)).
- Não há sugestões na Inbox (decisão 4A).
- Auditoria de contratos e faturas de serviço: consideram os reembolsos; o que
  deixaria uma fatura abaixo do total fica por regularizar até uma pessoa decidir
  ([ADR-0022](../decisions/ADR-0022-bill-settlement.md)).
- Nas vistas em moeda base, o número de «movimentos» convertidos conta cada
  parte ligada em separado.
