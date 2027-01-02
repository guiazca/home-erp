# Changelog

Todas as alterações relevantes deste projeto são registadas neste ficheiro.

O formato segue [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/) e o
projeto adere a [Semantic Versioning](https://semver.org/lang/pt-BR/). Enquanto o
MVP não estabilizar, o projeto permanece em `0.x` e a API é considerada instável.

## [Não lançado]

### Adicionado

- Central de alertas, fase 1 ([ADR-0066](docs/decisions/ADR-0066-central-de-alertas.md)): sino com os alertas por ler em todos os ecrãs, e a página `/alertas`. Contas e faturas a vencer, cobranças não registadas, contratos, garantias, itens de atenção de valor, preços e jogos grátis. As verificações das Finanças passam a correr sozinhas uma vez por dia.
- Central de alertas, fase 2: avisos de Gmail a religar (só ao titular da conta), de investimentos a vencer em 30 e 7 dias, de orçamento a 80% e a 100%, de vídeos que falharam de vez, de senha trocada ou acesso dado a uma IA, de entrada num aparelho novo e de tarefas de fundo que desistiram, nos últimos 7 dias.

## [2.2.0] — 2027-01-01

A casa ganha uma lista de tarefas que se usa a falar com a IA, e as Garantias passam a ter ícone próprio no telemóvel.

### Adicionado

- **Tarefas da família (ADR-0065):** uma lista por casa com dois estados, planeada e feita, sem prazos. Usa-se no ecrã Tarefas da família e pela IA, que cria, lista e muda o estado, mas não corrige nem apaga. A IA entra por um caminho próprio, com uma chave que só abre as tarefas ([como ligar](docs/operations/28-tarefas-da-familia-por-ia.md)). Numa instalação existente, o administrador ativa primeiro o módulo em «Gerir módulos». Testado com o cliente MCP oficial, só na própria máquina; por ligar a uma conta real do Claude.
- **Instalar no telemóvel:** as Tarefas da família e as Garantias têm cada uma o seu ícone. O das Garantias abre só esse ecrã, sem o resto do Financeiro. Por testar num telemóvel real.

## [2.1.0] — 2027-01-01

Cada pessoa passa a escolher o seu idioma, e o Financeiro passa a guardar as garantias dos produtos da casa.

### Atenção

- **Erros da API:** uma recusa com `messageCode` deixa de trazer `detail`. Quem lia esse texto passa a usar o código.

### Adicionado

- **Idioma por pessoa (ADR-0064):** cada pessoa escolhe no perfil entre pt-PT, pt-BR, inglês, espanhol e polaco; quem não escolhe usa o da instalação. Só o pt-PT foi revisto: as outras traduções foram feitas por máquina.
- **Garantias:** produtos da casa com as suas garantias, a nota ou recibo guardado (PDF, PNG ou JPEG) e a ligação à despesa, na página Garantias do Financeiro. Registam-se à mão ou ao aprovar um documento, editam-se depois, podem ter mais de uma garantia (por exemplo, a extensão), e o fim de cada garantia aparece no calendário. Ainda não há avisos antes do fim.
- **Jogos grátis:** o ecrã mostra a última leitura de cada loja, com a data ou a falha.

## [2.0.0] — 2027-01-01

O Home ERP deixa de ser só finanças: passa a ter várias aplicações na mesma instalação.

### Atenção

- **Backup antes de atualizar.** Para voltar à 1.3.0 é preciso restaurar esse backup: as migrações não se revertem e a versão anterior não lê a base migrada.
- **Ficheiro novo obrigatório, `.env.postgres`:** o contentor da base de dados deixa de receber os segredos da API. Uma instalação existente tem de o criar antes de atualizar ([passos](UPGRADE.md#200--a-partir-da-130)); sem ele, o Compose recusa arrancar.
- **Categorias principais com o mesmo nome** na mesma casa param a atualização, com a lista das repetidas. Nada é alterado até se mudar o nome.
- **Rotas da API:** as financeiras passam de `/api/v1/...` para `/api/v1/finance/...`, e as antigas dão 404. As rotas que registam dinheiro exigem `idempotencyKey`. As contas deixam de devolver o IBAN completo.
- **Backups por script sem `BACKUP_DIR`** passam a ir para `$HOME/home-erp-backups`, fora do repositório.
- **Por verificar:** a atualização da 1.3.0 foi ensaiada só com dados inventados, sem Docker e sem o rollback; Gmail, lojas, YouTube, Instagram, Epic e Steam só foram testados com simulações; a aplicação não foi instalada num telemóvel real.

### Adicionado

- **Várias aplicações (ADR-0052, ADR-0060):** ecrã inicial com um quadrado por aplicação e um menu para cada uma. O administrador da instância ativa e desativa aplicações sem apagar dados. O painel do Financeiro passa de `/` para `/financeiro`.
- **Perfil:** imagem, tema guardado na conta, página inicial, e lista dos dispositivos com sessão aberta, que se podem terminar à distância.
- **Faturas de serviço:** corrigir, anular com motivo e aviso de duplicado ao registar.
- **Documentos fiscais:** aprovar avisa quando já existe uma despesa parecida e permite ligar o documento a ela.
- **Auditoria:** o histórico passa a dizer o que mudou, antes e depois, e a base de dados recusa reescrevê-lo (ADR-0058).
- **Assistentes de IA (MCP):** leitura dos preços acompanhados, do histórico e dos alertas. O ecrã de consentimento diz o nome da casa e tudo o que pode ser lido.
- **Idiomas:** textos em inglês, espanhol e polaco preparados. Só o português europeu está ativo.
- App instalável no telemóvel: o Home ERP passa a ter manifesto e ícones próprios, e o perfil tem a secção «Instalar no telemóvel», com um botão quando o browser o permite e os passos para iPhone e Android. Precisa de HTTPS para uma instalação completa no Android ([como instalar](docs/operations/06-instalacao-producao.md#instalar-no-telemóvel)). Não funciona sem ligação ao servidor e não guarda dados no telemóvel.
- Um ícone por módulo: em «Instalar no telemóvel» escolhe-se o Home ERP completo ou só um módulo (Financeiro, preços, e-mails, vídeos ou jogos grátis). Cada um instala-se à parte, com nome e ícone próprios, e mostra só esse módulo. É uma escolha de apresentação: o servidor, a conta e os acessos são os mesmos.
- Descarregador de vídeos: além de 1080p e só áudio, pode escolher-se vídeo até 720p, para ficheiros mais pequenos.
- Jogos grátis: a API passa a guardar a lista de jogos que cada pessoa quer seguir (`GET`, `POST` e `DELETE /game-deals/wishlist`), que mais ninguém vê. Ainda não tem ecrã nem avisos.
- Jogos grátis: a página inicial da Steam passa também a ser lida, e os jogos pagos que lá estejam a zero aparecem na lista. Uma falha da Steam não atrasa a Epic. Não há resgate automático na Steam.
- Extensão de browser para jogos grátis ([`apps/game-claimer`](apps/game-claimer/README.md)): resgata os jogos grátis da Epic com a sessão do browser e marca-os no Home ERP. Nunca paga e não contorna captchas. Testada só com uma loja simulada.
- Jogos grátis: «Resgatar» abre a página do jogo na loja e «Já resgatei» marca-o como já possuído, para cada pessoa; a marca desfaz-se no ecrã (`PUT` e `DELETE /game-deals/free-offers/:key/claimed`). A aplicação continua a não entrar na conta da loja.
- O perfil mostra sempre o idioma da instalação, que o administrador decide para todos, e já não envia a escolha pessoal antiga: uma que a API deixou de aceitar (como pt-BR) impedia guardar o perfil.
- Cofre de credenciais da plataforma: as sessões passam a poder ser guardadas cifradas, com a chave `MAIL_TOKEN_KEY` que a instalação já tem. Nenhuma aplicação o usa ainda.
- Central de e-mails: o cancelamento de uma subscrição passa a poder ser feito por e-mail, enviado da caixa do titular depois de ver o endereço, o assunto e o texto (com `MAIL_UNSUBSCRIBE_ENABLED=true`), e o ecrã diz sempre o método usado. Um remetente pode ser bloqueado: as mensagens novas dele vão para o lixo, com a caixa lida de 15 em 15 minutos, e o bloqueio desfaz-se no ecrã.
- Jogos grátis: a loja da Epic passa a ser lida em segundo plano, de seis em seis horas, e o ecrã mostra quando foi lida ou que não foi possível lê-la. Antes, a lista ficava sempre vazia. O jogo continua a ser resgatado por cada pessoa, na loja.
- Central de e-mails: o ecrã `/correio` passa a adicionar uma conta Gmail, mostrar o que vai ser lido e ligá-la na Google, ler em segundo plano (de seis em seis horas ou com «Ler agora»), partilhar com o proprietário e limpar em lote com confirmação. Precisa de um cliente OAuth criado pelo proprietário ([como ligar](docs/operations/06-instalacao-producao.md#ligar-o-gmail)). `POST /mail/accounts/:id/sync` pede uma leitura; o regresso da Google (`GET /mail/gmail/callback`) volta ao ecrã em vez de mostrar JSON.
- Descarregador de vídeos: ecrã `/videos` no menu, com progresso, motivo de falha, ficheiro para guardar (`GET /video-downloads/jobs/:id/file`) e remoção (`DELETE /video-downloads/jobs/:id`). A imagem da API passa a trazer o yt-dlp e o ffmpeg. Vem ligado na instalação: desliga-se com `VIDEO_DOWNLOADS_WORKER=off` ([como funciona](docs/operations/06-instalacao-producao.md#descarregador-de-vídeos)).
- Seguidor de preços: o ecrã passa a adicionar um produto pelo endereço, abrir a loja, pausar, retomar e remover (só o proprietário). Uma loja que recusou a leitura pode ser tentada de novo (`POST /price-tracking/items/:id/retry-store`); antes ficava bloqueada para sempre.
- Perfil: cada pessoa escolhe os módulos que aparecem no seu menu (`PATCH /profile`, `preferences.hiddenModules`). Só mostra ou esconde entradas; não altera acesso nem dados.
- Seguidor de preços: ecrã `/acompanhamento-precos`, com a lista de produtos acompanhados e o histórico de cada um, e a edição do preço-alvo. 
- Histórico de preços: `POST /price-tracking/items/:id/observations` acrescenta um preço indicado por IA (ADR-0056), marcado como tal no ecrã e na API. Passa a ser o último preço e gera os mesmos alertas que uma leitura da loja (ADR-0062); o preço-alvo não muda. A ferramenta MCP `record_price` usa esta rota.

### Segurança

- **Acessos:** o último proprietário de uma casa não pode ser retirado nem despromovido; o administrador da instância não pode recuperar a conta de um proprietário; o registo deixa de revelar se um e-mail já tem conta. Uma instalação nova fecha o registo depois do primeiro administrador; as existentes não mudam.
- **Base de dados:** recusa movimentos que não somam zero e alterações a linhas já contabilizadas (ADR-0057).
- **Central de e-mails e Seguidor de preços:** uma mensagem ou uma página preparada de propósito deixa de poder parar a API inteira (o HTML passa a ser lido em tempo linear).
- **Central de e-mails:** o nome do remetente já não pode fazer passar uma mensagem por outro endereço. O cancelamento de subscrição só é pedido pela aplicação a quem o aceita num clique (RFC 8058), por POST, sem seguir redirecionamentos e só para endereços públicos; nos outros casos o ecrã dá a ligação para a pessoa abrir. Ligar uma conta e ler uma mensagem ficam na auditoria.
- **Seguidor de preços:** o pedido a uma loja liga-se aos endereços já verificados (sem nova resolução de DNS a meio) e o tempo limite cobre também a leitura da resposta.
- Ficheiros enviados deixam de ser percorridos byte a byte antes da autenticação.
- **Conectores OAuth (ADR-0051, ponto 7):** mudar ou repor a palavra-passe, retirar o acesso de um membro ou repor um acesso no servidor passa a terminar as autorizações dadas a clientes de IA. Antes, só o token de acesso fechava e o cliente voltava a entrar com o token de renovação, válido por 90 dias. Depois de uma destas ações, o ChatGPT ou o Claude têm de ser autorizados de novo.

### Alterado

- Interface: as chaves da cache de dados passam a viver num só ficheiro (`apps/web/src/lib/query-keys.ts`) e o lint recusa uma chave escrita à mão. As categorias passam a ter uma só entrada em cache, em vez de três (#620).
- **Idioma:** é o administrador da instalação que o decide, para todos.
- **Regras de categorização:** uma regra igual a outra é recusada. Uma categoria com subcategorias ativas não se arquiva.
- **Desligar um pagamento de um contrato** passa a pedir um motivo.
- **Instalação: a API passa a ter saída para a Internet**, por uma rede própria (`egress`) em que só ela está. A base de dados e o backup continuam sem saída. `HOME_ERP_API_OFFLINE=true` mantém o comportamento anterior ([como funciona](docs/operations/06-instalacao-producao.md#saída-para-a-internet)).
- **Painel filtrado por conta:** uma compra paga com duas contas passa a contar só a parte da conta escolhida, e a tarifa de uma transferência só na conta que a pagou, como já acontece nos relatórios. Um reembolso dessa compra reparte-se na mesma proporção. Sem filtro, os valores não mudam.
- **Movimentos do cartão alimentação** (`GET /finance/benefit-cards/:id/movements`): a resposta passa a vir por páginas (`limit`, `cursor`, `nextCursor`; 50 movimentos por omissão) em vez do histórico inteiro. Quem lê esta rota fora do ecrã tem de seguir `nextCursor`. `reversibleOnly=true` devolve só as compras ainda estornáveis. `GET /finance/benefit-cards/:id/top-up-matches` traz em cada correspondência a recarga (`topUp`).
- **Documentos por rever:** um documento fiscal português só se regista em euros. O ecrã mostra só contas e cartões em EUR, e a API recusa outra moeda (`DOCUMENT_CURRENCY_FIXED`). Antes, 123,00 € podiam ficar gravados como 123,00 noutra moeda.
- **Compra com cartão alimentação:** o valor tirado do cartão, o aviso de saldo insuficiente e as contas que podem pagar o resto passam a vir da API (`POST /finance/benefit-cards/:id/purchases/preview`, que não grava nada, e `GET /finance/benefit-cards/:id/payment-accounts`).
- **`instagram-downloader`:** o descarregamento vem desativado, porque o ADR-0053 não foi aceite. Só `INSTAGRAM_DOWNLOADER_ENABLED=true` o liga.
- **Ensaio de restauro no anfitrião:** o resultado passa a dizer que a compatibilidade do esquema não foi verificada nesse modo.

### Corrigido

- Descarregador de vídeos: o mesmo vídeo do YouTube pedido pelo endereço curto (`youtu.be`), por uma ligação de partilha ou pelo endereço completo conta como um só pedido.
- Central de e-mails: a pesquisa e as mensagens de um remetente aparecem 20 de cada vez, com «Carregar mais», em vez de 100 numa página muito comprida no telemóvel.
- O quadrado da aplicação de jogos chama-se «Jogos grátis», como o ecrã.
- Perfil: as sessões ativas mostram a data e a hora por extenso, em vez do formato interno, e «Escolher imagem» passa a parecer um botão. Seguidor de preços: nos alertas, a data e «Por ler» deixam de aparecer coladas.
- O aviso «Sair sem guardar?» deixa de aparecer depois de gravar nos ecrãs em que o formulário continua aberto ou guarda os valores: taxas de câmbio, cartões, convites e nova tentativa de importação do cartão de benefícios (#619).
- **Compras a prestações:** repetir o envio já não cria um segundo plano.
- **Importação:** corrigir uma despesa importada e voltar a importar o extrato já não a regista duas vezes; uma linha com erro já não aparece como nova.
- **Recorrências:** escrever um valor incompleto já não derruba o ecrã; as cobranças passadas aparecem como vencidas.
- **Datas:** a oeste de UTC, todas apareciam um dia antes.
- **Orçamento:** depois de mudar de mês, «Editar limite» podia gravar o valor do outro mês.
- **Convites:** uma ligação aberta num separador já em uso deixa de ser ignorada.
- **Central de e-mails:** o grupo de um remetente mostra todas as suas mensagens, com «Carregar mais»; o ecrã avisa quando a caixa passa o limite de 10 000; o motivo de uma limpeza falhada é explicado.
- **Seguidor de preços:** um produto esgotado ou com preço zero deixa de gerar alerta; pedidos simultâneos deixam de criar erros ou alertas repetidos; endereços só diferentes em parâmetros de campanha são o mesmo produto; um gráfico por moeda; o histórico mostra as 500 leituras mais recentes e os alertas os 100 mais recentes.
- **Descarregador de vídeos:** cancelar deixa de poder deixar o ficheiro no disco; parar um descarregamento pára também o `ffmpeg`; há limite de duas horas e de espaço; transmissões em direto são recusadas; depois de um reinício volta à fila; as falhas explicam o motivo. A migração cancela pedidos duplicados e apaga os de agregados que já não existem.
- **Jogos grátis:** uma falha ao guardar já não leva a ler a loja a cada minuto; «sem jogos grátis» deixa de aparecer como falha de leitura; jogos que nunca tiveram preço não são anunciados como oferta. Quando um jogo não pode ser resgatado, o ecrã explica porquê, e a moeda passa a ser a que a loja indicou, em vez de se assumir euros.
- **Trabalhos em segundo plano:** o seguidor de preços deixa de recolher e dar por falhados os trabalhos de outras aplicações.
- **Central de e-mails:** uma conta por autorizar já não aparece como «Ligada», os anexos dentro de mensagens encadeadas passam a contar e uma limpeza que falha a meio já não diz que nada mudou. Cada confirmação move um máximo de 200 mensagens.
- **Descarregador de vídeos:** «melhor qualidade» obtém até 1080p com som (antes ficava na versão de baixa resolução) e «só áudio» deixa de falhar sempre. Um ficheiro grande demais ou com partes em falta passa a dar erro em vez de aparecer como concluído.
- Falhas de rede ao gravar câmbios, recorrências, investimentos e regras passam a ser ditas no ecrã. O ecrã de entrada mostra a mensagem do catálogo em vez do texto da API.
- Uma falha de rede ao consultar o estado de uma importação já não a apresenta como falhada, o que levava a repeti-la.
- Calendário: o detalhe de um evento já não herda o estado do evento anterior, e «Adicionado» nas obrigações fiscais depende da data.

### Removido

- Três colunas da importação que nenhum código escrevia (`imported_records.isDuplicate`, `imported_records.duplicateOfId`, `import_batches.errorMessage`). Não se perdem dados. **Atenção ao atualizar:** depois desta migração, uma versão anterior da API deixa de ler estas tabelas; para voltar atrás, restaurar o backup feito antes da atualização.

## [1.3.0] — 2026-12-23

### Atenção

- **Migrações aditivas.** Todas as migrações desde a 1.2.0 só criam tabelas, colunas ou restrições. Nenhuma remove ou reescreve dados. Verificado pela leitura dos ficheiros SQL: `20261222100000_benefit_top_up_links`, `20261222171222_transfer_pairs`, `20261222200000_import_confirmation_state`, `20261223100000_recurring_billing_timing`, `20261223210000_oauth_remote_mcp`.
- **Conectores MCP remotos (ADR-0051).** O servidor MCP de leitura passa a poder ser ligado ao ChatGPT e ao Claude por OAuth 2.1 (PKCE, registo dinâmico, acesso só de leitura). Ativo só com `OAUTH_ISSUER_URL` e `OAUTH_RESOURCE_URL` definidos. Ainda não foi testado com os clientes reais: ver o [runbook](docs/operations/26-conectores-mcp-remotos.md).

### Adicionado

- **Obrigações fiscais anuais no calendário** (Portugal e Brasil): o utilizador ativa os impostos que quer ver e a app cria um evento editável com uma data aproximada. As datas são de referência e devem ser confirmadas na fonte oficial.
- **Calendário:** projeção de compromissos por mês, moeda, pessoa e conta, com receita esperada e líquido; filtro de eventos por conta ou cartão.
- **Painel:** filtros por mês, moeda, conta e categoria; evolução dos saldos no fim de cada mês; seis meses de receitas e despesas por moeda.
- **Transações:** corrigir uma despesa, pelo cancelamento e novo lançamento correto, inclusive uma despesa bancária. Compra em cartão com campos de valor original.
- **Recorrências:** uma regra pode terminar numa data (por exemplo, uma subscrição cancelada) e tem tempo de faturação (antecipado ou vencido).
- **Relatórios** mensal e anual com filtros por conta, categoria e moeda.
- **Importação:** leitura de extratos OFX e PDF, deteção do tipo de extrato pelo conteúdo, e confirmação de importações longas em segundo plano.
- **Transferências:** desemparelhar transferências, guardando o histórico completo dos movimentos.
- **Fornecedores:** histórico de alterações e edição do tipo de serviço e do país dos contratos.
- **Caixa de entrada:** contexto de cada divergência e resposta a um grupo de uma vez.

### Alterado

- **Visibilidade global do agregado (ADR-0050):** todos os membros veem todas as contas, cartões e movimentos do agregado. Substitui a visibilidade por titular (ADR-0046). O isolamento entre agregados não muda.
- **Node.js 24 LTS** no CI, nas imagens Docker e nos motores do projeto.
- **Backup no CI:** a suite de integração do agente de backup corre só quando a alteração toca nos mecanismos de backup, e o bloqueio (BKP-015) passa a ser verificado com `flock` obrigatório.

### Corrigido

- **Caixa de entrada:** o assunto de um alerta só aparece quando o agregado é o dono; os anexos de divergência ficam limitados ao agregado.
- **Fornecedores:** só são gravados os campos que realmente mudaram.
- **Transferências entre moedas:** a taxa implícita de um par confirmado é verificada.
- **Compra no cartão:** uma compra acima do saldo do cartão só é registada depois de confirmada.
- **Teclado:** o foco volta ao lugar certo ao entrar e sair de formulários financeiros inline (UI-013).
- **Armazenamento:** cada remoção de um ficheiro órfão fica auditada antes de ser apagada.
- **Deploy:** o pacote i18n entra na imagem da web.

## [1.2.0] — 2026-12-22

### Alterado

- **Backups `meta=2` passam a cobrir o `INFO.txt`** (RV-04): o manifesto `SHA256SUMS` lista o `INFO.txt`, que traz `originals_damaged`. A verificação recusa um conjunto `meta=2` cujo manifesto não o cubra. **Atenção:** conjuntos criados antes desta versão não passam a verificação e não se restauram. Antes de atualizar uma instalação, fazer um backup novo com a versão atual ([procedimento](docs/operations/09-backup-e-restauracao.md#instalação--atualização-onpromise)).
- **Fidelização de contrato por duração** (`POST /contracts`, `PATCH /contracts/:id`): aceita `lockInMonths` (1 a 120), contado a partir da data de início, e a API calcula o fim. `lockInUntil` continua a funcionar como antes; enviar os dois é recusado. `GET /contracts` devolve `lockInMonths` (o número de meses que o fim guardado fecha, ou `null`). O ecrã deixa de calcular o prazo.
- **Taxa de câmbio com vírgula decimal** (ecrã de taxas): «1.234,5» passa a ser lido como 1234.5. Sem vírgula, o ponto continua a ser a vírgula decimal («1.165» é 1.165). Um valor que não se lê fica por enviar, com o motivo no campo.

### Adicionado

- **Motivo de uma divergência de contrato** (#286): `PATCH /inbox/:id/answer` guarda o motivo escolhido para um alerta de divergência (alteração contratual, consumo maior, cobrança indevida, acerto de período, despesa excecional, não sei, outro com texto). A resposta fica em auditoria e não altera débitos, faturas, contratos nem valores. «Não sei» mantém o alerta aberto. A inbox mostra o formulário.
- **Contexto e grupos de uma divergência** (#286): cada item de `GET /inbox` ganha `context` (fornecedor, contrato, período, previsto, faturado, debitado, diferença e documentos de origem, lidos dos registos guardados) e `group` (chave e número de alertas abertos do mesmo contrato e do mesmo tipo). `PATCH /inbox/:id/answer` aceita `applyToGroup` e responde com `applied`: cada alerta do grupo visível fica com a sua entrada de auditoria, e um alerta já decidido por outra pessoa fica como está.
- **Anexos de contratos e faturas** (#284): `POST /contracts/:id/attachments` e `POST /bills/:id/attachments` aceitam PDF, PNG ou JPEG até 10 MB, em corpo binário com `X-File-Name`. O tipo guardado é o que o conteúdo prova; cada ficheiro tem SHA-256 e tamanho. `GET /attachments` lista metadados e `GET /attachments/:id/download` devolve o ficheiro como transferência, depois de confirmar o hash.
- **Histórico de consumo normalizado** (#285): `GET /bills/consumption/:providerId` dá o consumo por dia, totais por ano e unidade, e a comparação entre faturas seguidas da mesma unidade. Cada fatura tem `readingKind` (`ACTUAL`, `ESTIMATED` ou desconhecido). Só se conclui uma variação com duas leituras reais. O formulário de fatura pede o tipo de leitura e os valores de consumo, impostos, taxa fixa e outros encargos, e a página de contas de serviços mostra o consumo por dia. As linhas de `GET /bills/history/:providerId` ganham `periodDays`, `dailyConsumption`, `dailyAmount`, `readingKind`, `taxAmount`, `consumptionCharge` e `unitPriceNet`.

### Corrigido

- **Montantes com o mesmo agrupamento em todo o lado**: pt-PT deixava os números de quatro dígitos sem separador («9030,51 €» ao lado de «11 900,00 €»). O formatador passa a agrupar sempre (`1 234,50 €`, `9 030,51 €`).
- **Dashboard mostra toda a dívida do cartão**: a coluna «Em aberto» soma todas as faturas por pagar, com a parte vencida e o número de faturas. Antes mostrava só a mais antiga, e um cartão com três faturas vencidas parecia dever uma.
- **Cartões: «Dívida atual» passa a «Dívida total»**, com a indicação de que inclui as faturas que ainda não fecharam (o saldo de Contas só conta as fechadas).
- **Transferência entre moedas** mostra o valor recebido na lista de transações («→ recebido 2 750,00 R$»), não só o enviado.
- **Compra em cartão alimentação**: a categoria em falta é assinalada no próprio formulário (antes só aparecia um aviso nativo do browser). Uma compra acima do saldo do cartão pede confirmação antes de gravar; a regra do servidor não muda (ADR-0017).
- **Recorrência com valor variável**: a caixa de seleção tem o próprio rótulo e fica alinhada com o campo.
- **Importação**: o resumo diz «Duplicados ou possíveis», porque conta também os possíveis duplicados que aguardam decisão.
- **Erros de API sem corpo** (ecrã web): uma resposta de erro sem corpo (estado 4xx/5xx) aparecia como «Ligação perdida» em vez do estado HTTP, e o título de um problema sem detalhe aparecia em minúsculas («pedido inválido»).
- **Restauro com administrador posterior ao backup** (BKP-009, #306): a reconciliação de acessos falhava (chave estrangeira em `instance_settings.adminUserId`) quando o administrador atual não existia na base restaurada, por exemplo uma conta criada depois do backup. O restauro recusava-se antes de alterar qualquer dado. Agora usa o administrador do backup, como indica a [secção de acessos depois de um restauro](docs/operations/09-backup-e-restauracao.md). Coberto por `scripts/test-restore-reconcile-admin.sh`.

## [1.1.0] — 2026-12-19

### Alterado

- **`GET /budgets` pagina por cursor** (#173): devolve `{ items, nextCursor }` em vez de uma lista, com `limit` e `cursor` como nas outras listagens. Antes cortava os períodos mais antigos depois de 36, sem aviso. Não há consumidor na interface web; quem consumir a API diretamente tem de ler `items`.

### Corrigido

- **Variação de faturas atribuía encargos pontuais à tarifa** (DOM-008, [#148](https://github.com/guiazca/home-erp/issues/148)): as linhas de tipo `OTHER` (p.ex. uma cobrança pontual) saem da base de preço e aparecem na variação não explicada. Uma fatura sem leituras de consumo deixa de ser classificada como «aumento de consumo»: a causa fica desconhecida.
- **Dados em cache sem aviso** (UI-004 residual, [#249](https://github.com/guiazca/home-erp/issues/249), antes #135): quando a atualização de uma lista falha, o ecrã continua a mostrar os dados anteriores com um aviso «Estes dados podem estar desatualizados». Aplica-se a carteiras, ativos, compras e categorias de reembolso, candidatos e faturas de pagamento de cartão, e categorias e contas dos benefícios e da importação.

### Adicionado

- MCP: ferramentas de leitura para calendário, regras recorrentes e investimentos (#65).
- Pilha de documentos por rever: `POST /documents/inbox/qr` e `GET /documents/inbox`. Um QR fiscal
  português entra como pendente, sem criar movimentos, com detecção de duplicados por household
  (#231, ADR-0037). Leitura do QR no servidor e ecrã de revisão ficam para depois.
- MCP: ferramenta `submit_fiscal_qr`, a única de escrita, e só para uma credencial emitida com
  `api-token issue <email> [dias] --inbox`.

## [1.0.0] — 2026-12-14

O âmbito da issue #7 que não entrou na 0.3.0 (dashboard, fornecedores, convites, reembolsos) segue para a 0.4.0.

Esta secção regista as alterações integradas na `main` para a versão 1.0.0 Stable. Publicada a 14/12/2026 pela tag `v1.0.0` (ver [contrato de releases](docs/operations/14-contrato-releases.md#ciclo-stable-100-14122026)).

### Corrigido

- **Confirmação de importação por movimento** (IMP-014, [ADR-0029](docs/decisions/ADR-0029-import-atomicity-per-movement.md)): uma confirmação interrompida deixa a contagem do lote igual aos movimentos gravados, e a repetição só processa o que falta ([#80](https://github.com/guiazca/home-erp/pull/80), [#101](https://github.com/guiazca/home-erp/pull/101), [#146](https://github.com/guiazca/home-erp/pull/146)).
- **Duplicado descartado na confirmação deixa de ficar marcado como importado**, sem movimento nem ligação (IMP-023, [#191](https://github.com/guiazca/home-erp/pull/191)). O aviso «Talvez duplicado» passa a descrever a regra que a API aplica (IMP-024, mesma PR).
- **Seed de desenvolvimento** (`pnpm db:seed`): a conta de demonstração passa a administradora da instância quando a base não tem administrador. Nunca substitui um administrador existente e recusa correr com `NODE_ENV=production` ([#195](https://github.com/guiazca/home-erp/pull/195)).
- **Categoria escolhida mantém-se** quando uma linha importada é desmarcada e voltada a marcar ([#193](https://github.com/guiazca/home-erp/pull/193)).
- **Pagamento de cartão que repete uma despesa bancária importada** pede confirmação antes de gravar ([#190](https://github.com/guiazca/home-erp/pull/190)).
- **Conflito bancário recusado** mostra-se uma vez, com montantes formatados ([#194](https://github.com/guiazca/home-erp/pull/194)).
- **Inbox:** as transações sem categoria são revistas em lotes. Antes só as primeiras 50 eram lidas, e as restantes nunca recebiam item ([#189](https://github.com/guiazca/home-erp/pull/189)).
- **Restauros:** as cópias com sufixo de colisão são reconhecidas ([#187](https://github.com/guiazca/home-erp/pull/187)).
- **Restos de um restauro cortado nunca eram apagados** (BKP-013): uma base `<base>_restore_<data>` e uma pasta `.restore-staging-<data>` que um restauro interrompido deixava ficavam para sempre, com cópias dos dados. O backup e o restauro seguintes apagam esses restos, sob o bloqueio de operações e só se não tiverem ligações abertas. As cópias `_pre_restore` e as pastas `.pre-restore-*` não são tocadas.
- **Valores, datas e validações (R2.9):** o ecrã passa a ler a notação portuguesa, e «1.234» é mil duzentos e trinta e quatro, em vez de ser gravado como 1,234 (UI-002); o que não se consegue ler bloqueia o formulário com o motivo e, quando há separadores de milhares, o ecrã mostra o número que leu. Os campos preenchidos usam vírgula. Contas e cartões alimentação sem movimentos voltam a gravar (UI-027); montantes grandes aparecem ao cêntimo (UI-028). A API **passa a recusar** valores com mais casas do que a moeda, sem os arredondar (FIN-008, DOM-011; casas segundo a ISO 4217), datas que não existam, com hora ou depois de 2999 (FIN-006), moedas que não existam, parcelamentos e transferências contraditórios e contas de cartão sem cartão (FIN-009), e responde 400 em vez de 500 a entradas inválidas (FIN-007, SEC-002). **Valores já guardados não são alterados** e um resíduo antigo continua a poder ser liquidado pelo valor exato. As importações não mudam. **Clientes próprios da API** que enviem data com hora ou casas a mais passam a receber 400.
- **Recorrências, calendário e orçamento (REM-002):** a mesma despesa podia pagar duas cobranças (CON-015); as verificações repunham como em falta uma cobrança paga ou descartada e repetiam avisos (CON-004, CON-003); pedidos em simultâneo criavam recorrências ou cobranças a dobrar (CON-002, CON-009); mudar o dia fazia reaparecer um mês pago ou desaparecer o corrente (DOM-001, DOM-003); pausar apagava cobranças vencidas (DOM-002); uma paragem longa deixava meses em falta (DOM-005); uma fatura de contrato paga continuava comprometida e gerava «não chegou» (DOM-004). **Dados já afetados não são reparados.** Na primeira verificação depois de uma paragem podem surgir vários avisos de uma vez.
- **O ano do relatório anual não se conseguia escrever** (UI-017).
- O dashboard somava BRL com EUR nas receitas e despesas do mês; passa a mostrar um total por moeda.
- Os compromissos dos próximos 30 dias contavam as parcelas duas vezes (sozinhas e dentro da fatura).
- O relatório de saldos ignorava o saldo inicial das contas.
- Faturas de consumo: aceitavam o contrato de outro household; um período invertido devolvia erro 500; comparavam faturas em moedas diferentes; cada análise repetida criava um alerta novo.
- Enviar `null` num campo obrigatório de um `PATCH` (contas, contratos, recorrências, regras, categorias, investimentos) devolvia erro 500; passa a 400. `isArchived` das categorias não era validado.
- Em telemóvel, a barra de navegação ocupava até um terço do ecrã em páginas curtas.
- Transferências: «EUR» e «eur» eram tratadas como moedas diferentes e o montante movia-se em dobro.
- Nomes com «_» ou «%» funcionavam como padrões na procura sem distinção de maiúsculas: uma conta podia ficar ligada à instituição errada e nomes distintos eram recusados como repetidos.
- Montantes com mais dígitos do que a base de dados suporta, e datas com hora num contrato, devolviam erro 500.
- Emparelhar transferências bloqueia agora as duas transações originais antes de as voltar a verificar.
- Parcelas de faturas já pagas continuavam nos compromissos.
- Antes da publicação desta versão, a revisão independente corrigiu nos cartões alimentação e contratos: emparelhamento de estornos, corrida entre estorno e mudança de categoria, repetição idempotente com dados diferentes, alertas de débito partilhados entre contratos ou impossíveis de fechar e débitos estornados contados como pagos.
- **Segurança (P0):** o limite de tentativas de login contornava-se com pedidos em simultâneo, sem falsificar nada: todos passavam a verificação antes de a primeira falha ser contada (0.2.0 e 0.3.0). A tentativa passa a contar antes de qualquer espera, no login, na confirmação de palavra-passe e nos convites. Muitos outros emails também deixam de libertar uma conta bloqueada.
- **Segurança:** atrás do nginx, um cabeçalho `X-Forwarded-For` enviado por um dispositivo da LAN contornava o limite de tentativas do login (presente desde a 0.2.0). O nginx passa a substituí-lo.
- Antes da publicação, a segunda revisão independente corrigiu: linhas importadas e anuladas que não podiam voltar a ser importadas; deduplicação que duplicava saldo ao mudar o formato do valor ou a coluna de identificador; confirmação que parava a meio; limite de tentativas dos convites; eventos movidos para antes do início da série; cobranças substituídas em duplicado; «vencido» calculado em UTC.
- No tema escuro, o texto dos botões principais era quase ilegível (contraste 1,86:1); o texto secundário não cumpria o mínimo.
- `pnpm db:seed` falhava quando o household de demonstração tinha orçamentos e deixava-o apagado a meio; a limpeza passa a ser feita numa transação.
- O contexto de build do Docker incluía `apps/api/.env` numa construção local (ficava na fase de build da imagem da API, não na imagem final).
- Nos relatórios, uma moeda sem receitas ou sem despesas devolvia `"0"` em vez de `"0.000000"`.
- Movimentos lançados diretamente na conta de um cartão de crédito não entravam em nenhuma fatura: as compras passam a entrar na do seu ciclo, e uma devolução reduz a fatura quando cabe no que falta pagar.
- A auditoria de contratos e as faturas de serviços ignoravam os reembolsos ligados; passam a considerá-los sem deixar uma fatura abaixo do total, e os alertas são reavaliados quando um reembolso é ligado, desfeito ou anulado.
- «Hoje» passa a ser a data no fuso do household em toda a aplicação, e não em UTC; as recorrências deixam de saltar o vencimento do dia, o dashboard deixa de esconder o que vence hoje e os formulários deixam de sugerir a data de amanhã.
- As confirmações usam o diálogo da aplicação em vez do diálogo do browser; o histórico de reembolsos de uma despesa continua acessível depois de desfeitas as ligações.
- Caixas de seleção com a mesma altura das caixas de texto; ligações legíveis no tema escuro.

### Segurança

- **Duas ligações de recuperação podiam ficar válidas** quando emitidas em simultâneo (CON-010): passa a ficar uma.
- **Ligação de recuperação emitida durante a retirada de acesso podia sobreviver-lhe** (CON-019): a emissão confirma a pertença sob o mesmo bloqueio que a retirada, que passa a esperar por ela.
- **Uso de ligação de recuperação e retirada de acesso podiam dar deadlock** (CON-020): as duas operações passam a tomar os bloqueios pela mesma ordem ([ADR-0032](docs/decisions/ADR-0032-ordem-de-bloqueios-recuperacao-e-acesso.md)).
- **Terminar sessão respondia com sucesso sem a revogar** (SEC-005): se a revogação não ficar gravada, a API responde 503 com mensagem genérica e mantém o cookie; repetir o pedido termina a sessão.
- **A mitigação do limite de login para a 0.3.0 contornava-se** (BKP-005), com o `verify.sh` a responder `PROTEGIDO`: escolhia o que limitar pelo caminho, e também libertava a vez quando o cliente desistia. Passa a admitir **um pedido que não seja de leitura de cada vez por endereço, seja qual for o caminho**, o que faz com que duas gravações em simultâneo do mesmo endereço tenham uma recusada com 429. **Quem a aplicou antes tem de a voltar a aplicar** ([documento 20](docs/operations/20-mitigacao-login-0.3.0.md)). Não precisa de release: são ficheiros de configuração.
- **Escritas confirmadas perdiam-se durante um restauro** (BKP-008): o backup de segurança começava com pedidos ainda a gravar, e o que gravavam não ficava nem nele nem na base restaurada. Agora o restauro pelo ecrã **espera que a API confirme** que está bloqueada e sem escritas em curso, e desiste sem alterar nada se não a tiver em 60 s. A geração de cobranças pára durante o restauro. O `recover.sh` **passa a parar a API** e deixa-a parada: no fim é preciso `up -d --wait`. API e serviço de backup têm de ser atualizados juntos.
- **Backups de uma base sem utilizadores empurravam os bons para fora:** a retenção deixa de contar (e de apagar) conjuntos cujas contagens não mostrem pelo menos um utilizador.
- **Um restauro deixa de apagar cópias antigas:** nenhuma cópia da base nem pasta de ficheiros de um restauro anterior é removida automaticamente. Acumulam-se e ocupam espaço; apagá-las é uma decisão manual (documento 09).
- **Uma instalação que perdesse a base voltava vazia e aberta** (BKP-010, arranque): o arranque criava a base em falta, e quem se registasse primeiro ficava administrador, com acesso ao restauro. Agora, numa instalação que já tinha dados, a API **não arranca** sobre uma base em falta, sem tabelas ou sem utilizadores, não cria nem migra nada, e o registo fica fechado, também com um convite, se a base for esvaziada com a API a correr. **Muda a recuperação** de uma base perdida: param-se o `web`, a `api` e o serviço de backup (o PostgreSQL fica a correr), aplicam-se as migrations à mão e restaura-se com o `recover.sh` ([Arranque recusado](docs/operations/09-backup-e-restauracao.md#arranque-recusado)).
- **Um restauro que falhasse podia mentir e perder dados** (BKP-007 e a parte do restauro das BKP-010 e BKP-011): com o PostgreSQL em baixo durante a troca, anunciava «estado anterior reposto» e retirava o bloqueio; repetir um restauro interrompido apagava a única cópia dos dados atuais, e a recuperação de uma base deixada fechada podia repor a palavra-passe antiga. Agora o bloqueio só sai com o estado anterior **confirmado**; uma base fechada é **reaberta** antes de tudo, para o backup de segurança e os acessos atuais não se perderem; o restauro **para** quando a base está em falta ou vazia ao lado de cópias por repor (lista-as e diz como repor uma); enquanto houver um restauro por terminar, **avisa**.
- **A API podia ficar em baixo depois de um restauro** (BKP-018): se a verificação de saúde consultasse a base durante a religação, todos os pedidos passavam a falhar até reiniciar a API. A API deixou de desligar o motor da base e mantém-se em manutenção até as ligações voltarem a servir, o que acrescenta **cerca de 16 segundos** ao fim de um restauro.
- **A retenção podia destruir os backups bons** (BKP-003, BKP-004, BKP-006): passa a contar só conjuntos completos, com originais intactos e sem data futura, a guardar sempre o último ensaiado com êxito e a não tocar no que não percebe. As execuções agendadas perdidas com o serviço parado passam a dar **uma** só. Um backup de segurança incompleto é mostrado como **não restaurável** (ecrã, histórico e registos), e o restauro é recusado no servidor e pelos _scripts_. O ensaio só retira a marca de «ensaiado» com prova contra o próprio conjunto, e o `recover.sh` bloqueia outros backups e restauros durante toda a recuperação. Um relógio que recue já não deixa o agendamento parado.
- **Cópia da base deixada em disco:** cada ensaio de restauro corrido no anfitrião deixava um volume Docker anónimo com a base restaurada. O contentor temporário passa a ser removido com o seu volume. [Como encontrar os anteriores](docs/operations/09-backup-e-restauracao.md).
- **Backups declarados com êxito que não restauravam** (BKP-001 e BKP-002): o _dump_, as contagens e a lista de originais passam a sair do mesmo _snapshot_, e os ficheiros são arquivados depois dele. Um original em falta ou alterado faz **falhar** o backup (parte da BKP-003; a proteção da retenção fica por fazer); o backup de segurança de um restauro guarda o que existe e fica marcado como incompleto.
- **SEC-001:** um pedido sem autenticação, com o corpo comprimido seguido de bytes a mais, derrubava a API e repunha o limite de login. `body-parser` atualizado para 2.4.0 (CVE-2026-111181) e o nginx passa a recusar corpos comprimidos (415). [Contenção para a 0.3.0](docs/operations/24-contencao-sec-001.md).

### Adicionado

- **Servidor MCP somente leitura** (Gate 10, parcial, dados sintéticos; [ADR-0034](docs/decisions/ADR-0034-acesso-mcp-somente-leitura.md), proposto, aceitação pendente): ferramentas de leitura sobre a API existente, com credencial de API revogável e ligada a um household ([#197](https://github.com/guiazca/home-erp/pull/197)).
- **Decisões C11 e D12–D17**: um restauro reconcilia os acessos e fecha o registo; transferências a partir de cartões recusadas; preços de contrato com data de vigência; compromissos do dashboard vindos do calendário; tarifas de transferência como despesa (CSV simples com `fee_amount` e `fee_category`); as duas linhas importadas ficam ligadas ao movimento conciliado; faturas negativas informativas; descartar cobranças com motivo. Retirado o desbloqueio de manutenção pelo browser. Migrations aditivas `dismissed_charges`, `contract_price_versions` e `imported_record_links`.
- **Auditoria funcional de 26/11** ([relatório](docs/operations/23-auditoria-funcional.md)): proteção CSRF; um restauro termina sessões, recuperações e convites; correções em faturas de cartão, importação, recorrências, calendário e relatórios; anular movimentos no ecrã de Transações.
- **Pagamentos de cartão (C9) e datas de reembolsos (C10)**: uma transferência para um cartão passa a ser recusada e o formulário abre o pagamento; pagamentos parciais, antecipados e acima da dívida (estes com confirmação); importações e conciliação não registam duas vezes o mesmo pagamento; uma devolução não se liga a uma compra posterior.
- **Faturas de serviços** ([ADR-0022](docs/decisions/ADR-0022-bill-settlement.md)): dinheiro devolvido numa fatura paga fica com «regularização pendente» até uma pessoa dizer se a fatura foi reduzida ou se volta a haver dívida. **Muda o comportamento dos estornos de cartão alimentação**, que reabriam a fatura. Migration aditiva `bill_adjustments`.
- **Cartões de crédito** ([ADR-0021](docs/decisions/ADR-0021-card-credit-and-card-lines.md)): saldo a favor transportado entre faturas, sem depender da ordem de registo; «Registar devolução»; linhas positivas importadas confirmadas como devolução ou pagamento; conciliação com um cartão cria um pagamento de fatura; movimentos antigos sem fatura associados um a um. Um pagamento passa a exigir uma conta de ativo como origem. A API de receita deixa de devolver `cardCredit`. Migration aditiva `card_credit_carry`.
- **Acessos** ([ADR-0020](docs/decisions/ADR-0020-access-control.md)): permissão de acesso total ou só leitura, aplicada no servidor; retirar e restaurar o acesso por agregado, preservando o histórico; mudança de palavra-passe, ligação de recuperação de uma utilização e comando no servidor; limite de 30 falhas por endereço, além das 8 por endereço e conta. Migration aditiva `access_control`.
- **Família** ([ADR-0018](docs/decisions/ADR-0018-people-holders-and-invites.md)): pessoas com ou sem acesso, perfil e preferências, titular e responsável em contas, cartões, contratos, recorrências, carteiras e despesas, e convites de utilização única. Migration `people_profiles`, que converte os titulares existentes. **A API mudou de `ownerMembershipId` para `holderPersonId`.**
- **Calendário financeiro** ([estado](docs/operations/17-calendario-financeiro.md)): vista mensal e pendentes; vencimentos de cartões, parcelas, faturas, recorrências, contratos e carregamentos previstos; eventos manuais pontuais ou repetidos. Migration aditiva `financial_calendar`.
- **Um débito pode pagar várias faturas**; deteção automática de divergências de contratos (migration `bill_payments`, que converte as ligações existentes); contrato selecionável nas recorrências.
- Cartões alimentação: filtro por pessoa, relatório mensal com poder de compra e importação manual de extratos CSV com deduplicação.
- Percursos de browser reproduzíveis no repositório (`pnpm test:e2e`), com teclado, contraste e layout.
- **Componentes de interface reutilizáveis** e navegação agrupada, com menu em telemóvel.
- **Reembolsos** ([estado](docs/operations/19-reembolsos.md), [ADR-0019](docs/decisions/ADR-0019-refund-links.md)): identificar uma receita como reembolso de uma ou várias despesas ou prestações, com limites verificados sob concorrência, excedente por identificar e anulação auditada; relatórios, dashboard e orçamentos com despesas brutas, reembolsos e líquidas. O CSV anual ganha as colunas `gross_expenses` e `refunds`. Migration aditiva `refund_links`.
- CI em pull requests e na `main`, separado do workflow de release.
- [Mitigação do contorno do limite de login para a 0.3.0](docs/operations/20-mitigacao-login-0.3.0.md), sem imagens novas.
- Ensaio reproduzível de atualização desde a 0.3.0, restauro e rollback (`scripts/test-upgrade.mjs`) e [procedimento documentado](docs/operations/18-atualizacao-e-rollback.md).
- **Cartões alimentação/refeição** (issue #24, [ADR-0017](docs/decisions/ADR-0017-meal-benefit-cards.md), [estado](docs/operations/15-cartoes-alimentacao.md)): cadastro, carregamentos, compras, pagamento misto, estornos ligados à compra, previsão mensal e saldos separados do dinheiro no banco. Ecrã `/beneficios`. Migration aditiva `meal_benefit_cards`.
- **Contratos e fornecedores** ([estado](docs/operations/16-contratos-e-auditoria.md)): ecrã `/contratos`; categoria, natureza fixa/variável, desconto com validade e tolerância; gestão e arquivo de fornecedores; histórico de alterações; ligação de débitos a faturas; auditoria contrato × fatura × banco com alertas sem repetição. Migration aditiva `contract_terms`.
- Contas: instituição e tipo nas vistas; saldo inicial editável enquanto não há movimentos.
- **Ligação de linha importada a movimento manual** (DE-11, [#161](https://github.com/guiazca/home-erp/pull/161)): uma linha pode ligar-se a um movimento manual de igual valor e moeda, em ±3 dias. A ligação não cria movimento nem altera saldo ou categoria. Confirmar sem ligação exige declaração explícita, auditada.
- **Categoria criada a partir da pré-visualização da importação** ([#192](https://github.com/guiazca/home-erp/pull/192)).
- **Medição de cobertura** com `@vitest/coverage-v8` 3.2.7 nos pacotes da API, da web e do backup-agent. Ferramenta de desenvolvimento: sem limiar e fora do CI, com a configuração em `pnpm-lock.yaml` ([ADR-0031](docs/decisions/ADR-0031-medicao-de-cobertura.md), [cobertura](docs/engineering/02-cobertura-dos-testes.md); [#196](https://github.com/guiazca/home-erp/pull/196)).
- **Paginação por cursor** nas listas longas (DE-12): transações e seletor de débito ([#159](https://github.com/guiazca/home-erp/pull/159)), importações ([#177](https://github.com/guiazca/home-erp/pull/177)), cartões ([#174](https://github.com/guiazca/home-erp/pull/174)), contratos ([#175](https://github.com/guiazca/home-erp/pull/175)), transferências ([#176](https://github.com/guiazca/home-erp/pull/176)), recorrências e inbox ([#178](https://github.com/guiazca/home-erp/pull/178)), câmbio ([#185](https://github.com/guiazca/home-erp/pull/185)). Os limites que se mantêm estão no [estado atual](docs/operations/01-current-state.md).

## [0.3.0] — 2026-11-24

Primeira release publicada pelo pipeline de Release Management (beta `0.3.0-beta.1` validada antes). Imagens `linux/amd64` no Docker Hub; digests no manifesto da release. Instalação existente: ver `docs/operations/14-contrato-releases.md` (§8). Pendências da 0.2.0 mantêm-se em `docs/operations/11-pendente-validacao-0.2.0.md`.

### Release Management & Distribution

#### Adicionado

- **Versão instalada:** `GET /api/v1/system/version` (versão, canal, commit, build, digest da imagem), com `Authorization: Bearer <SYSTEM_INFO_TOKEN>`; sem token configurado devolve 404. `gen-secrets.sh` gera o token.
- **Canais** Development, Beta e Stable deduzidos da versão (`X.Y.Z-alpha.N`, `X.Y.Z-beta.N`, `X.Y.Z`); `scripts/release/` com validação, mudança de versão, manifesto e notas a partir do CHANGELOG (`pnpm test:release`, `pnpm release:check`).
- **Manifesto JSON** (`manifest.json`) por release com digests das imagens; contrato em `docs/operations/14-contrato-releases.md` e [ADR-0016](docs/decisions/ADR-0016-release-management.md).
- A imagem da API grava `HOME_ERP_BUILD_*` (versão, commit, número, data) e aceita `HOME_ERP_IMAGE_DIGEST` em execução.

#### Alterado

- O workflow `publish-images.yml` foi substituído por `release.yml`: corre em tags `vX.Y.Z[-beta.N]` ou manualmente (development), só a partir da `main`, confirma os digests no registo, cria a GitHub Release e anexa o manifesto. Tags de imagem de versão passam a ser imutáveis e há tags móveis por canal.
- Os pacotes passam a `0.3.0-alpha.0`.

### Investimentos Brasil — cadastro (Gate 5B, incremento 1, issue #14)

#### Adicionado

- **Módulo `investments` (só cadastro):** carteiras (por household, sobre instituições existentes, moeda BRL) e ativos brasileiros (Tesouro Direto, CDB, LCI, LCA, ação, FII, ETF, fundo, outro). Criar, editar, arquivar e reativar, com auditoria, filtros e isolamento entre households.
- **Regras de cadastro:** ticker obrigatório e único em ação/FII/ETF; vencimento, emissor, indexador e nota de taxa só em renda fixa e Tesouro; classe, código e moeda imutáveis; indexador e taxa são texto descritivo, sem cálculo.
- **Ecrã Investimentos** (`/investimentos`), responsivo, verificado no browser.
- **Migration aditiva** `investments_registry`: duas tabelas e dois enums novos, mais CHECKs (BRL, ticker obrigatório). Não toca no ledger, nos enums financeiros nem em tabelas existentes; checksums de 10 tabelas povoadas idênticos antes e depois.

**Não inclui:** operações, posições, rendimentos, cotações nem movimentos no ledger (incrementos seguintes, ainda não autorizados). Titularidade de carteiras não existe (D10).

### Concorrência no financeiro (correções)

#### Corrigido

- **Compras simultâneas no primeiro dia de um ciclo** falhavam com erro de unicidade `(cardId, closingDate)`: a criação da fatura passa a `INSERT … ON CONFLICT DO NOTHING`.
- **Total da fatura desatualizado** quando compras, pagamentos e cancelamentos corriam em simultâneo: a fatura é bloqueada (`FOR NO KEY UPDATE`) antes de ser recalculada.
- **Pagamentos simultâneos podiam exceder a dívida da fatura:** a fatura é bloqueada antes de ler a dívida.
- **Cancelar duas vezes a mesma transação** era aceite e duplicava a revisão e o evento de auditoria; passa a ser recusado, mesmo em simultâneo.

### Contas e cartões (1.ª entrega)

#### Adicionado

- **Contas:** `PATCH /accounts/:id` (nome, notas, IBAN, instituição, titular), `POST /accounts/:id/archive` e `/reactivate`, com auditoria. Ecrã de contas com editar, arquivar e reativar (com confirmação) e etiqueta «Arquivada».
- **Cartões:** `PATCH /cards/:id` (nome, limite, últimos quatro dígitos, conta de pagamento), `POST /cards/:id/archive` e `/reactivate`. O cartão e a sua conta de passivo mudam de estado na mesma transação.
- **Contas arquivadas:** o livro (`LedgerService`) recusa novos movimentos em contas arquivadas ou encerradas; a importação CSV também. Exceção: um cartão arquivado continua a poder ser pago. Os formulários deixam de oferecer contas e cartões arquivados.

#### Alterado

- O livro bloqueia as contas com `FOR SHARE` ao validar o estado, para que arquivar não coincida com um movimento em curso.
- `PATCH /accounts/:id` deixa de aceitar `status` (usar `archive`/`reactivate`) e recusa contas de cartão (editam-se no cartão).
- Moeda, dias de fecho/vencimento, tipo e saldo inicial não são editáveis, para não reescrever dívida ou alocação histórica.

### Orçamentos mensais (2.ª entrega)

- Limite por (mês, categoria, **moeda**); estado e totais **por moeda**, sem somar EUR e BRL. Migration `20261122120000_budget_lines_per_currency`.
- `PUT /budgets/limits` e `DELETE /budgets/limits` (auditados com valor anterior/novo). **Removido** `POST /budgets`; `GET /budgets/status` devolve `byCurrency[]`.
- Alertas aos 80% e 100% sobre o gasto efetivo (antes 85%/>100% incluindo o comprometido). O gasto passa a ser filtrado por moeda (antes somava moedas diferentes).
- Página de Orçamentos: navegação de meses, barras de progresso, criar/editar/eliminar limites. Regras e limitações em `docs/operations/12-orcamentos-mensais.md`.

## [0.2.0] — 2026-11-22 (PR #6; imagens não publicadas)

Pendente de validação na instalação definitiva: ver `docs/operations/11-pendente-validacao-0.2.0.md`.

### Alterado

- **Parcelamentos:** a 1.ª parcela entra na fatura do ciclo da compra (conforme o dia de fecho do cartão), não na seguinte; `firstStatementMonth` permite ajustá-la. Ver `docs/operations/08-regra-parcelamentos.md`. Dados antigos não são alterados.
- Pagamento de fatura sem `statementId` vai para a fatura mais antiga em dívida e é recusado acima do que falta.
- Recorrências `DAILY` passam a ser recusadas (o cálculo de vencimentos não as suportava).
- `restore-isolated.sh`, `backup.sh`, `verify-backup.sh`: modo direto (sem Docker), conjunto `.partial` renomeado só depois de verificado, ficheiros copiados antes da base.

### Adicionado

- Configurações → Backup e Restauração (serviço auxiliar `backup-agent`, API autenticada, modo de manutenção, `recover.sh`). Ver `docs/operations/09-backup-e-restauracao.md`.
- Ecrãs de Recorrências (criar, editar, pausar, reativar, próximos vencimentos) e de Contas de serviços (fornecedores, faturas, histórico, comparação); `PATCH /recurring/:id`.
- Administrador da instância e controlo do cadastro público (migration `instance_settings`); backups com metadados de compatibilidade e recusa de restauros incompatíveis; o serviço de backup recebe um ficheiro de ambiente próprio, sem `SESSION_SECRET`.
- Exportação CSV com botão: simples (uma linha por transação) ou contabilística, com filtros.

## [Não publicado — fundação]

### Adicionado

- Fundação documental do Gate 0: constituição do projeto, princípios de
  arquitetura, invariantes de segurança, política de dados, protocolo de mudança,
  definição dos Gates e política de commits e revisão.
- Dossier de arquitetura, fronteiras de módulos, fluxos de dados, estratégia de
  API e estratégia de frontend.
- Catorze ADRs iniciais cobrindo arquitetura, stack, contratos, autenticação,
  storage, processamento assíncrono, identificadores, precisão monetária e
  localização do repositório.
- Threat model inicial, classificação de dados e política de segredos.
- Descoberta do ambiente de desenvolvimento e documento de estado atual.
- Roadmap por Gates, plano do Gate 1, escopo do MVP e registo de riscos.
- Script de verificação de segredos.

---

Ainda não existe versão publicada. A primeira tag será criada quando o Gate 1
for aprovado.
