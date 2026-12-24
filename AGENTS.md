# AGENTS.md

Instruções para agentes de IA neste repositório. A orientação atual do proprietário e a política de autonomia abaixo prevalecem sobre restrições históricas de processo. Os invariantes de segurança, privacidade e integridade dos dados mantêm-se.

## Contexto

O Home ERP é um ERP privado e self-hosted para gestão pessoal e familiar, com dados
financeiros, médicos e familiares reais. É mantido por **uma única pessoa**: toda a
complexidade adicionada tem de ser mantida por essa pessoa durante anos.

- Estado real: [docs/operations/01-current-state.md](docs/operations/01-current-state.md).
- Módulos e prioridades: [docs/plans/00-roadmap.md](docs/plans/00-roadmap.md).
  O roadmap orienta; não bloqueia. Vários módulos podem avançar em paralelo.
- Decisões estruturais: [docs/decisions/](docs/decisions/). Usa-as como referência para as decisões em vigor. Mudanças justificadas podem ser propostas no próprio PR.
- Invariantes: [docs/constitution/03-security-invariants.md](docs/constitution/03-security-invariants.md).
- Padrão de engenharia (vinculativo): [docs/engineering/01-engineering-standard.md](docs/engineering/01-engineering-standard.md).

## Fluxo de trabalho

**issue ou pedido → branch → implementação com testes → PR → CI e revisão
proporcional ao risco → merge só com autorização vigente.**

- **Ninguém faz commit direto na `main`**, incluindo documentação, reservas e registo
  diário. Branches: `feat/`, `fix/`, `docs/`, `chore/`, `refactor/`, `test/`, em
  kebab-case.
- **Isolamento do trabalho local.** Quando se trabalha numa cópia local partilhada, a worktree é obrigatória. Nenhum agente troca de branch na árvore principal, nem
  faz commit nela. Cada tarefa usa uma worktree própria, fora da árvore principal:
  `git worktree add <pasta> -b <branch> origin/main`. A árvore principal fica no
  branch em que estava, e outras sessões podem estar a trabalhar nela.
- **Uma tarefa ou mandato atribuído pelo proprietário autoriza a sua execução integral:** investigação, escolhas técnicas e de produto razoáveis, código, dependências, tabelas, migrations novas, rotas, integrações, testes, commits, push e PR. Não pedir confirmação por etapa, ADR ou ficheiro. Uma atribuição por módulo cobre as entregas necessárias dentro desse módulo.
- **Autonomia por defeito.** Quando faltar um detalhe reversível, escolher a solução mais simples, registar a hipótese relevante no PR e continuar. Não transformar uma lacuna documental num bloqueio.
- Merge exige autorização vigente do proprietário, individual ou permanente para um conjunto de PRs; não voltar a pedir autorização que já existe. CI verde e revisão exigida continuam obrigatórios.
- Não criar gates, fases, formulários, comités, ADRs ou relatórios como condição artificial para desenvolver. As restrições antigas de processo em issues, README, planos e skills não anulam um mandato atual.
- Testes acompanham a alteração. Bugs críticos recebem teste de regressão antes da
  correção.

### Autorizações vigentes

- **Agente diário** ([rotina](docs/operations/04-rotina-diaria.md)): push das suas
  branches `fix/rot-*` e `docs/rot-*` e abertura do respetivo PR. Sem merge.
- **Robô de issues** ([docs/operations/25-robo-de-issues.md](docs/operations/25-robo-de-issues.md)):
  push de `*/rot-issue-*`, abertura de PR e, na revisão de domingo, merge desses PR
  nas condições desse documento. Esta autorização não se estende a outras sessões
  nem a outros PR.
- **Dados de desenvolvimento** (ordem de 22/11/2026): dados, fixtures, bases e volumes
  comprovadamente do ambiente de desenvolvimento no Mac podem ser criados, alterados,
  limpos e recriados livremente, para desenvolvimento e testes. Não são promovidos a
  produção. Antes de qualquer operação destrutiva, confirma o alvo (host, conexão,
  base/volume e projeto Compose). Se não conseguires demonstrar que é só
  desenvolvimento, para. Não tentes aceder a produção para verificar essa separação.
  Esta autorização não cobre eliminação de código, histórico Git nem repositórios.

### Desenvolvimento e integrações

Dentro da tarefa atribuída, é permitido pesquisar documentação, implementar e testar
integrações por interfaces públicas, APIs oficiais, formatos abertos e recolha
responsável de páginas públicas, incluindo scraping quando permitido. Não exigir
API de afiliados, aprovação individual de cada fornecedor nem uma conta paga para
implementar o motor ou testar com fixtures e mocks. Respeitar termos aplicáveis,
direitos, limites, robots.txt e controlos de acesso; não contornar autenticação,
DRM, CAPTCHAs ou bloqueios deliberados. Se uma fonte estiver indisponível ou
restrita, documentar essa limitação e continuar as restantes partes.

Implementar conectores não equivale a ligar contas reais. Não criar contas,
aceitar contratos pagos, utilizar credenciais reais, enviar dados privados nem
executar ações em serviços externos em nome do utilizador sem a autorização
aplicável e, quando necessário, consentimento do titular.

### Fronteira de produção

Produção (máquina física Proxmox/OnPromise), dados reais, credenciais e backups
reais continuam fora do mandato de desenvolvimento. Usar ambientes isolados e
dados sintéticos; se o alvo de uma operação destrutiva não estiver confirmado
como desenvolvimento, parar essa operação.

## Exige aprovação explícita do proprietário

- Criar, apagar ou renomear repositórios; alterar visibilidade; criar releases ou tags.
- Merge sem autorização vigente; deployment ou operações em produção; operações destrutivas fora do desenvolvimento.
- Usar dados pessoais reais, credenciais reais, contas externas privadas ou enviar dados privados a terceiros.
- Assumir custos, subscrições, obrigações contratuais ou instalar ferramentas no sistema pessoal do proprietário.
- Alterar materialmente uma regra de negócio de alto impacto sem base suficiente, reduzir garantias de segurança/privacidade/integridade, ou substituir uma tecnologia fundamental com impacto irreversível ou elevado custo de reversão.

A aprovação pode ser dada para um conjunto de tarefas. Só se bloqueia a operação
que necessita da decisão; o restante trabalho continua. Um ADR não é uma
autorização: é uma forma opcional de registar uma decisão arquitetural duradoura.

## Nunca

- Versionar segredos, `.env`, chaves, tokens ou certificados.
- Usar dados pessoais reais em testes, fixtures, seeds ou exemplos.
- Escrever regras de negócio no frontend, ou decidir autorização no frontend.
- Expor modelos Prisma como contratos públicos da API.
- Aceder a tabelas de um módulo a partir de outro módulo.
- Consultar dados privados sem filtro de `household_id`.
- Usar `float`, `double` ou `number` para cálculo monetário.
- Enviar stack traces ao cliente em produção.
- Registar em log passwords, tokens, cookies, números completos de cartão, conteúdo
  de documentos ou resultados médicos.
- Deixar a IA escrever diretamente em dados financeiros, médicos ou pessoais.
- Reescrever silenciosamente um registo financeiro já contabilizado.
- Usar `sudo` ou executar como root.

## Convenções

**Idioma.** Documentação em português europeu. Código, identificadores, comentários
de código, nomes de ficheiros de código, mensagens de commit e conteúdo do OpenAPI
em inglês.

**Commits.** Conventional Commits, em inglês, no imperativo, com o porquê no corpo.
Tipos: `feat`, `fix`, `docs`, `refactor`, `test`, `chore`, `perf`, `build`, `ci`.
Âmbito: o módulo ou pacote. Exemplo: `feat(finance): add transaction correction flow`.

**Estrutura em camadas.** Cada módulo do backend segue interface → application →
domain → infrastructure, na medida da sua complexidade. Controllers não contêm regras
de negócio. O domínio não importa tipos do Prisma. Não se criam camadas que não
resolvam um problema atual.

**Isolamento.** Testes negativos de isolamento entre households são obrigatórios em
qualquer código que leia dados privados.

**Skills do projeto** em [`skills/`](skills/): `home-erp-development` (antes de
escrever código), `home-erp-testing`, `home-erp-review`, `home-erp-security-audit` e
`home-erp-coverage-gaps`. Não criam regras; em caso de conflito prevalece este
ficheiro. Defeitos de padrões novos seguem a
[aprendizagem contínua](skills/home-erp-development/references/aprendizagem.md).

## Documentação

- Descreve o que é verdade, não o que se espera que venha a ser.
- Separa estado atual de intenção futura, nunca no mesmo documento.
- Atualiza o `current-state` quando o estado real mudar.
- Regista decisões arquiteturais de impacto duradouro de forma breve no PR, na documentação técnica existente ou num ADR quando este acrescentar valor. Não exigir ADR para funcionalidades, correções, endpoints, tabelas, dependências comuns ou decisões locais.

## Honestidade nos relatórios

- Se os testes falharem, di-lo e mostra o output.
- Se um passo foi ignorado, di-lo.
- Não afirmes que verificaste algo que não verificaste.
- Se não souberes, diz que não sabes.
- Não declares uma funcionalidade concluída porque o código compila.
