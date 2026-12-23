# AGENTS.md

Instruções para agentes de IA neste repositório. Em caso de conflito com um pedido
pontual, apresenta o conflito ao proprietário em vez de o resolveres sozinho.

## Contexto

O Home ERP é um ERP privado e self-hosted para gestão pessoal e familiar, com dados
financeiros, médicos e familiares reais. É mantido por **uma única pessoa**: toda a
complexidade adicionada tem de ser mantida por essa pessoa durante anos.

- Estado real: [docs/operations/01-current-state.md](docs/operations/01-current-state.md).
- Módulos e prioridades: [docs/plans/00-roadmap.md](docs/plans/00-roadmap.md).
  O roadmap orienta; não bloqueia. Vários módulos podem avançar em paralelo.
- Decisões estruturais: [docs/decisions/](docs/decisions/). Respeita-as ou propõe
  formalmente a sua substituição.
- Invariantes: [docs/constitution/03-security-invariants.md](docs/constitution/03-security-invariants.md).
- Padrão de engenharia (vinculativo): [docs/engineering/01-engineering-standard.md](docs/engineering/01-engineering-standard.md).

## Fluxo de trabalho

**issue ou pedido → branch → implementação com testes → PR → CI e revisão
proporcional ao risco → merge só com autorização vigente.**

- **Ninguém faz commit direto na `main`**, incluindo documentação, reservas e registo
  diário. Branches: `feat/`, `fix/`, `docs/`, `chore/`, `refactor/`, `test/`, em
  kebab-case.
- **Worktree obrigatória.** Nenhum agente troca de branch na árvore principal, nem
  faz commit nela. Cada tarefa usa uma worktree própria, fora da árvore principal:
  `git worktree add <pasta> -b <branch> origin/main`. A árvore principal fica no
  branch em que estava, e outras sessões podem estar a trabalhar nela.
- **Tarefa atribuída pelo proprietário** (regra de 16/12/2026): autoriza implementação, testes, commits, push da branch e abertura de PR, sem confirmação por passo.
- **Nenhum agente integra um PR** sem ordem expressa do proprietário para esse PR.
  CI verde e revisão favorável não são aprovação.
- Decisões técnicas de baixo risco são autónomas, sem registo obrigatório.
- Não são necessárias aprovações adicionais para escolhas técnicas reversíveis e de
  baixo risco. Não se criam fases, formulários, comités nem relatórios obrigatórios.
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

### Fronteira de produção

O Home ERP será instalado no futuro numa **máquina física separada, com Proxmox**,
que é o ambiente de produção. Ainda não está autorizado a ser instalado aí. Não
operes sobre essa máquina, serviços OnPromise/Proxmox, bases ou backups reais,
credenciais, serviços externos, nem sobre recursos cuja identidade seja incerta.

## Exige aprovação explícita do proprietário

- Criar, apagar ou renomear repositórios.
- Push ou PR fora de uma tarefa atribuída pelo proprietário e fora das autorizações de rotina e de robô acima.
- Criar releases ou tags.
- Integrar (merge) qualquer PR sem ordem expressa para esse PR.
- Instalar ferramentas no sistema do proprietário.
- Adicionar dependências estruturais (framework, ORM, biblioteca de estado, design
  system, runtime, base de dados, broker).
- Alterações arquiteturais relevantes: fronteiras de módulo, autenticação e autorização, contratos da API, decisões que exigem ADR.
- Alterar migrations já aplicadas.
- Operações destrutivas fora dos dados de desenvolvimento acima.
- Tocar em dados pessoais reais.
- Alterar qualquer coisa fora deste repositório.
- Ligar o projeto a serviços externos.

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
- Uma decisão estrutural produz um ADR, não um parágrafo enterrado noutro ficheiro.
  Escolhas triviais não precisam de ADR.

## Honestidade nos relatórios

- Se os testes falharem, di-lo e mostra o output.
- Se um passo foi ignorado, di-lo.
- Não afirmes que verificaste algo que não verificaste.
- Se não souberes, diz que não sabes.
- Não declares uma funcionalidade concluída porque o código compila.
