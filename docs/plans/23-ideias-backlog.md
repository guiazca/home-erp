# Backlog de ideias

Ideias registadas para o futuro que estavam como issues abertos no GitHub com a etiqueta `ideia`
(definição: «Ideia registada para o futuro, sem plano nem prioridade»). Foram transferidas para
este documento em 23/12/2026 para fechar as issues de origem. Cada secção mantém o texto original
da issue e os comentários com decisões do proprietário e estimativas.

## Estado deste documento

- O texto abaixo é histórico: preserva as ideias, os comentários e o contexto de quando foram registados.
- Uma ideia isolada não constitui mandato; uma tarefa atribuída posteriormente autoriza a sua execução integral, segundo o [AGENTS.md](../../AGENTS.md). Não é obrigatório reabrir a issue, criar nova issue, obter novo ADR ou repetir autorizações de etapas.
- Gates, prioridades, congelamentos e instruções para aguardar registados nas secções históricas não bloqueiam uma tarefa atribuída atual. Respeitar os invariantes de segurança e dados.
- As estimativas são indicativas, feitas a partir do texto das issues e sem leitura do código.

## Índice

- #4 — [Central de E-mails] Planeamento + primeira microetapa (múltiplas contas, sem integrações)
- #11 — [Futuro] Assistente fiscal anual — IRS Portugal e IRPF Brasil
- #12 — [Futuro] Monitorização diária de investimentos com n8n — estudo de viabilidade
- #25 — [Novo projeto] Downloader de vídeos do YouTube
- #26 — [Novo projeto] Seguidor de preços
- #27 — [Novo projeto] Localizador de armário
- #29 — [Futuro · transversal] Perfil do utilizador, preferências, seletor de módulos e titularidade financeira
- #30 — [Futuro · transversal] Home ERP Core — catálogo e gestor de módulos instaláveis (Application Hub)
- #33 — [Futuro · Gate 6] Notificações push no telemóvel
- #34 — [Novo projeto] Monitor de preços e jogos grátis
- #103 — refactor(architecture): propose and organize monorepo folder structure by domain and responsibility
- #155 — spike(architecture): avaliar gestão de estado global e de formulários no frontend

---

### #4 — [Central de E-mails] Planeamento + primeira microetapa (múltiplas contas, sem integrações)

_Origem: issue #4 (GitHub), etiqueta `ideia`. Fechada em 23/12/2026 com referência a este documento._

#### Contexto

O **RB / Home ERP** ganhará futuramente uma **Central de E-mails**, separada do financeiro. É uma iniciativa **sem urgência**; trabalhar sempre em **microentregas**, uma por vez. A prioridade atual continua sendo estabilização do financeiro e a issue #3 (backup/restauração).

#### Visão do módulo (backlog futuro, NÃO implementar agora)

- Conectar **várias contas de e-mail ao mesmo RB/household**, não apenas uma. Ex.: Gmail pessoal, segundo Gmail e Gmail da patroa/parceira; no futuro, Outlook.
- Cada conta deve ter **autorização OAuth própria**, consentimento explícito do titular, identificação clara, possibilidade de desconectar e permissões isoladas. Nunca assumir que quem acede ao RB pode ler a caixa de outra pessoa sem autorização adequada.
- Permitir **alternar entre contas** e, mediante permissões, uma **vista unificada opcional**. Toda seleção, estatística e ação de limpeza deve deixar visível **a(s) conta(s) afetada(s)**.
- Identificar remetentes repetitivos, newsletters/assinaturas, mensagens antigas/duplicadas e anexos volumosos.
- Cancelamento de newsletter apenas se existir mecanismo legítimo/compatível; não acionar links suspeitos.
- Limpeza em lote com pré-visualização e confirmação, preferindo mover para a lixeira em vez de apagar permanentemente.
- Regras automáticas apenas em etapa posterior, com controlo do utilizador.
- Integração futura, **opcional e autorizada**, de recibos/faturas com o módulo financeiro.

#### Apenas a PRIMEIRA microetapa autorizada nesta issue

1. Examinar a arquitetura atual do repositório (rotas, módulos, autenticação, isolamento entre households, testes).
2. Preparar **a menor estrutura isolada possível** para uma página ou entrada “Central de E-mails — Em desenvolvimento”, **sem funcionalidades reais**. Se for preferível por arquitetura, documentar a estrutura proposta antes de qualquer alteração.
3. Registar um roteiro simples e incremental para conectar **múltiplas contas**, com isolamento e consentimento desde o desenho.
4. Testar/verificar que nenhuma funcionalidade existente foi afetada e documentar os ficheiros alterados.

#### Limites obrigatórios

- **NÃO** conectar a Gmail/Outlook nesta fase, **NÃO** pedir tokens/permissões, **NÃO** ler, mover, eliminar ou cancelar e-mails.
- **NÃO** implementar já o painel de gestão, armazenamento de credenciais ou infraestrutura de sincronização.
- **NÃO** alterar lógica/BD financeira nem competir com o backup da issue #3.
- **NÃO** adicionar dependências desnecessárias.
- **NÃO** fazer deploy ou publicar em produção.
- Fazer alteração pequena, reversível, de preferência em branch/PR isolado, sem merge automático.
- Após esta microetapa, **parar e aguardar nova autorização** antes de continuar.

#### Critérios de aceite

- Local reservado para o módulo (ou proposta fundamentada, se código ainda não for seguro).
- Notas de arquitetura considerando **múltiplas caixas de entrada com permissões individuais**.
- Sem acesso real a e-mails, sem impacto no financeiro/backup, com validação dos testes existentes.

---

#### Atualização de prioridade — 22/11/2026

**Planeamento atualizado pelo proprietário:** a [0.3.0 — Gestão financeira completa (#7)](https://github.com/guiazca/home-erp/issues/7) passa à frente desta iniciativa, com objetivo de concluir o desenvolvimento financeiro antes de janeiro de 2027. Esta issue mantém-se aberta e planeada, sem autorização adicional para implementar etapas anteriormente bloqueadas. O PR #6 (0.2.0) continua a ser a dependência imediata. A Central de E-mails (#4) deve continuar a considerar o Design System (#5) antes de criar UI substancial. Não iniciar trabalhos que contrariem o Gate atual ou AGENTS.md.

#### Comentários no GitHub

**guiazca, 07/12/2026**

**Avaliação de complexidade e tempo (07/12/2026)**

- Complexidade: Muito alta
- Tempo estimado: 3+ semanas

Múltiplas contas OAuth com consentimento explícito, em microentregas. Backlog.

_Estimativa indicativa, feita a partir do texto do issue e sem leitura do código. Não altera decisões do proprietário nem o estado do issue._

**guiazca, 19/12/2026**

Arrumado como ideia (etiqueta `ideia`); reabrir quando for para avançar.

---

### #11 — [Futuro] Assistente fiscal anual — IRS Portugal e IRPF Brasil

_Origem: issue #11 (GitHub), etiqueta `ideia`. Fechada em 23/12/2026 com referência a este documento._

#### Objetivo

Preparar e conferir informações para declarações fiscais anuais, com regras distintas para Portugal (IRS) e Brasil (IRPF). **Backlog futuro: não implementar agora.**

#### Estudo de escopo

- Ano fiscal, residência fiscal/jurisdição configurável e separação rigorosa de regras PT/BR.
- Consolidação de rendimentos, retenções, dividendos, juros, operações de investimentos, mais-valias e posição patrimonial, sem inferir valores indisponíveis.
- Documentos e comprovativos, importação/exportação, reconciliação e pendências.
- Proveniência e auditabilidade de valores, versões de regras por ano e revisão humana obrigatória.
- Avaliar formulários e obrigações vigentes quando a implementação for autorizada; não prometer entrega automática ao fisco.

#### Dependências

Financeiro #7 e investimentos #10. Agendar somente depois de concluir as prioridades atuais, respeitando AGENTS.md/Gates. Não tocar no OnPromise.

#### Comentários no GitHub

**guiazca, 07/12/2026**

**Avaliação de complexidade e tempo (07/12/2026)**

- Complexidade: Muito alta
- Tempo estimado: 1–2 meses

Regras fiscais distintas para PT e BR, com revisão humana obrigatória. Risco fiscal; backlog.

_Estimativa indicativa, feita a partir do texto do issue e sem leitura do código. Não altera decisões do proprietário nem o estado do issue._

**guiazca, 19/12/2026**

Arrumado como ideia (etiqueta `ideia`); reabrir quando for para avançar.

---

### #12 — [Futuro] Monitorização diária de investimentos com n8n — estudo de viabilidade

_Origem: issue #12 (GitHub), etiqueta `ideia`. Fechada em 23/12/2026 com referência a este documento._

#### Objetivo

Estudar serviço opcional de análise diária da carteira, com n8n como possível orquestrador, para alertas e apoio à decisão. **Backlog futuro: não implementar nem instalar agora.**

#### Estudo de escopo

- Execução agendada; fontes autorizadas de cotações, taxas, notícias e indicadores, verificando licenças, custos, cobertura e atualidade.
- Análise de diversificação, concentração, risco, liquidez, custos, impostos e rebalanceamento; registrar dados, hipóteses e data da avaliação.
- Alertas explicáveis e configuráveis, sem alegar 'melhor investimento' garantido.
- Avaliar n8n em servidor separado ou infraestrutura existente apenas quando houver autorização; segurança de credenciais, logs, rate limits e recuperação.
- Sem ordens automáticas de compra/venda, sem acesso de negociação a corretoras na primeira fase; decisão humana.

#### Dependências

Investimentos #10, qualidade dos dados e regras de avaliação. Após as prioridades atuais e aprovação de arquitetura/Gates. Não tocar no OnPromise.

#### Comentários no GitHub

**guiazca, 07/12/2026**

**Avaliação de complexidade e tempo (07/12/2026)**

- Complexidade: Baixa (estudo)
- Tempo estimado: 2–3 dias de estudo

Estudo de viabilidade, sem instalação. Backlog.

_Estimativa indicativa, feita a partir do texto do issue e sem leitura do código. Não altera decisões do proprietário nem o estado do issue._

**guiazca, 19/12/2026**

Arrumado como ideia (etiqueta `ideia`); reabrir quando for para avançar.

---

### #25 — [Novo projeto] Downloader de vídeos do YouTube

_Origem: issue #25 (GitHub), etiqueta `ideia`. Fechada em 23/12/2026 com referência a este documento._

#### Objetivo

Avaliar e desenvolver um projeto independente para descarregar vídeos do YouTube quando o utilizador tiver direitos ou autorização para o fazer.

#### MVP proposto

- Interface simples para colar URL e consultar título, miniatura, duração e formatos disponíveis.
- Transferência de vídeo ou apenas áudio, nas resoluções e formatos tecnicamente disponíveis e permitidos.
- Fila de downloads com progresso, erros, cancelamento e histórico.
- Definição de pasta de destino e nomes de ficheiros seguros.
- Tratamento de URLs inválidos, ficheiros duplicados e espaço em disco.

#### Arquitetura e cuidados

- Manter o projeto separado dos módulos financeiros e sem impacto no Home ERP em produção.
- Avaliar uma ferramenta open-source mantida (por exemplo, yt-dlp) como componente técnico, sujeita à revisão de licenças, termos aplicáveis e necessidades reais.
- Não contornar DRM, controlos de acesso ou restrições técnicas; usar apenas para conteúdo próprio, autorizado ou cujo download seja permitido.
- Projetar execução assíncrona controlada, limites de recursos, logs sem segredos e testes automatizados.
- Não implementar nem fazer deployment nesta etapa.

#### Próximos passos

- [ ] Definir escopo: aplicação web local, desktop ou serviço self-hosted.
- [ ] Validar requisitos legais, técnicos e de segurança.
- [ ] Desenhar MVP e tarefas de implementação.
- [ ] Implementar e testar num ambiente de desenvolvimento isolado.

**Prioridade:** backlog / sem prazo definido.

#### Comentários no GitHub

**guiazca, 07/12/2026**

**Avaliação de complexidade e tempo (07/12/2026)**

- Complexidade: Média
- Tempo estimado: ~1 semana

Wrapper de yt-dlp com fila e progresso. Exige revisão de licença e de legalidade. Projeto separado.

_Estimativa indicativa, feita a partir do texto do issue e sem leitura do código. Não altera decisões do proprietário nem o estado do issue._

**guiazca, 19/12/2026**

Arrumado como ideia (etiqueta `ideia`); reabrir quando for para avançar.

---

### #26 — [Novo projeto] Seguidor de preços

_Origem: issue #26 (GitHub), etiqueta `ideia`. Fechada em 23/12/2026 com referência a este documento._

#### Estado

Ideia registada no backlog em 25/11/2026, a aguardar explicação do proprietário.

#### Próximo passo

Definir objetivo, requisitos, prioridade e eventual integração com o Home ERP após esclarecimento do proprietário.

**Não iniciar implementação, investigação técnica ou alterações de código até nova orientação.**

#### Comentários no GitHub

**guiazca, 07/12/2026**

**Avaliação de complexidade e tempo (07/12/2026)**

- Complexidade: Indeterminada
- Tempo estimado: —

Sem requisitos definidos; não é possível estimar.

_Estimativa indicativa, feita a partir do texto do issue e sem leitura do código. Não altera decisões do proprietário nem o estado do issue._

**guiazca, 18/12/2026**

Explicação do proprietário (18/12/2026): provavelmente seria **acompanhar o preço de um produto** ao longo do tempo. O proprietário vai confirmar qual era a ideia original.

Continua como ideia: sem requisitos nem implementação até nova orientação.

**guiazca, 18/12/2026**

Acrescento do proprietário (18/12/2026): também incluir a **monitorização de preços de passagens de avião**. O proprietário vai detalhar melhor a ideia. Tem relação com o #34 (preços de jogos).

**guiazca, 19/12/2026**

Arrumado como ideia (etiqueta `ideia`); reabrir quando for para avançar.

---

### #27 — [Novo projeto] Localizador de armário

_Origem: issue #27 (GitHub), etiqueta `ideia`. Fechada em 23/12/2026 com referência a este documento._

#### Estado

Ideia registada no backlog em 25/11/2026, a aguardar explicação do proprietário.

#### Próximo passo

Definir objetivo, requisitos, prioridade e eventual integração com o Home ERP após esclarecimento do proprietário.

**Não iniciar implementação, investigação técnica ou alterações de código até nova orientação.**

#### Comentários no GitHub

**guiazca, 07/12/2026**

**Avaliação de complexidade e tempo (07/12/2026)**

- Complexidade: Indeterminada
- Tempo estimado: —

Sem requisitos definidos; não é possível estimar.

_Estimativa indicativa, feita a partir do texto do issue e sem leitura do código. Não altera decisões do proprietário nem o estado do issue._

**guiazca, 18/12/2026**

Explicação do proprietário (18/12/2026): um **armário virtual que espelha o armário real**. Abre-se no computador e sabe-se o que existe, sobretudo sapatos, roupa, bolas e objetos semelhantes. O que está no armário virtual reflete o que está no armário real.

Continua como ideia: sem requisitos, prioridade nem implementação até nova orientação.

**guiazca, 19/12/2026**

Arrumado como ideia (etiqueta `ideia`); reabrir quando for para avançar.

---

### #29 — [Futuro · transversal] Perfil do utilizador, preferências, seletor de módulos e titularidade financeira

_Origem: issue #29 (GitHub), etiqueta `ideia`. Fechada em 23/12/2026 com referência a este documento._

#### Decisão de produto — 26/11/2026

Registar para evolução futura, **não iniciar agora**. Quando existirem outros módulos além do Financeiro, permitir escolher em qual módulo entrar e configurar a preferência no perfil do utilizador. Evoluir o perfil pessoal e associar contas bancárias, contratos de serviços e pagamentos aos membros/titulares corretos, sem duplicar o modelo de identidade existente.

#### Base existente (verificada em 26/11)

- `User` já tem `email`, `displayName`, autenticação e estado; `HouseholdMembership` associa utilizador ao agregado e tem `role` (autorização por papel por completar).
- `FinancialAccount.ownerMembershipId` opcional já existe no schema; nulo significa conta conjunta. API de contas e filtros de relatórios já contemplam titular em parte; documentação indica migration de titularidade não aplicada, confirmar estado real antes de alterar.
- `Card` referencia conta de passivo e conta pagadora; `Contract` tem fornecedor, mas não titular próprio; `Transaction` não tem titular pessoal direto; `RecurringRule` referencia conta e contrato. Rever postings, faturas e permissões antes de decidir novas relações.
- Não existe página dedicada de perfil na lista atual de páginas web; `UsersSettingsPage` é gestão da instância, não substitui perfil individual.

#### A. Perfil e preferências (proposta)

- [ ] Página Meu perfil: nome de apresentação/editável, email e gestão segura das credenciais; avaliar avatar opcional, idioma, moeda preferida para visualização, fuso e preferências de notificações. Não confundir preferência pessoal com moeda-base do agregado ou moeda original das transações.
- [ ] Preferência de entrada: menu de módulos, módulo específico autorizado ou último módulo utilizado. Persistir por utilizador; fallback seguro quando módulo não estiver disponível. Permitir mudar de módulo a qualquer momento e preservar deep links permitidos.
- [ ] Navegação global com módulos disponíveis/autorizados (Financeiro, Central de E-mails, e outros só quando existirem e forem aprovados como módulos integrados), configurações gerais, perfil e logout. Cada módulo conserva navegação própria; aproveitar Design System #5. Sem antecipar a implementação dos projetos independentes #25–27.

#### B. Identidade familiar e responsabilidade financeira

- [ ] Reutilizar User/HouseholdMembership como identidade estável por ID, nunca ligar registos pelo nome ou email textual. Separar perfil de login, membro do agregado e titular/beneficiário de uma obrigação. Avaliar, como decisão de arquitetura, membros sem login (ex.: dependentes) e titulares externos sem dar acesso automaticamente.
- [ ] Contas bancárias, cartões crédito/alimentação, carteiras de investimento, contratos/contas de serviços, faturas, recorrências, pagamentos e eventos financeiros: permitir identificar titular/responsável individual ou compromisso partilhado quando aplicável, reaproveitando relações existentes; país e moeda pertencem ao registo, não à pessoa.
- [ ] Distinguir titular legal do contrato, pessoa responsável/beneficiária da despesa, titular da conta que paga e utilizador que registou o movimento. Uma conta de eletricidade no Brasil pode estar em nome da pessoa A, ser despesa familiar e paga pela conta da pessoa B em BRL; mostrar corretamente nos filtros e relatórios, sem nova despesa/dupla contagem. Não copiar titularidade automaticamente como verdade quando papéis diferem.
- [ ] Permitir visão pessoal, por membro autorizado e consolidada do agregado; definir visibilidade e autorização no servidor antes de implementar; filtrar por titular não equivale a controlo de acesso. Preservar isolamento entre households, auditoria e histórico, inclusive mudanças de nome/titular e desativação de membros.

#### Aceitação futura

1. Dois membros têm nomes e preferências de módulo diferentes; cada um entra no seu módulo autorizado e pode trocar sem alterar a preferência do outro.
2. Alterar nome de apresentação não quebra vínculos históricos nem muda a titularidade de contratos.
3. Contrato de luz no Brasil em nome de A, pago por conta de B, mostra titular A, pagador B, moeda BRL e a despesa uma única vez no consolidado.
4. Contas conjuntas e despesas partilhadas não são duplicadas; nenhum membro obtém acesso indevido a outro household ou módulo.
5. Se módulo favorito deixar de estar disponível, voltar ao seletor ou módulo permitido; nenhuma permissão é concedida pela preferência.

#### Dependências e sequência

Relacionar com #1, #2, #7 (titularidade e convites), #10/#14 (investimentos), #24 (cartões alimentação), #28 (calendário) e #5 (Design System). Perfil/titularidade é base transversal, mas seletor de módulos só quando houver outros módulos integrados. Não alterar a prioridade do MVP de alimentação até 31/12/2026 nem autorizar novos Gates. Antes de implementar, reconciliar modelos, migrations, autorização, decisões de privacidade e casos sintéticos; PRs pequenos e testes de regressão.

**Estado: backlog futuro / planeamento, sem prazo definido.** Sem código, alterações de dados reais, merge, deploy, OnPromise ou Proxmox nesta etapa.

#### Comentários no GitHub

**guiazca, 26/11/2026**

#### 26/11/2026 — primeira versão em desenvolvimento (extensão E1)

Na `main`, **sem release nem instalação**. Modelo: ADR-0018.

**Feito:** utilizador, membro, pessoa e titular separados; pessoas sem login; titulares de contas, cartões, contratos e carteiras; responsáveis em contratos, recorrências e transações; perfil com nome apresentado, idioma, país, moeda, fuso e página inicial; convites de utilização única, que funcionam com o registo fechado. A migration copia os titulares antigos sem tocar nas colunas originais; verificado no ensaio de atualização desde a 0.3.0.

**Não mudou:** a visibilidade familiar. Quem entra vê todos os dados do household.

**Falta:** autorização por papel ou por titular; juntar a um household quem já tem conta (o convite só cria utilizadores novos). As preferências são guardadas, mas a interface continua em português europeu e nem todos os cálculos de «hoje» usam o fuso.

**guiazca, 26/11/2026**

#### 26/11/2026 — gestão de acessos

Na `main`, sem release (ADR-0020). O administrador da instância escolhe no convite e altera depois «acesso total» ou «só leitura» (aplicado no servidor), retira e restaura o acesso por household sem apagar a pessoa nem o histórico, e cria ligações de recuperação de palavra-passe. No perfil, cada pessoa muda a sua palavra-passe; quem só lê não muda o nome. **Continua fora:** autorização por titular (quem entra vê toda a casa), utilizadores existentes a juntar-se a outro household, autenticação de dois fatores e o seletor de módulos desta issue.

**guiazca, 26/11/2026**

#### 26/11/2026 — D12: acessos depois de um restauro

Na `main` (`fc4f464`, incluído em `e763db6`), sem release.

Um restauro combina o estado atual com o do backup e fica com o mais restritivo (retirado, só leitura ou desativado em qualquer dos lados). Mantém as palavras-passe atuais, fecha o registo, termina sessões e revoga convites e ligações de recuperação pendentes. Acessos que não se conseguem confirmar ficam bloqueados até revisão (Família → Acessos ou comando no servidor). Se a reconciliação falhar, o restauro aborta antes da troca.

Limites: um backup de esquema antigo desativa as contas; backups anteriores à 0.2.0 não têm a definição de registo; o rollback para a 0.3.0 usa os scripts antigos, sem reconciliação. ADR-0020 e `docs/operations/09-*`.

**guiazca, 07/12/2026**

**Avaliação de complexidade e tempo (07/12/2026)**

- Complexidade: Alta
- Tempo estimado: 2–3 semanas

Titularidade financeira e papéis de autorização ainda incompletos. Depende de trabalho de permissões.

_Estimativa indicativa, feita a partir do texto do issue e sem leitura do código. Não altera decisões do proprietário nem o estado do issue._

**guiazca, 19/12/2026**

Arrumado como ideia (etiqueta `ideia`); reabrir quando for para avançar.

---

### #30 — [Futuro · transversal] Home ERP Core — catálogo e gestor de módulos instaláveis (Application Hub)

_Origem: issue #30 (GitHub), etiqueta `ideia`. Fechada em 23/12/2026 com referência a este documento._

#### Visão

Transformar o Home ERP, numa fase futura, numa plataforma privada de aplicações pessoais e familiares, com um agregador inicial e um catálogo onde o administrador pode instalar/ativar apenas os módulos desejados. O Financeiro é o primeiro módulo de referência.

#### Prioridade e condição de entrada

**Backlog futuro — sem implementação agora.** Decisão do proprietário em 26/11/2026: consolidar, testar profundamente e tornar o Financeiro utilizável no dia a dia antes de iniciar esta iniciativa. Não interromper a auditoria funcional em curso, não antecipar Component Library/Storybook e não abrir Gates automaticamente. A execução exige autorização posterior e respeito por AGENTS.md.

#### Escopo a estudar quando autorizado

- Home ERP Core: identidade, pessoas/households, preferências, autorização, auditoria e serviços comuns de armazenamento, backup, notificações e versões.
- Application Hub: página inicial com módulos disponíveis e instalados, seletor e módulo inicial por utilizador (articulação com #29).
- Catálogo de módulos com manifesto, versão, compatibilidade, dependências, rotas e permissões.
- Ciclo de vida: instalar/ativar, desativar, atualizar e desinstalar, com confirmação, auditoria, preservação de dados por omissão e rollback seguro.
- Separar ativação na instância/household de autorização e preferências por utilizador; impedir acesso direto a APIs de módulos desativados ou não autorizados.
- Integração opcional entre módulos: calendário funciona autonomamente e pode receber vencimentos do Financeiro quando ambos estiverem ativos, sem dependências circulares.
- Avaliar instalação lógica de módulos já distribuídos no monorepo/monólito modular como primeira abordagem. Distribuição independente de código, marketplace, microserviços e containers por módulo ficam fora do escopo inicial, salvo necessidade e decisão futuras.

#### Critérios de aceitação futuros

Uma instalação pode utilizar apenas os módulos selecionados; o catálogo reflete o estado real; dependências e permissões são verificadas no backend; desativar um módulo não elimina histórico nem compromete os restantes; backup/restauro e atualização preservam dados e configuração; testes de isolamento por household e de ciclo de vida demonstram comportamento seguro.

#### Relações

#29 — perfis, preferências e seletor de módulos; #28 — calendário financeiro; #5 — design system, iniciativa separada. A existência desta issue não autoriza mudanças de arquitetura, desenvolvimento ou deployment.

#### Comentários no GitHub

**guiazca, 07/12/2026**

**Avaliação de complexidade e tempo (07/12/2026)**

- Complexidade: Muito alta
- Tempo estimado: 1–2 meses

Plataforma de módulos instaláveis, com decisão de arquitetura grande. Backlog.

_Estimativa indicativa, feita a partir do texto do issue e sem leitura do código. Não altera decisões do proprietário nem o estado do issue._

**guiazca, 19/12/2026**

Arrumado como ideia (etiqueta `ideia`); reabrir quando for para avançar.

---

### #33 — [Futuro · Gate 6] Notificações push no telemóvel

_Origem: issue #33 (GitHub), etiqueta `ideia`. Fechada em 23/12/2026 com referência a este documento._

#### Estado: backlog — NÃO IMPLEMENTAR AGORA

Pedido do proprietário em 26/11/2026. Registar apenas para futuro; sem urgência. Não incluir na rotina autónoma diária, não reservar áreas, não criar branches nem iniciar investigação ou implementação até autorização expressa do proprietário e abertura do Gate 6.

#### Objetivo futuro

Receber notificações do Home ERP no telemóvel (Android/iOS), por exemplo vencimentos de contas e cartões, compromissos do calendário financeiro (#28) e outros eventos autorizados.

#### Pontos a avaliar quando autorizado

- Web Push/PWA versus aplicação nativa; compatibilidade e requisitos self-hosted.
- Preferências por utilizador, tipo de evento, dispositivo, horários e consentimento.
- Evitar notificações duplicadas; respeitar isolamento por household, revogação de acesso e privacidade no ecrã bloqueado.
- Sem dados financeiros ou pessoais sensíveis no conteúdo push por omissão.

Relacionar futuramente com perfil e preferências (#29) e catálogo de módulos (#30). Não escolher tecnologias ou dependências nesta fase. Não altera as prioridades atuais nem autoriza releases ou deployment.

#### Comentários no GitHub

**guiazca, 07/12/2026**

**Avaliação de complexidade e tempo (07/12/2026)**

- Complexidade: Alta
- Tempo estimado: 2–3 semanas

Web Push ou PWA, preferências e consentimento. Gate 6, não iniciar.

_Estimativa indicativa, feita a partir do texto do issue e sem leitura do código. Não altera decisões do proprietário nem o estado do issue._

**guiazca, 19/12/2026**

Arrumado como ideia (etiqueta `ideia`); reabrir quando for para avançar.

---

### #34 — [Novo projeto] Monitor de preços e jogos grátis

_Origem: issue #34 (GitHub), etiqueta `ideia`. Fechada em 23/12/2026 com referência a este documento._

#### Objetivo

Registar no backlog do Home ERP uma funcionalidade para acompanhar preços de jogos, promoções e ofertas de jogos gratuitos diariamente, na Steam e noutras plataformas.

#### Escopo proposto (a validar)

- Steam, Epic Games Store, GOG, Humble Bundle e outras lojas legítimas.
- Descoberta diária de ofertas gratuitas, distinguindo jogos para conservar permanentemente, testes/fins de semana gratuitos e ofertas condicionadas a subscrição.
- Lista de jogos a acompanhar, preço atual em EUR (região Portugal), histórico de preços, desconto, mínimo histórico quando disponível e alertas de preço-alvo.
- Alertas de novos jogos grátis, promoções e expiração das ofertas, com ligação à loja original; evitar notificações duplicadas.
- Possibilidade de marcar jogos já resgatados/adquiridos e de selecionar plataformas.

#### Relação com outros projetos

Relacionado com #26 (Seguidor de preços). Avaliar reutilização do motor de monitorização, histórico e notificações, mantendo um domínio próprio para jogos.

#### Estado

Ideia de backlog, sem prioridade ou milestone definidos. As plataformas adicionais e requisitos detalhados são propostas, não decisões aprovadas. Não iniciar implementação, investigação técnica ou alterações de código até nova orientação do proprietário.

#### Comentários no GitHub

**guiazca, 07/12/2026**

**Avaliação de complexidade e tempo (07/12/2026)**

- Complexidade: Muito alta
- Tempo estimado: 3–4 semanas

Vários integradores de lojas, histórico de preços e alertas. Ainda sem prioridade definida.

_Estimativa indicativa, feita a partir do texto do issue e sem leitura do código. Não altera decisões do proprietário nem o estado do issue._

**guiazca, 19/12/2026**

Arrumado como ideia (etiqueta `ideia`); reabrir quando for para avançar.

---

### #103 — refactor(architecture): propose and organize monorepo folder structure by domain and responsibility

_Origem: issue #103 (GitHub), etiqueta `ideia`. Fechada em 23/12/2026 com referência a este documento._

#### Contexto

O crescimento do Home ERP tornou a organização dos ficheiros difícil de navegar e manter. A árvore atual da main já tem `apps/api`, `apps/web` e `apps/backup-agent`, mas a API concentra numerosos domínios e componentes transversais diretamente em `src/`, e a Web concentra páginas em `src/pages`. Precisamos de uma estrutura consistente, escalável e fácil de entender por humanos e agentes, preparando a evolução para outros módulos sem misturar responsabilidades.

#### Primeira etapa — proposta, sem mover código

- [ ] Inventariar a estrutura do monorepo (API, Web, backup-agent, packages existentes, testes, documentação, scripts, deploy, configuração e skills).
- [ ] Identificar ficheiros/pastas excessivamente grandes, responsabilidades misturadas, duplicações, dependências circulares e convenções inconsistentes, com exemplos concretos.
- [ ] Propor uma árvore de pastas alvo, organizada por domínio/funcionalidade e responsabilidade, distinguindo núcleo partilhado, financeiro e módulos futuros quando fizer sentido. Na Web, avaliar co-localização de páginas, componentes, hooks, serviços e testes por funcionalidade; na API, preservar limites de domínio e módulos NestJS.
- [ ] Definir convenções de nomes, localização de testes, fixtures, utilitários, contratos, componentes partilhados e regras de dependência entre domínios. Evitar pastas genéricas que se tornem depósitos de código e níveis de abstração desnecessários.
- [ ] Apresentar mapa origem → destino, impacto, alternativas, riscos e plano incremental de migração. Registar proposta arquitetural/ADR conforme AGENTS.md e Engineering Standard; aguardar aprovação do proprietário antes de executar a reorganização.

#### Segunda etapa — só após aprovação

- [ ] Reorganizar um projeto/domínio por vez, em branches e PRs pequenos, preservando histórico com movimentações identificáveis e separando movimentos mecânicos de refatorações funcionais.
- [ ] Atualizar imports, aliases, exports, configuração TypeScript/Vite/NestJS, workspaces, caminhos de testes, scripts, Docker, CI e referências documentais afetadas.
- [ ] Preservar contratos API, comportamento funcional, regras financeiras, isolamento de dados e limites transacionais. Não alterar schema, migrations, dependências ou arquitetura de runtime sem autorização específica.
- [ ] Executar lint, typecheck, build, testes unitários, integração e verificações de CI relevantes a cada etapa. Manter cobertura e demonstrar ausência de regressões nos testes executados.
- [ ] Documentar a estrutura final e as convenções para novos módulos e agentes.

#### Relações e restrições

Relacionar com #99 (decomposição de imports.service.ts), #100 (dependências), #5 (Component Library/Storybook) e #30 (módulos instaláveis), sem antecipar essas iniciativas nem duplicar trabalho. Manter o monorepo existente; não introduzir microserviços, novos frameworks ou ferramentas de monorepo apenas para reorganizar pastas.

Backlog de dívida técnica: não interromper a estabilização do financeiro. Não iniciar implementação agora. Quando autorizado, trabalhar incrementalmente, um domínio por chat, sem browser nesta fase (validação posterior por funcionalidade), sem produção, dados reais, deployment, releases ou merge automático. Não atribuir ao worker diário.

#### Comentários no GitHub

**guiazca, 07/12/2026**

**Avaliação de complexidade e tempo (07/12/2026)**

- Complexidade: Alta
- Tempo estimado: 1–2 dias (proposta); 5+ dias (reorganização)

Mover código de domínio é um refactor grande e não essencial, fora do congelamento funcional. Recomendo apenas a proposta.

_Estimativa indicativa, feita a partir do texto do issue e sem leitura do código. Não altera decisões do proprietário nem o estado do issue._

**guiazca, 19/12/2026**

Etiqueta ideia por decisão do proprietário (19/12/2026).

---

### #155 — spike(architecture): avaliar gestão de estado global e de formulários no frontend

_Origem: issue #155 (GitHub), etiqueta `ideia`. Fechada em 23/12/2026 com referência a este documento._

#### Objetivo

Avaliar as ferramentas disponíveis no momento da execução e decidir a arquitetura de gestão de estado do Home ERP antes de implementar a proteção transversal de formulários (#154, UI-022). Redux Toolkit é um candidato preferido pelo proprietário, não uma decisão já tomada.

#### Avaliação

- [ ] Inventariar a arquitetura atual (React, React Query, router, estado local e componentes).
- [ ] Comparar Redux Toolkit, Zustand, Context/useReducer e outras alternativas relevantes e mantidas na data da avaliação; considerar também manter a arquitetura atual.
- [ ] Avaliar integração com React Query sem duplicação do cache de dados do servidor, gestão de formulários pendentes, bloqueio de navegação, preferências, estado entre módulos e isolamento/limpeza por sessão e household.
- [ ] Comparar manutenção, maturidade, documentação, licenciamento, compatibilidade, desempenho, tamanho do bundle, complexidade, DevTools, TypeScript, testabilidade e segurança (não persistir segredos ou dados financeiros inadvertidamente).
- [ ] Consultar documentação oficial e versões atuais; preparar uma prova de conceito pequena e descartável se necessária, incluindo navegação interna com alterações não guardadas. Não introduzir dependências na aplicação definitiva nesta fase.
- [ ] Registar matriz de comparação, recomendação fundamentada, custos e riscos da adoção, e proposta de ADR para aprovação do proprietário. Coordenar com Component Library (#5) e permissões frontend (#152).

#### Dependência

A decisão arquitetural desta issue precede a implementação de #154. Não pressupor que Redux sozinho resolve o bloqueio de navegação; avaliar integração com o router e ferramentas de formulário.

#### Âmbito

Backlog após publicação experimental, sem prazo nem responsável definidos. Esta é uma investigação, não autorização para refatoração geral ou adoção de uma biblioteca. Não bloqueia a publicação experimental. Testes/protótipos apenas com dados fictícios.

#### Comentários no GitHub

**guiazca, 07/12/2026**

**Avaliação de complexidade e tempo (07/12/2026)**

- Complexidade: Média
- Tempo estimado: 2–3 dias (spike)

Investigação e proposta de ADR, sem implementação. Bloqueia o #154.

_Estimativa indicativa, feita a partir do texto do issue e sem leitura do código. Não altera decisões do proprietário nem o estado do issue._

**guiazca, 19/12/2026**

Etiqueta ideia por decisão do proprietário (19/12/2026). Continua a bloquear o #252 (UI-022), por isso a decisão de arquitetura de estado ainda é necessária antes desse trabalho.
