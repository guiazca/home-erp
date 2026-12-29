# Auditoria funcional profunda (26/11/2026)

Só em desenvolvimento, com dados inventados. Sem release nem deployment.

## Método

1. **Três revisões independentes por leitura de código**, sem alterar nada:
   dinheiro (ledger, cartões, importação, conciliação); leitura e compromissos
   (dashboard, relatórios, calendário, recorrências, contratos); plataforma
   (autenticação, backup, restauro, deploy). Apresentaram **34 achados**.
2. **Sequências aleatórias pela API real** (8 households, 120 operações cada):
   depois de cada operação, comparação de dívida dos cartões com as faturas,
   dashboard com relatório mensal e anual, orçamento, saldos, calendário e
   faturas de serviço. **Nenhuma divergência e nenhum 5xx**, antes e depois das
   correções. Não gera importações, câmbio nem cartões alimentação.
3. Os defeitos corrigidos têm regressão automática (unitária, integração
   PostgreSQL, ensaio de restauro ou componente), **exceto** os indicados como
   «sem teste próprio». Nem todos foram reproduzidos por um teste **antes** da
   correção: vários foram confirmados pela leitura do código.

## Corrigido

| Gravidade   | Defeito                                                                                                                                       | Nota                                                                                       |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Alta        | Um restauro devolvia sessões terminadas, ligações de recuperação e convites já usados                                                         | Agora todos terminam; ensaio 139/139                                                       |
| Alta        | Com mais de 24 faturas (parcelamento longo), a fatura atual desaparecia e o pagamento podia ir para uma fatura um ano à frente                |                                                                                            |
| Alta        | Extrato do banco importado e ligado antes do do cartão: o mesmo pagamento podia ser registado duas vezes                                      | Falha na proteção da C9                                                                    |
| Alta        | As cobranças de uma recorrência acabavam ao fim de seis períodos                                                                              | Reposição ao arrancar e de 6 em 6 horas                                                    |
| Alta        | Anular o pagamento de uma cobrança deixava-a presa como liquidada                                                                             |                                                                                            |
| Média-alta  | Faltava proteção CSRF (invariante I3)                                                                                                         | Verificada através do nginx. Ver aviso de atualização em [20](20-mitigacao-login-0.3.0.md) |
| Média       | O ecrã de Transações não permitia anular um movimento                                                                                         | Mensagens de erro mandavam fazê-lo                                                         |
| Média       | Importação aceitava categoria do tipo errado e podia pré-selecioná-la                                                                         |                                                                                            |
| Média       | «0,00» na coluna não usada impedia importar créditos                                                                                          |                                                                                            |
| Média       | Linha noutra moeda era importada; extrato em BRL entrava numa conta em EUR como euros                                                         | Agora recusados                                                                            |
| Média       | Backups agendados continuavam (e apagavam os antigos) com o sistema bloqueado por um restauro falhado                                         |                                                                                            |
| Média       | Um script de restauro morto era lido como «nada mudou» e desbloqueava as escritas                                                             |                                                                                            |
| Média       | `recover.sh` fazia o backup de segurança antes de bloquear as escritas e podia retirar um bloqueio anterior                                   | Sem teste próprio do bloqueio anterior                                                     |
| Média       | O CSV anual omitia o que não tinha taxa de câmbio                                                                                             | Acrescentado no fim do ficheiro                                                            |
| Média       | Pagar uma cobrança em falta não fechava o alerta                                                                                              |                                                                                            |
| Média       | Fatura de serviço a zero ou negativa ficava vencida para sempre                                                                               |                                                                                            |
| Baixa-média | Registo sem convite sem limite, e com hash antes de recusar                                                                                   |                                                                                            |
| Baixa       | Login em simultâneo com mudança de palavra-passe podia deixar viva uma sessão antiga; o token atual não mudava                                |                                                                                            |
| Baixa       | Quem só lê renomeava a pessoa da casa ao guardar preferências                                                                                 | Defeito introduzido nesse mesmo dia                                                        |
| Baixa       | Sinal negativo perdido depois do símbolo da moeda; ligação de linha importada não atómica; dois pré-visualizados do mesmo ficheiro duplicavam |                                                                                            |
| Baixa       | Mudar o dia de uma recorrência criava segunda cobrança no mesmo período                                                                       |                                                                                            |
| Baixa       | «Por resolver» escondia atrasos com mais de 60 dias; dashboard somava linhas não mostradas; filtro por pessoa incompleto                      | Sem teste próprio nos dois últimos                                                         |
| Baixa       | Os registos de erro guardavam o texto das pesquisas                                                                                           | Sem teste próprio                                                                          |

## Resolvido depois (26/11/2026, decisões C11 e D12–D17)

| Achado                                                                                                                                   | Resolução                                                                                                                                                                   |
| ---------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dashboard contava uma recorrência com a fatura paga                                                                                      | D14: mesma fonte do calendário                                                                                                                                              |
| Botão de retirar o bloqueio inalcançável                                                                                                 | **Retirado** o caminho (API e ecrã): desbloquear pelo browser um sistema possivelmente meio restaurado contraria a D12. O ecrã de manutenção diz como recuperar no servidor |
| Restauro com a base de destino em falta                                                                                                  | Tratado e ensaiado                                                                                                                                                          |
| Auditoria de investimentos sem autor                                                                                                     | Regista quem agiu                                                                                                                                                           |
| Preço de contrato retroativo; tarifas; fatura negativa; cobrança que não chega; linhas perdidas na conciliação; restauro a repor acessos | D12–D17                                                                                                                                                                     |

## Por corrigir

| Gravidade | Situação                                                                                                                                                                                                                                                                 |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Baixa     | Com o **registo público aberto**, é possível saber se um email já tem conta (a resposta difere, e criar uma conta nova também o revela). Está limitado por endereço e conta; não se resolve sem verificação por email. Manter o registo **fechado**; um restauro fecha-o |

## Não examinado

Interfaces de cartões alimentação, de edição de contas e o painel de reembolsos
(só pelos testes existentes); conversão cambial; relatório de benefícios;
categorias; comportamento do nginx além do login, do CSRF e dos limites;
vulnerabilidades das dependências; extratos bancários reais; leitor de ecrã;
hardware amd64. As revisões foram por leitura: **a ausência de um achado não
prova a ausência de defeitos.**
