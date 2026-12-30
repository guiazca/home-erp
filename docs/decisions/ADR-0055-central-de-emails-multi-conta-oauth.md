# ADR-0055 — Central de e-mails: várias contas por agregado, OAuth próprio por conta e leitura antes de ação

| Campo               | Valor                                                                                                                          |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| **Estado**          | Aceite (24/12/2026).                                                                                                           |
| **Data**            | 2026-12-24                                                                                                                     |
| **Gate**            | A definir: abertura de autorização a serviço externo e tratamento de dados pessoais reais. Ver «Decisões por defeito».         |
| **Aprovador**       | Proprietário, 24/12/2026, em conversa: aceite do ADR e implementação do OAuth Gmail com fornecedor simulado e dados fictícios. |
| **Substitui**       | —                                                                                                                              |
| **Substituído por** | —                                                                                                                              |

## Contexto

A Central de e-mails (issue [#4](https://github.com/guiazca/home-erp/issues/4), fechada como ideia; texto em
[docs/plans/23-ideias-backlog.md](../plans/23-ideias-backlog.md)) é uma aplicação própria, separada do Financeiro,
conforme o [ADR-0052](ADR-0052-estrutura-multi-aplicacoes.md). A chave é `mail`. As pastas `apps/api/src/modules/mail`
e `apps/web/src/modules/mail` existem em `main` só com `README.md`, sem código, rotas, tabelas ou textos.

Restrições que se aplicam, já decididas noutros documentos:

- O Home ERP é um ERP privado e self-hosted, com dados financeiros, médicos e familiares reais, mantido por uma pessoa
  ([AGENTS.md](../../AGENTS.md)).
- Cada agregado (household) isola os seus dados. Consultas a dados privados filtram por `household_id`
  ([ADR-0020](ADR-0020-access-control.md), [ADR-0018](ADR-0018-people-holders-and-invites.md)).
- Os papéis do agregado são `OWNER`, `MEMBER` e `VIEWER`, sem `ADMIN`
  ([ADR-0035](ADR-0035-papeis-do-agregado.md)). Ser `OWNER` não dá acesso à caixa de outra pessoa.
- A IA não escreve diretamente em dados pessoais ([AGENTS.md](../../AGENTS.md)).
- Tarefas em segundo plano usam a fila da plataforma, que cumpre o [ADR-0011](ADR-0011-postgres-outbox-worker.md) (ver atualização de 27/12/2026 no fim deste ficheiro). Antes de 27/12/2026 não
  implementado. Nenhuma sincronização deste módulo corre dentro de um pedido HTTP.
- Credenciais de serviços externos ficam na plataforma, não nas tabelas da aplicação (README do módulo `mail`).

O que se sabe: a caixa de correio de uma pessoa contém correspondência privada, com dados de terceiros. Um agregado
não tem direito a ler a caixa de um dos seus membros só por ser membro. Um consentimento OAuth é dado pelo titular da
conta, não pelo `OWNER`.

O que não se sabe: o modelo de verificação e de âmbito (scopes) exigido pelo fornecedor para a leitura de correio,
o custo de manutenção de um cliente OAuth próprio, e se o proprietário quer ver os e-mails de outros membros numa
vista comum. Estas questões estão nas «Decisões por defeito».

## Decisão

### 1. Uma conta por titular, ligada ao agregado

Uma **conta de e-mail** pertence a uma pessoa do agregado (o **titular**) e fica ligada ao `household_id`. Um agregado
pode ter várias contas, de titulares diferentes ou do mesmo. Exemplos da issue: Gmail pessoal, segundo Gmail, Gmail de
outra pessoa do agregado.

- O titular é o único que pode ligar, renovar e desligar a conta. O `OWNER` não o faz por ele.
- Nenhuma conta é lida nem alterada sem consentimento ativo do titular. Ver ponto 3.
- O registo da conta guarda o identificador do fornecedor, um rótulo escolhido pelo titular e o estado da ligação.
  Não guarda o conteúdo das mensagens.

### 2. Fornecedor por adaptador; Gmail primeiro, Outlook depois

O código da aplicação trabalha com uma interface interna de fornecedor de correio (listar metadados, ler mensagem,
mover para a lixeira, cancelar subscrição). Gmail é a primeira implementação. Outlook é uma segunda implementação
futura, sem alterar o núcleo. Esta interface não é um contrato público da API.

### 3. OAuth individual, consentimento explícito, desligamento total

- Cada conta tem a sua própria autorização OAuth 2.0, com o fluxo de código de autorização e PKCE. O titular
  autoriza no ecrã do fornecedor; o Home ERP não recebe palavras-passe.
- Antes de redirecionar, a interface mostra ao titular o que vai ser lido, para que serve e o que **não** vai ser feito.
- O desligamento revoga o token no fornecedor, apaga o token guardado e marca a conta como desligada. Os metadados
  já importados são apagados com a conta, salvo decisão por defeito 4.
- O token de acesso e o de atualização ficam cifrados, na plataforma, com chave fora da base de dados. Nunca aparecem
  em logs, respostas da API nem testes. Ver ponto 9.

### 4. Leitura antes de ação

A primeira fase concede **só leitura**. Mover, apagar ou cancelar subscrições são fases posteriores, cada uma com
consentimento próprio (novo âmbito OAuth, nova confirmação do titular).

Quando a ação chegar:

- Limpeza em lote só com pré-visualização e confirmação explícita do titular, que vê a conta afetada, o número de
  mensagens e o tamanho total.
- Preferência por **mover para a lixeira** do fornecedor. Apagamento definitivo fica fora de âmbito.
- Cancelamento de subscrição apenas pelo mecanismo legítimo do próprio e-mail (cabeçalho `List-Unsubscribe`, com
  pedido feito pela aplicação). Nunca seguir ligações do corpo da mensagem, que são dados não confiáveis.

### 5. Isolamento entre agregados, titulares e contas

- Toda a tabela privada tem `household_id` e `account_id`. Toda a consulta filtra por ambos.
- Por omissão, só o titular lê a caixa da sua conta. Cada conta tem uma **flag de visibilidade ao `OWNER`**
  (`owner_visible`), definida pelo titular no momento da ligação. Com a flag ativa, o `OWNER` do agregado
  pode ler e gerir essa conta (limpeza, lixeira e cancelamento de subscrições), sempre por clique do utilizador. Sem a flag, nem o `OWNER` a vê.
- A flag é uma escolha explícita e individual do titular, nunca herdada do papel. Pode ser alterada pelo titular
  a qualquer momento, e cada alteração fica registada na auditoria. Membros `MEMBER` e `VIEWER` não recebem acesso
  por esta flag.
- Esta regra é mais restrita que o [ADR-0050](ADR-0050-visibilidade-global-do-agregado.md), que torna global a
  visibilidade de contas **financeiras**. Não substitui esse ADR; aplica-se só às contas de correio.
- Uma vista unificada, quando existir, é opcional, mostra a conta de origem em cada linha e é ativada pelo titular.
- Cada seleção, estatística e ação de limpeza mostra a conta ou as contas afetadas.
- Testes negativos de isolamento são obrigatórios: outro agregado, outro membro sem partilha, `VIEWER`, e conta
  desligada.

### 6. Minimização de dados

- Guardam-se metadados necessários à organização: remetente, assunto truncado, data, tamanho, identificador do
  fornecedor, rótulos de newsletter e de anexo. Não se guardam corpos de mensagens nem anexos.
- Um anexo volumoso é identificado pelo tamanho, sem ser descarregado.
- Nenhum dado real de correio entra em testes, fixtures, seeds ou exemplos. Os testes usam contas e mensagens fictícias
  e um fornecedor simulado.

### 7. Sem IA sobre dados de correio nesta fase

Classificação automática, resumos e regras ficam fora desta decisão. Se entrarem, passam por um ADR próprio.

### 8. Integração com o Financeiro, fora de âmbito

Recibos e faturas recebidos por e-mail podem vir a alimentar o Financeiro. Essa ligação exige um ADR próprio e
consentimento específico. Este ADR não cria nenhuma dependência do Financeiro sobre a Central.

### 9. Segredos e chaves

As credenciais do cliente OAuth (identificador e segredo da aplicação no fornecedor) e a chave de cifragem dos tokens
são segredos da instância. Vivem fora do repositório, em variáveis de ambiente ou ficheiro ignorado pelo Git. Nenhum
segredo vai para o repositório, para `.env` versionado ou para exemplos. A escolha do mecanismo de cifragem é uma
decisão por defeito (ponto 1).

## Decisões por defeito (24/12/2026)

O proprietário pediu que não houvesse bloqueio. Cada ponto abaixo fica com a escolha
mais conservadora, para que a implementação possa avançar sem perguntas. O proprietário
pode alterar qualquer uma no PR, antes da aceitação deste ADR.

1. **Cifragem dos tokens.** AES-256-GCM com a biblioteca `node:crypto` da própria
   plataforma. Chave de instância fora da base de dados. Nenhuma dependência nova.
2. **Visibilidade.** Por omissão, só o titular lê a sua caixa. Flag `owner_visible`, definida
   pelo titular na ligação, permite ao `OWNER` do agregado ler e gerir essa conta. Decidido pelo
   proprietário a 24/12/2026. Continua a ser obrigatório um teste negativo de isolamento
   entre agregados, e um teste de que `MEMBER` e `VIEWER` não leem a conta com a flag ativa.
3. **Âmbito OAuth.** Só leitura de metadados, sem corpo das mensagens. A verificação
   formal do fornecedor, se for exigida, é um passo de configuração fora do código e não
   bloqueia a escrita do código.
4. **Retenção após desligamento.** Os metadados importados são apagados ao desligar a
   conta.
5. **Cliente HTTP e bibliotecas.** Novas bibliotecas são permitidas pela ordem do
   proprietário de 24/12/2026. Nenhuma é necessária nesta fase. Se for preciso um SDK
   do fornecedor, é escolhido na implementação e registado no PR desse código.
6. **Execução das sincronizações.** Só depois do outbox do ADR-0011 (cumprido pela fila da plataforma a 27/12/2026, ver atualização). Até lá, nenhuma
   sincronização corre.
7. **Contas reais.** Continuam proibidas sem ordem expressa do proprietário para cada
   ativação. Os testes usam apenas contas e mensagens fictícias.

## Alternativas consideradas

### Alternativa A — Uma única conta por agregado

Mais simples, mas contradiz o pedido de várias contas de pessoas diferentes. Recusada.

### Alternativa B — Credenciais de utilizador partilhadas ou palavra-passe da aplicação de correio

Obrigaria a guardar palavras-passe ou a usar acesso amplo. Viola o ponto 3 e a regra de não receber credenciais de
serviços externos. Recusada.

### Alternativa C — Acesso de leitura pelo `OWNER` a todas as contas por omissão

Pode ser lido como uma extensão do ADR-0050, mas cria leitura da caixa de outra pessoa sem o consentimento dela.
Não é adotada como padrão nesta redação. Continua a ser a opção A da decisão por defeito 2, se o proprietário a escolher.

### Alternativa D — Apagar mensagens diretamente, sem lixeira

Irreversível e de alto risco para correspondência privada. Recusada para a fase de ação.

### Alternativa E — Fornecedor único sem adaptador

Mais rápido de começar, mas força refactor quando Outlook chegar. Recusada.

## Consequências

### Positivas

- Cada titular controla a sua caixa e pode desligá-la a qualquer momento.
- O isolamento fica definido antes de existir código, o que facilita os testes negativos.
- Minimizar dados reduz o impacto de uma fuga e o que precisa de cifragem.

### Negativas

- O OAuth com o fornecedor exige um processo de configuração da aplicação do lado do fornecedor, fora do repositório.
  Pode haver verificação formal, com atraso fora do controlo do projeto.
- Mais código de autorização e de consentimento do que uma ligação simples a uma conta.
- A cifragem dos tokens acrescenta gestão de chave: perder a chave torna as ligações inutilizáveis.
- Sem o corpo das mensagens, algumas funcionalidades (ex.: deteção de recibos) ficam limitadas.

### Riscos aceites

- Se o fornecedor recusar o âmbito de metadados sem leitura de corpo, a fase de leitura fica bloqueada até nova
  decisão. Não há plano B de palavra-passe.
- Se uma chave de cifragem for comprometida, os tokens guardados devem ser revogados e as contas religadas. O
  procedimento deve ser escrito antes da fase de ligação.

## Quando reconsiderar

- O fornecedor deixar de aceitar o âmbito de metadados pedido, ou exigir acesso amplo.
- O proprietário decidir partilhar a caixa entre membros por omissão (decisão por defeito 2).
- Surgir a necessidade de classificação por IA ou de integração com o Financeiro (pontos 7 e 8).
- A implementação de Outlook exigir mudanças no adaptador do ponto 2.

## Emenda (26/12/2026, aceite a 27/12/2026): leitura com `gmail.readonly`

| Campo      | Valor                                                                                                                            |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------- |
| **Estado** | Aceite pelo proprietário a 27/12/2026. Substitui o âmbito só de metadados dos pontos 3 e 6, nos termos abaixo.                   |
| **Pedido** | Proprietário, 25/12/2026: opção B (tamanhos exatos de anexos, com `gmail.readonly`), em resposta a uma análise das alternativas. |

### Motivo

Com o âmbito `gmail.metadata` o Gmail não devolve os tamanhos de cada parte da mensagem. Só se conhece o tamanho total
(`sizeEstimate`), que inclui os anexos, mas não o tamanho de cada anexo. Para identificar anexos volumosos com exatidão
é preciso o âmbito `gmail.readonly`, que dá acesso ao conteúdo das mensagens. Isto contraria o ponto 6, que proíbe guardar
corpos, e o ponto 3, que fixa o âmbito só de metadados. Esta emenda trata desse conflito.

### Alteração ao ponto 3 (âmbito OAuth)

- O âmbito passa a ser `https://www.googleapis.com/auth/gmail.readonly`. Continua a não ser pedido nenhum âmbito de escrita, envio ou apagamento.
- O ecrã de consentimento que a interface mostra ao titular passa a dizer explicitamente que a aplicação **lê o conteúdo** das mensagens para calcular tamanhos, e que **não guarda** esse conteúdo.
- O âmbito é sensível para o fornecedor. A verificação e os requisitos atuais do Google devem ser confirmados antes da implementação. Se o Google recusar ou atrasar a verificação, a fase de leitura fica bloqueada e volta-se à opção A (tamanho total com `sizeEstimate`), por nova decisão do proprietário.

### Alteração ao ponto 6 (minimização)

- Continua proibido **guardar** corpos de mensagens e conteúdo de anexos. Só se guardam metadados: remetente, assunto truncado, data, tamanho total, rótulos de newsletter, número de anexos e tamanho somado dos anexos.
- O corpo é usado **só em memória**, durante o cálculo dos tamanhos, e descartado no mesmo pedido. Não é escrito em logs, em respostas da API, em erros, nem em testes.
- O corpo nunca é enviado a IA (ponto 7) e nunca é usado para seguir ligações (ponto 4).
- Os testes usam apenas mensagens fictícias, como até aqui.

### Consequências

- Positivas: anexos volumosos identificados com exatidão; a limpeza em lote pode mostrar tamanhos reais.
- Negativas: a aplicação passa a receber conteúdo de correio privado, ainda que não o guarde. Aumenta a superfície de risco e a responsabilidade de quem opera a instância. O consentimento tem de ser pedido de novo a qualquer conta ligada com o âmbito anterior (hoje nenhuma conta real está ligada).
- Risco aceite: atraso ou recusa da verificação do Google, com a opção A como plano de recuo.

### Fora desta emenda

- Ligação a contas reais, que continua a exigir ordem expressa do proprietário para cada ativação.
- Sincronização: a condição do outbox (ADR-0011) foi dada como cumprida a 27/12/2026 (ver atualização).

## Atualização (27/12/2026): condição do outbox dada como cumprida

- A fila de tarefas da plataforma (`core.jobs`, `platform/jobs/postgres-job-queue.ts`) já tem as propriedades do ADR-0011: escrita atómica com a transação de negócio, reclamação com `FOR UPDATE SKIP LOCKED`, retentativas com recuo, tarefas mortas e recuperação de tarefas órfãs. O `price-tracking` já a usa com um worker de drenagem.
- O proprietário confirmou, a 27/12/2026, que a condição do ponto 6 está cumprida com esta fila. Não foi criado um segundo outbox.
- A sincronização de correio corre como tarefa `mail.sync` nessa fila (PR #720, empilhado sobre o #719). A tarefa lê apenas a conta do agregado indicado na linha da tarefa, e o payload só tem `accountId`.
- Continua por decidir, em ADR próprio se for preciso: agendamento, adaptador Gmail e tabela de metadados. Nenhum deles foi implementado.

## Emenda (28/12/2026): escrita para mover para o lixo, com `gmail.modify`

| Campo      | Valor                                                                                                                                        |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| **Estado** | Aceite pelo proprietário a 28/12/2026 ("o escopo tem que ter escritas também"). Substitui o âmbito `gmail.readonly` da emenda de 26/12/2026. |
| **Pedido** | Proprietário, 28/12/2026: a limpeza tem de poder apagar mensagens. A decisão de 24/12/2026 fixa que a apagagem é só para o lixo.             |

### Motivo

A limpeza em lote, depois de confirmada, tem de mover mensagens para o lixo do fornecedor. Isso exige escrita, e o âmbito `gmail.readonly` não a permite.

### Alteração ao ponto 3 (âmbito OAuth)

- O âmbito passa a ser `https://www.googleapis.com/auth/gmail.modify`. Permite ler e mover para o lixo. A Google
  permite também, com este âmbito, redigir e **enviar** correio; a aplicação não o faz.
- Não é pedido `https://mail.google.com/`, que permitiria apagar em definitivo. Uma concessão com esse âmbito é recusada no código (`exchangeGmailCode`, `refreshGmailAccessToken`).
- O apagamento em definitivo fica fora desta emenda e exige nova decisão do proprietário.

### Alteração ao ponto 5 (ações sobre o correio)

- Só o **movimento para o lixo** (`messages.trash`) é permitido. Nunca `messages.delete`.
- Cada movimento exige uma confirmação explícita do utilizador, com o número de mensagens e o tamanho total apresentados antes.
- Pode executá-lo o titular, e o owner quando tem direitos de gestão sobre a conta (ver a regra de acesso em `domain/mail-access.ts`).
- Cada movimento deixa rasto de auditoria com os nomes dos campos e as contagens, nunca os remetentes ou assuntos.

### Consequências

- Contas ligadas com o âmbito anterior (`gmail.readonly`) deixam de renovar o acesso, pelo que não sincronizam nem
  movem mensagens. É preciso ligá-las de novo para conceder o novo âmbito.
- O Google trata `gmail.modify` como âmbito restrito. A verificação e os requisitos atuais devem ser confirmados antes de uma ligação real. Sem isso, a limpeza fica bloqueada e a pré-visualização continua a funcionar.
- Nenhuma conta real está ligada. Ligações reais continuam a exigir ordem expressa do proprietário.

## Emenda (28/12/2026): gestão da conta pelo `OWNER`

Integrada por ordem do proprietário a 28/12/2026. Altera o ponto 1 e complementa o ponto 5.

- O `OWNER` pode desligar uma conta que o titular tornou visível (`owner_visible`). Ligar, renovar e mudar a
  visibilidade continuam a ser só do titular.
- Quando o titular está arquivado (saiu da família), o `OWNER` do agregado pode ler e gerir a conta, mesmo que
  estivesse oculta. **Consequência:** fica a ver os metadados do correio pessoal dessa pessoa e, quando existir o
  movimento para o lixo, a regra de gestão também o abrange.

## Emenda (29/12/2026): leitura do texto sob demanda

|            |                                                                                                                                                                                                               |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Estado** | Aceite pelo proprietário em conversa a 29/12/2026 ("tem que ler"). Altera a regra de corpos das emendas de 26/12 e 28/12/2026 e as cláusulas de "não é escrito em respostas da API" do ponto 5 de 26/12/2026. |

O titular pode **ler o texto** de uma mensagem para decidir se a apaga. O texto é pedido ao Gmail só quando a pessoa abre uma mensagem concreta.

- **Quando:** `GET /api/v1/mail/accounts/:id/messages/:messageId/text`, por mensagem, a pedido. A listagem e o resumo nunca leem corpos.
- **Quem:** o mesmo acesso da conta (titular sempre; OWNER só com a flag `ownerVisible`, ou com a conta arquivada). Só ids guardados para a conta são aceites; outros respondem 404 sem chamar o fornecedor.
- **Armazenamento:** continua proibido guardar corpos ou anexos no servidor, na base de dados, em logs ou em erros. O texto só vai na resposta desse pedido.
- **Navegador:** sem cache persistente. Não se guarda texto em armazenamento local nem em cache de longa duração. Ao fechar o detalhe, o texto sai da memória da página.
- **Formato:** texto simples (`text/plain`); se não houver, HTML convertido para texto, sem scripts nem estilos. A interface mostra o texto como texto (sem marcação). Limite de 50 000 caracteres, com aviso de corte.
- **Anexos:** não são descarregados nem abertos; só os tamanhos continuam a aparecer.
- **IA:** o texto nunca é enviado a IA (ponto 7 de 24/12/2026 mantém-se).
- **Ligações:** nunca são seguidas a partir do texto (ponto 4 mantém-se).

Implementação: `domain/gmail-message-text.ts` (extração pura), `infrastructure/gmail-mail-provider.ts` (`readMessageText`, com `format=full` e `fields=payload`), `application/mail-messages.service.ts` (`messageText`, só com ids guardados).

## Emenda (30/12/2026): cancelamento por e-mail e bloqueio de remetentes

|            |                                                                                                                                                                                         |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Estado** | Aceite pelo proprietário em conversa a 30/12/2026 ("Claro, com certeza"), em resposta à proposta de acrescentar os dois caminhos. Altera o ponto 3 e o ponto 5 da emenda de 28/12/2026. |

- **Envio.** A aplicação passa a poder enviar uma única espécie de mensagem: o pedido de cancelamento para o endereço `mailto:` do cabeçalho `List-Unsubscribe`. O âmbito `gmail.modify`, já concedido, permite-o; não se pede outro. Cada envio exige confirmação, com o endereço, o assunto e o texto à vista, e um só destinatário. Continua desligado sem `MAIL_UNSUBSCRIBE_ENABLED=true`.
- **Bloqueio.** Uma pessoa com direitos de gestão sobre a conta pode bloquear um remetente. As mensagens recebidas depois disso são movidas para o lixo pela leitura em segundo plano, sem confirmação uma a uma. É a única ação automática sobre o correio. Nada é apagado para sempre, as mensagens anteriores ficam e o bloqueio desfaz-se no ecrã.
- **Sem filtros no Gmail.** Um filtro atuaria no momento da entrega, mas exige `gmail.settings.basic`, que dá acesso às definições da caixa, e ficaria lá depois de desligar a conta. Em troca, uma mensagem bloqueada pode ficar na caixa de entrada cerca de 15 minutos, ou mais se a aplicação estiver parada.
- **Transparência.** O ecrã diz que método vai usar antes de confirmar e qual usou depois. Pedido do proprietário na mesma conversa.
- **Auditoria.** Ficam registados o pedido e o método, o bloqueio, o desbloqueio e a contagem movida por bloqueio (autor `RULE`), nunca o remetente nem o endereço.
