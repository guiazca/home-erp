# ADR-0053 — Central de e-mails: várias contas por agregado, OAuth próprio por conta e leitura antes de ação

| Campo               | Valor                                                                                                                                                      |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Estado**          | Proposto (24/12/2026). Não vinculativo até aceitação do proprietário. Nenhum código, migration ou ligação a serviço externo depende deste ADR antes disso. |
| **Data**            | 2026-12-24                                                                                                                                                 |
| **Gate**            | A definir: abertura de autorização a serviço externo e tratamento de dados pessoais reais. Ver «Decisões em aberto».                                       |
| **Aprovador**       | — (pendente). O proprietário autorizou, a 24/12/2026, a escrita deste ADR e a abertura do PR, sem merge.                                                   |
| **Substitui**       | —                                                                                                                                                          |
| **Substituído por** | —                                                                                                                                                          |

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
- Tarefas em segundo plano usarão o outbox decidido no [ADR-0011](ADR-0011-postgres-outbox-worker.md), ainda não
  implementado. Nenhuma sincronização deste módulo corre dentro de um pedido HTTP.
- Credenciais de serviços externos ficam na plataforma, não nas tabelas da aplicação (README do módulo `mail`).

O que se sabe: a caixa de correio de uma pessoa contém correspondência privada, com dados de terceiros. Um agregado
não tem direito a ler a caixa de um dos seus membros só por ser membro. Um consentimento OAuth é dado pelo titular da
conta, não pelo `OWNER`.

O que não se sabe: o modelo de verificação e de âmbito (scopes) exigido pelo fornecedor para a leitura de correio,
o custo de manutenção de um cliente OAuth próprio, e se o proprietário quer ver os e-mails de outros membros numa
vista comum. Estas questões estão nas «Decisões em aberto».

## Decisão

### 1. Uma conta por titular, ligada ao agregado

Uma **conta de e-mail** pertence a uma pessoa do agregado (o **titular**) e fica ligada ao `household_id`. Um agregado
pode ter várias contas, de titulares diferentes ou do mesmo. Exemplos da issue: Gmail pessoal, segundo Gmail, Gmail de
outra pessoa do agregado.

- O titular é o único que pode ligar, renovar e desligar a conta. O `OWNER` não o faz por ele.
- Nenhuma conta é lida sem consentimento ativo do titular. Ver ponto 3.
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
  já importados são apagados com a conta, salvo decisão em aberto 4.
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
- Quem pode **ler** a caixa de uma conta, para além do titular, **não está decidido** (decisão em aberto 2). Há
  uma tensão registada: o [ADR-0050](ADR-0050-visibilidade-global-do-agregado.md), aceite a 23/12/2026, torna
  global ao agregado a visibilidade de contas, cartões e movimentos **financeiros**. Não cobre explicitamente
  caixas de correio. A issue #4, por sua vez, exige que ninguém leia a caixa de outra pessoa sem autorização
  adequada. Este ADR não escolhe entre as duas leituras.
- Seja qual for a resposta, o consentimento OAuth para ligar a conta é sempre do titular, e a visibilidade
  do `OWNER` não é herdada automaticamente da ligação.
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
decisão em aberto (ponto 1).

## Decisões em aberto

Estas questões não estão decididas. Não devem ser assumidas por quem implementar. Precisam de resposta do proprietário
antes da fase de ligação.

1. **Cifragem dos tokens.** Usar uma chave de instância com cifragem autenticada (ex.: AES-GCM) implementada com
   a biblioteca padrão do Node, ou adotar uma dependência dedicada. Adotar dependência é decisão estrutural.
2. **Visibilidade entre membros.** Duas opções, sem escolha assumida:
   - **A.** Visibilidade global do agregado, como no ADR-0050 para contas financeiras: todos os membros leem as contas
     ligadas. O consentimento OAuth continua a ser do titular.
   - **B.** Só o titular lê a sua caixa, salvo partilha explícita. Isto contraria a regra global do ADR-0050 e exige
     um ADR de substituição parcial se for escolhido para o Financeiro também.
     Ambas as opções exigem um teste negativo de isolamento entre agregados, que é obrigatório em qualquer caso.
3. **Âmbito OAuth da leitura.** Qual o âmbito mínimo que o fornecedor aceita para listar metadados sem ler corpos, e se
   esse âmbito exige verificação formal do fornecedor antes de uso com contas reais. A verificação atrasa a fase de
   ligação e pode exigir uma aplicação pública no fornecedor. Não foi verificado nesta redação.
4. **Retenção após desligamento.** Apagar imediatamente os metadados importados, ou manter um período de retenção.
5. **Cliente HTTP e biblioteca do fornecedor.** Usar SDK oficial do fornecedor ou chamadas HTTP diretas. SDK é nova
   dependência estrutural.
6. **Execução das sincronizações.** Depende da implementação do outbox do ADR-0011, que ainda não existe.
7. **Ativação pública.** Ligar a contas reais, mesmo em ambiente de desenvolvimento, exige ordem expressa do
   proprietário. Este ADR não a dá.

## Alternativas consideradas

### Alternativa A — Uma única conta por agregado

Mais simples, mas contradiz o pedido de várias contas de pessoas diferentes. Recusada.

### Alternativa B — Credenciais de utilizador partilhadas ou palavra-passe da aplicação de correio

Obrigaria a guardar palavras-passe ou a usar acesso amplo. Viola o ponto 3 e a regra de não receber credenciais de
serviços externos. Recusada.

### Alternativa C — Acesso de leitura pelo `OWNER` a todas as contas por omissão

Pode ser lido como uma extensão do ADR-0050, mas cria leitura da caixa de outra pessoa sem o consentimento dela.
Não é adotada como padrão nesta redação. Continua a ser a opção A da decisão em aberto 2, se o proprietário a escolher.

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
- O proprietário decidir partilhar a caixa entre membros por omissão (decisão em aberto 2).
- Surgir a necessidade de classificação por IA ou de integração com o Financeiro (pontos 7 e 8).
- A implementação de Outlook exigir mudanças no adaptador do ponto 2.
