# Constituição do Projeto

**Estado:** normativo
**Aplica-se a:** todo o projeto, indefinidamente

Este é o documento de mais alta autoridade do projeto. Nenhum ADR, plano, relatório
ou pedido pontual o revoga. Alterá-lo exige o protocolo descrito em
[05-change-protocol.md](05-change-protocol.md).

---

## Artigo 1 — Propósito

O Home ERP existe para organizar informação pessoal e familiar de forma privada,
duradoura e verificável. Não é um produto comercial, não é multi-tenant público e
não se destina a organizações externas.

## Artigo 2 — Restrições fundamentais

Estas restrições moldam todas as decisões técnicas e não são negociáveis por
conveniência:

1. **Um único mantenedor.** Toda a complexidade adicionada tem de ser compreendida
   e mantida por uma só pessoa durante anos, incluindo depois de meses sem tocar
   no código.
2. **Dados sensíveis reais.** Financeiros, médicos e familiares. O custo de uma
   fuga ou de uma perda não é reparável com um pedido de desculpas.
3. **Self-hosted.** Os dados não saem de infraestrutura controlada pelo
   proprietário sem decisão explícita e documentada.
4. **Longevidade sobre novidade.** Uma tecnologia aborrecida e estável vale mais
   do que uma tecnologia interessante e recente.

## Artigo 3 — Princípio da simplicidade justificada

A complexidade só entra no sistema mediante um problema atual e demonstrado.

Não entram por antecipação: microserviços, Kubernetes, Redis, brokers de
mensagens, object storage, motores de pesquisa, GraphQL, ferramentas de build de
monorepo, camadas de cache, feature flags ou abstrações de plugin.

Cada uma destas pode entrar mais tarde quando resolver um problema real. A justificação fica no PR ou na documentação técnica; um ADR é opcional para decisões arquiteturais duradouras.

## Artigo 4 — Primazia dos dados

O sistema serve os dados, não o contrário.

1. Um registo importado de uma fonte externa é **imutável**.
2. Um lançamento financeiro contabilizado não é silenciosamente reescrito.
   Correções fazem-se por reversão, ajuste ou nova revisão ligada à anterior.
3. Todo o dado derivado indica a sua proveniência: fonte, ator, momento, regra ou
   modelo usado, e versão dessa regra ou modelo.
4. Nenhuma operação destrutiva ocorre sem autorização explícita e registo em
   auditoria.
5. Um backup cujo restore nunca foi testado não conta como recuperação.

## Artigo 5 — Segurança fail-closed

Na ausência de uma decisão de autorização afirmativa, o sistema nega o acesso e
falha a operação. Um erro de configuração deve produzir indisponibilidade, nunca
exposição.

Os invariantes concretos estão em [03-security-invariants.md](03-security-invariants.md).

## Artigo 6 — A IA não é fonte de verdade

Resultados produzidos por modelos ou heurísticas automáticas são **sugestões
separadas** do dado original e do dado normalizado.

1. A IA nunca escreve diretamente em dados financeiros, médicos ou pessoais.
2. Uma sugestão automática carrega modelo, versão, confiança e estado de revisão.
3. Só uma ação humana — ou uma regra que o proprietário autorizou previamente e
   por escrito — converte uma sugestão em alteração de dados.
4. Toda a conversão dessas fica em auditoria, identificando que a origem foi
   automática.

## Artigo 7 — Fronteiras de módulo

O sistema é um monólito modular. As fronteiras entre módulos são reais, mesmo
partilhando processo e base de dados.

1. Um módulo não acede às tabelas de outro módulo.
2. Um módulo não importa repositórios internos de outro módulo.
3. A comunicação entre módulos faz-se por interfaces públicas e eventos internos.
4. Uma transação de base de dados pertence a um único módulo.
5. Efeitos duráveis entre módulos passam por outbox transacional.

Detalhe em [docs/architecture/01-module-boundaries.md](../architecture/01-module-boundaries.md).

## Artigo 8 — Prioridades e decisões

O trabalho organiza-se por módulos com prioridades e dependências técnicas, descritos
em [00-roadmap.md](../plans/00-roadmap.md). O roadmap orienta; não impõe uma
sequência. Vários módulos podem avançar em paralelo, em branches separadas.

Uma tarefa ou mandato do proprietário autoriza as escolhas técnicas e de produto necessárias dentro do seu âmbito, incluindo novas funcionalidades, dependências, rotas, tabelas e implementação de integrações. Não exige ADR nem aprovação por etapa. Na falta de um detalhe reversível, decide-se e regista-se a hipótese relevante no PR.

O proprietário reserva para si as decisões de alto impacto sem base suficiente, a redução de garantias de segurança, os dados reais, as operações externas sensíveis, os custos, a produção e as demais operações reservadas no AGENTS.md. O merge pode ser autorizado individualmente ou por mandato permanente. As prioridades, gates históricos e aprovações de processo antigas não bloqueiam tarefas atribuídas. Esta política de autonomia prevalece sobre exigências anteriores de processo, sem reduzir os invariantes de segurança ou a política de dados.

Nenhuma funcionalidade é dada como concluída porque o código compila: a conclusão exige evidência de testes e documentação atualizada.

## Artigo 9 — Reversibilidade

Toda a alteração relevante tem um caminho de retorno conhecido antes de ser
aplicada. Isto inclui migrations, releases, ativação de módulos e integrações
externas.

Uma alteração sem plano de rollback não entra em produção.

## Artigo 10 — Honestidade documental

O documento de estado atual descreve **apenas o que existe**. Intenção futura vive
em planos e ADRs, nunca misturada com o estado presente.

Um relatório que declara sucesso sem evidência é um defeito do processo, tratado
com a mesma seriedade que um bug.

---

## Hierarquia normativa

Em caso de conflito, prevalece por esta ordem:

1. Esta constituição.
2. [Invariantes de segurança](03-security-invariants.md).
3. [Política de dados](04-data-policy.md).
4. [Princípios de arquitetura](02-architecture-principles.md).
5. ADRs aceites, do mais recente para o mais antigo.
6. Roadmap de módulos.
7. Convenções e preferências.
