# ADR-0063 — Triagem de e-mails por IA: leitura do conteúdo, notificação de importantes e nada guardado

| Campo               | Valor                                                      |
| ------------------- | ---------------------------------------------------------- |
| **Estado**          | Proposto (28/12/2026)                                      |
| **Data**            | 2026-12-28                                                 |
| **Gate**            | Fora de Gate (autorização a serviço externo, se escolhido) |
| **Aprovador**       | Proprietário (pendente)                                    |
| **Substitui**       | —                                                          |
| **Substituído por** | —                                                          |

## Contexto

A Central de e-mails (ADR-0055) só guarda metadados: remetente, assunto, datas e
contagens. Não há leitura do corpo, e o ERP não arquiva o conteúdo dos e-mails.

O proprietário quer que o sistema avise, no telemóvel, quando chega um e-mail
importante, mesmo que não seja de um remetente conhecido. Um filtro por remetente ou
por palavra-chave não chega: a importância depende do conteúdo (um prazo, um pedido de
documentos, uma cobrança). Um prazo visto tarde demais é o caso que motiva a fase.

Restrições que se aplicam:

- Dados pessoais e sensíveis (processos de imigração, saúde, finanças). O [AGENTS.md](../../AGENTS.md)
  proíbe usar dados pessoais reais em testes e exige aprovação para ligar o projeto a
  serviços externos.
- A IA não escreve em dados pessoais nem financeiros. Pode sugerir; quem decide é o
  proprietário.
- A Gmail real só fica ligada em janeiro de 2027 (ADR-0055, verificação do escopo
  `gmail.modify`). Até lá, esta fase só pode ser testada com dados fictícios.
- O sistema é self-hosted e mantido por uma única pessoa. A solução tem de caber num
  único servidor e não pode exigir infraestrutura nova sem decisão própria.

O que não se sabe ainda: a qualidade de um modelo local para triagem em português
europeu, o custo de um modelo externo por mensagem, e o volume real de e-mails por dia.

## Decisão proposta

Quando a fase 2 for iniciada, a triagem segue estas regras:

1. **Leitura do conteúdo só para classificar.** A IA recebe o corpo do e-mail e
   devolve apenas: importante sim ou não, categoria, motivo curto e, se existir, a data
   limite. Nenhuma outra informação sai do processo de triagem.
2. **Nada é guardado.** O corpo não é persistido na base de dados, nos logs, nas
   cópias de depuração nem em cache. Persistem só a classificação, o identificador da
   mensagem e a data da notificação.
3. **Sem decisão automática.** Um e-mail marcado como importante gera uma notificação
   e uma sugestão de prazo. Só vira prazo ou tarefa depois de o proprietário confirmar.
4. **Escolha do modelo com aprovação explícita.** A opção entre modelo local e modelo
   externo fica por decidir pelo proprietário (ver alternativas). Nenhuma das duas
   avança sem essa decisão.
5. **Testes sem dados reais.** A triagem é testada com um conjunto de e-mails
   fictícios, criado de propósito, e com testes de isolamento entre agregados
   (ver [AGENTS.md](../../AGENTS.md), Isolamento).
6. **Notificação sem conteúdo.** O aviso no telemóvel diz só "Há um e-mail
   importante: prazo a confirmar", com um link para o ERP. O texto do e-mail nunca vai
   para a notificação.

## Alternativas consideradas

### Alternativa A — Regras por remetente e palavra-chave

Filtros simples sobre remetente e assunto, sem IA.

Recusada como solução única: um prazo importante pode chegar de um remetente ou com
um assunto que não estão na lista. Continua válida como primeiro filtro barato, antes
da IA.

### Alternativa B — Modelo local

A triagem corre no servidor do próprio ERP. Nenhum e-mail sai de casa.

Vantagem: a privacidade é a mais forte, e não há custo por mensagem.
Desvantagem: a qualidade para português europeu é menos certa, e o modelo consome
recursos no servidor, que só se conhecem quando existir a máquina de produção
(ver [AGENTS.md](../../AGENTS.md), Fronteira de produção).
Não recusada: é a opção preferida se a qualidade for suficiente nos testes com dados
fictícios.

### Alternativa C — Modelo externo

Cada e-mail é enviado a um serviço externo para classificação.

Vantagem: qualidade de compreensão mais alta e sem gerir modelos.
Desvantagem: cada e-mail sai do servidor para terceiros, o que exige aprovação
explícita e alterar a ADR-0055 no ponto de leitura de conteúdo. Exige também um
acordo sobre retenção dos dados pelo fornecedor.
Não recusada à partida: fica como segunda opção, com as garantias do fornecedor
verificadas por escrito antes de qualquer uso.

## Consequências

### Positivas

- O proprietário deixa de depender de ler a tempo cada e-mail.
- A notificação é curta e não expõe conteúdo no ecrã bloqueado.
- A regra de não guardar o corpo mantém o ERP dentro do que a ADR-0055 já garante.

### Negativas

- A alteração à ADR-0055 é necessária se houver leitura de conteúdo. É uma mudança
  de fronteira de privacidade, não um detalhe técnico.
- Um modelo local exige avaliação com dados fictícios antes de se confiar nele.
- Um modelo externo cria dependência e custo por mensagem.
- Falsos negativos são o pior erro: um e-mail importante que não é marcado. Por isso
  a triagem nunca substitui a leitura da caixa de entrada.

### Riscos aceites

- Um e-mail importante pode passar sem aviso. Mitigação: a lista de e-mails do dia
  continua disponível no ERP, e o proprietário pode marcar manualmente.
- Um falso positivo gera uma notificação desnecessária. Aceite, porque o custo é baixo.

## Quando reconsiderar

- A taxa de falsos negativos nos e-mails fictícios de teste passa de um limite que o
  proprietário fixar antes de começar (sugestão: 0 em casos de prazo legal).
- O volume de e-mails por dia torna um modelo local inviável no servidor.
- Surgir uma exigência de retenção ou de localização de dados que um fornecedor externo
  não consiga cumprir.
- A Gmail real entrar em uso e a verificação do escopo mudar as condições de leitura.

## Funções seguintes (fora da fase 2)

Estas funções reutilizam a mesma regra: a IA sugere e o proprietário confirma.

1. **Ranking de remetentes por volume.** Mostra os remetentes com mais e-mails, com
   contagem e tamanho. Só leitura de metadados. Já previsto na limpeza (ADR-0055).
2. **Limpeza por remetente, sempre para o lixo.** A IA propõe um critério (por exemplo,
   notificações com mais de 365 dias). O ERP mostra a contagem e exige confirmação
   explícita. Nunca apaga de forma definitiva. Usa `messages.trash` com escopo
   `gmail.modify` (ADR-0055, emenda de 28/12/2026).
3. **Sugestão de cancelar subscrição.** Identifica newsletters e notificações
   repetidas. Executar o cancelamento exige aprovação do proprietário, caso a caso.
4. **Etiquetas sugeridas.** Propõe etiquetas como "Faturas", "Saúde" ou "Prazos".
   Não move nem apaga nada por si.
5. **Resumo diário.** Contagens, remetentes novos e e-mails marcados como importantes
   pela fase 2. Sem envio externo sem aprovação, conforme a escolha de modelo.

Ficam fora desta ADR: apagar de forma definitiva, responder em nome do proprietário e
enviar e-mails. Cada uma exige uma decisão própria.

## Pré-requisitos antes de implementar

1. Ter a Central de e-mails em produção com a ligação Gmail real (janeiro de 2027 ou
   antes, com as credenciais do proprietário).
2. Decidir entre modelo local e externo (Alternativas B e C).
3. Criar o conjunto de e-mails fictícios de teste, sem dados reais.
4. Fixar o limite de falsos negativos aceite.
5. Ter a PWA instalável e as notificações push configuradas, se for a via de aviso
   escolhida (ver ADR de notificações, a escrever quando chegar a altura).
