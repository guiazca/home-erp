# Congelamento funcional e preparação da 1.0.0 Stable

**Levantado pelo proprietário a 14/12/2026**, depois da 1.0.0. Este documento
fica como histórico. O trabalho autónomo segue o
[robô de issues](../operations/25-robo-de-issues.md).

**Decisão do proprietário (26/11/2026).** A ronda de decisões funcionais está
**encerrada** e o projeto está em **congelamento funcional**.

**Objetivo:** estabilidade, segurança, integridade financeira e qualidade, para
preparar a versão **1.0.0 Stable**, com **data-alvo de 31/12/2026**. É uma meta:
não aprova Gates nem autoriza uma release ou um deployment.

## O que fica suspenso

Funcionalidades novas, módulos novos e qualquer expansão de escopo. As melhorias
não essenciais ficam no backlog.

## O que se pode fazer

Corrigir defeitos e falhas de segurança, com teste de regressão; reforçar testes;
manter a documentação verdadeira; preparar a validação da 1.0.0. Se uma correção
exigir uma **regra de negócio nova** ou comportamento novo, regista-se a dúvida e
espera-se pelo proprietário.

## Interpretações aprovadas (26/11/2026)

| # | Interpretação | Referência |
| --- | --- | --- |
| 1 | Depois de um restauro prevalece o estado de acesso **mais restritivo**: um acesso reposto depois do backup, e retirado no backup, fica retirado até revisão. As palavras-passe atuais mantêm-se e o administrador não fica bloqueado | [ADR-0020](../decisions/ADR-0020-access-control.md) |
| 2 | O desbloqueio de manutenção pelo browser (botão e rota da API) foi **retirado**, não reparado; a recuperação faz-se no servidor | [Backup e restauro](../operations/09-backup-e-restauracao.md) |
| 3 | Um preço de contrato vale por omissão **a partir de hoje**; uma data passada exige confirmação e nunca é anterior à última versão | [ADR-0023](../decisions/ADR-0023-contract-prices-and-informative-items.md) |
| 4 | A deteção de duplicados é só **sugestão**: o sistema nunca liga nem descarta sozinho, e só cria outro movimento se a pessoa disser que é diferente | [ADR-0021](../decisions/ADR-0021-card-credit-and-card-lines.md) |
| 5 | Descartar uma cobrança **não se desfaz** na interface | [ADR-0023](../decisions/ADR-0023-contract-prices-and-informative-items.md) |

## Exceções autorizadas

| Data | Exceção | Âmbito | Referência |
| --- | --- | --- | --- |
| 13/12/2026 | Servidor MCP de leitura, em desenvolvimento | Só as ferramentas de leitura de contas, categorias, movimentos, receitas e despesas, cartões e faturas, orçamentos e contratos. Sem calendário, investimentos ou escrita. O congelamento global mantém-se | [ADR-0034](../decisions/ADR-0034-acesso-mcp-somente-leitura.md), [issue #65](https://github.com/guiazca/home-erp/issues/65) |

O MCP não é requisito para a 1.0.0.

## Pendente

| Item | Situação |
| --- | --- |
| **P0 de segurança em produção** | **ABERTO.** A 0.2.0 e a 0.3.0 permitem contornar o limite de login. A correção está na `main`, sem release. [Mitigação para a 0.3.0](../operations/20-mitigacao-login-0.3.0.md), a aplicar pelo proprietário; retirar esse override antes de atualizar para uma versão com a verificação CSRF. Só fecha com a mitigação aplicada ou a correção instalada, **e verificada** |
| Auditoria QA independente e profunda | **Feita (QA-001, fases 1 e 2, 27/11/2026): NO-GO**, aceite pelo proprietário. [Relatório](../reports/qa/relatorio-executivo.md). Correções e reauditoria por iniciar |
| C8 e adiantamentos de cartão | Por validar com um extrato bancário real |
| Critérios de saída da 1.0.0 | **Por aprovar** pelo proprietário; há uma [proposta da auditoria](../reports/qa/criterios-1.0.0-proposta.md). Os critérios dos [Gates](00-roadmap-gates.md) continuam a aplicar-se |

## Backlog

Não se executa durante o congelamento: a fila suspensa do
[registo diário](../operations/03-registo-diario.md#backlog-suspenso-pelo-congelamento-funcional),
os incrementos 2–5 de investimentos, a autenticação de dois fatores, os
adiantamentos de cartão, o Storybook e as issues de funcionalidades futuras.

Itens registados por decisão do proprietário (13/12/2026,
[ADR-0033](../decisions/ADR-0033-decisoes-auditoria-cartoes-calendario.md)):

- **Aviso de ultrapassagem do limite de crédito do cartão.** O limite é hoje
  informativo: não bloqueia nem avisa. O aviso fica para evolução futura, sem
  bloqueio de movimentos.

Se a auditoria QA ou o proprietário considerarem algum destes itens essencial para
a 1.0.0, a decisão de o retirar do backlog é do proprietário.
