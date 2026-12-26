# Roteiro de teste no browser — 26/12/2026

Para um agente (ou uma pessoa) percorrer a aplicação num browser. Cobre as correções da
[auditoria financeira](../../audit/financial/15-ISSUES-BACKLOG.md) e uma escolha dos defeitos
anteriores que se veem no ecrã. Os defeitos registados são 168 no
[catálogo](catalogo-de-defeitos.md), mais 60 da auditoria financeira; muitos são de base de dados,
backup ou concorrência e não se testam num browser.

## Regras

- **Só ambiente de desenvolvimento, com dados fictícios.** Nunca produção, nunca dados pessoais reais.
- Usar uma base de dados própria para este teste. A branch dos P3 tem migrations que ficam na base.
- Arranque: `pnpm setup` e `pnpm dev`; abrir <http://127.0.0.1:5173> com a conta de demonstração do
  `README.md`.
- O teste não corrige nada: regista e segue.
- Testar em duas larguras (computador e 390 px) e, na parte D, também com um utilizador só de leitura.

## Que código testar

| Parte | Onde está | O que testar |
| --- | --- | --- |
| A | `main` | P1 e P2 da auditoria |
| B | branch `fix/fin-audit-p3` (PR #695) | primeiro lote P3 |
| C | a mesma branch | restantes P3 e P4 |
| D e E | qualquer das duas | defeitos anteriores e passagem por todos os ecrãs |

Testar tudo na `fix/fin-audit-p3` cobre as quatro partes.

## A. P1 e P2 da auditoria

| # | Fazer | Deve acontecer |
| --- | --- | --- |
| FIN-001 | Importar um extrato, corrigir uma despesa importada, importar o mesmo ficheiro outra vez | A linha vem como duplicada; não nasce segunda despesa |
| FIN-002 | Registar uma compra parcelada com duplo clique em gravar | Uma só compra |
| FIN-046 | Em Recorrências, escrever um valor com vírgula e apagar aos poucos | O formulário nunca fica em branco nem rebenta |
| FIN-003 | Cartão alimentação com saldo inicial negativo e uma compra | O ecrã abre e mostra o saldo |
| FIN-004 | Registar fatura de 142,30; corrigir para 42,30; ligar o débito | Fica paga; o calendário deixa de a mostrar em atraso |
| FIN-004 | Registar a mesma fatura outra vez | Aviso de duplicado, com «registar mesmo assim» |
| FIN-004 | Anular uma fatura sem pagamentos; tentar anular uma com pagamento | A primeira fica na lista como «Anulada» e sai dos totais; a segunda é recusada com o motivo |
| FIN-006 | Importar a mesma linha com outro identificador bancário | Pede para declarar que é outro movimento |
| FIN-007 | Registar uma despesa e aprovar um documento fiscal com o mesmo valor, conta e data próxima | Avisa; «É este movimento» liga sem criar despesa |
| FIN-047/048 | Provocar uma recusa do servidor e, depois, gravar com a API parada | Mensagem clara em português nos dois casos; o formulário mantém o que foi escrito |
| FIN-049 | Gravar num ecrã e passar a Painel, Contas e Calendário | Os valores já vêm atualizados sem recarregar |
| FIN-050 | Ver o texto sobre desemparelhar em Conciliação | Não diz que a aplicação não desemparelha |

## B. Primeiro lote P3

| # | Fazer | Deve acontecer |
| --- | --- | --- |
| FIN-014 | Importar duas cobranças iguais, com o mesmo identificador, em meses diferentes | A segunda entra, com aviso de dúvida |
| FIN-018 | Arquivar uma conta de um par emparelhado e tentar desemparelhar (pela API, até haver botão) | Recusado |
| FIN-019 | Cancelar diretamente um movimento criado por emparelhamento | Recusado, com mensagem |
| FIN-024 | Criar e editar contas de vários tipos | Todos os tipos oferecidos são aceites |
| FIN-051 | Recorrência em JPY, ver a data de fim prevista | Calculada sem erro de moeda |
| FIN-052 | Pré-visualizar importação numa conta em BRL | Valores em BRL |
| FIN-053 | No Calendário, escrever o filtro de moeda letra a letra | Sem erros enquanto incompleto |
| FIN-054 | Datas em contratos, fornecedores, câmbio, benefícios, projeção | Todas no formato português; nenhuma do tipo `2026-12-26` |
| FIN-055 | Fornecedor e taxa de câmbio novos | País e moeda «De» sem valor fixo inventado |
| FIN-056 | Resolver e ignorar um alerta, rejeitar um documento, terminar uma série, pagar cartão com excesso | Pede confirmação; botões bloqueados durante o envio |
| FIN-057 | Importação de cartão alimentação, carregar duas vezes em confirmar | Não importa em dobro |
| FIN-059 | Mudar só a categoria no formulário de correção e sair | Avisa que há alterações por gravar |

## C. Restantes P3 e P4

| # | Fazer | Deve acontecer |
| --- | --- | --- |
| FIN-009 | Registar despesa, transferência e pagamento normalmente | Tudo grava; nenhum erro de chave |
| FIN-010/011 | Comparar Painel, Relatório mensal e Contas no mês em curso, com despesa em BRL e outra com data futura | Os mesmos totais e saldos |
| FIN-012 | Recorrência de 800,00 paga por 950,00; ver a projeção | «Realizado» 950,00 |
| FIN-013 | Importar um ficheiro com `1.250` em EUR | Recusado, a dizer o que corrigir |
| FIN-019 | Desemparelhar pelo ecrã | Pede confirmação e repõe os originais |
| FIN-020 | Transferência EUR→BRL com uma taxa que não bate com os valores | Recusada |
| FIN-021 | Alterar o limite de um cartão | Grava sem erro |
| FIN-022 | Criar duas categorias principais com o mesmo nome | A segunda é recusada |
| FIN-023 | Editar uma conta com IBAN sem mexer no IBAN e gravar | O IBAN não se perde nem é substituído por máscara |
| FIN-027 | Anular uma compra parcelada inteira | Pede confirmação; anula todas as parcelas |
| FIN-032 | Orçamento em EUR com três casas decimais | Recusado |
| FIN-037 | Adiar um item da caixa de entrada para uma data passada | Recusado |
| FIN-040 | Numa recorrência, mudar o valor e pausar ou retomar no mesmo pedido | A cobrança de hoje fica com o valor novo |
| FIN-042 | Ver uma fatura de cartão com pagamentos | Os pagamentos têm valor, não zero |
| FIN-043 | Fatura de serviço depois de uma de zero | Há alerta, sem percentagem |
| Categorias | Arquivar uma categoria com subcategorias ativas | Recusado |
| Eventos | Criar um evento quinzenal ou bimestral | Aceite |
| FIN-060 | Contratos, cartões de benefícios, calendário, serviços e importação: criar, editar, cancelar | Tudo como antes; o foco volta ao botão que abriu o formulário |

## D. Defeitos anteriores que se veem no ecrã

| # | Fazer | Deve acontecer |
| --- | --- | --- |
| UI-001 | Terminar sessão | Volta ao início de sessão; recuar não mostra dados |
| UI-004 | Parar a API e abrir cada ecrã | Mostra erro, nunca «não há dados» |
| UI-005 | Terminar a sessão noutro separador e usar o primeiro | Vai para o início de sessão; não ficam dados à vista |
| UI-007/008 | Mais de 100 movimentos; ligar um débito antigo a uma fatura | Há «carregar mais» e o débito antigo encontra-se |
| UI-009 | Entrar como só leitura e percorrer os ecrãs | Sem botões de escrita |
| UI-010 | Transações a 390 px e a 860 px | Os valores estão visíveis |
| UI-015 | Moeda preferida BRL num agregado EUR; criar cartão | É possível criar em BRL |
| UI-019 | Emparelhar em Conciliação | Pede confirmação |
| CON-018 | Confirmar uma importação grande e carregar duas vezes | A contagem final está certa, sem duplicados |
| IMP-001 | Importar duas compras iguais legítimas no mesmo dia | Dá para importar as duas |
| IMP-021 | Importar ficheiro de cartão alimentação com acentos | Os acentos ficam certos |
| IMP-022 | Importar com uma coluna opcional vazia | Importa; não bloqueia o ficheiro seguinte |
| FIN-004 (antigo) | Fornecedor com mais de 36 faturas | Aparecem as mais recentes e dá para ver as antigas |
| FIN-016 (antigo) | Importar a saída do banco e depois pagar a fatura do cartão | Avisa; o dinheiro não sai duas vezes |
| FIN-017 (antigo) | Receita com data futura; ver Painel e Contas | O saldo de hoje não a soma sem o dizer |
| DOM-002 | Pausar uma recorrência com cobrança vencida | A cobrança vencida não desaparece |

**Já conhecidos e adiados** (não registar como novos): UI-011 (título igual em todos os ecrãs),
UI-012 (contraste dos campos), UI-013 (foco do teclado), UI-016 (contraste dos arquivados), UI-024
(estados do calendário só pela cor), issue #129.

## E. Passagem por todos os ecrãs

Em cada um: abre sem erro na consola; criar, editar e anular o que o ecrã permitir; campo inválido
mostra mensagem; sem texto em inglês nem chaves de tradução à vista; nada cortado a 390 px.

`/`, `/atencao`, `/transacoes`, `/contas`, `/relatorio`, `/relatorio-anual`, `/conciliacao`,
`/regras`, `/cambio`, `/orcamento`, `/cartoes`, `/beneficios`, `/investimentos`,
`/acompanhamento-precos`, `/recorrencias`, `/familia`, `/calendario`, `/perfil`, `/servicos`,
`/contratos`, `/documentos`, `/importar`, `/configuracoes`, `/configuracoes/utilizadores`,
`/configuracoes/backup`.

## Relatório

Para cada falha: identificador (ou «novo»), ecrã, passos, o que se esperava, o que aconteceu,
captura de ecrã e erro da consola. No fim, a lista do que **não** foi testado. «Passou» só para o que
foi mesmo executado.
