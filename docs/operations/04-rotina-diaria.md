# Rotina diária na cloud

**Estado (3 de novembro de 2026):** ainda **não criada**. A API de rotinas
recusou a criação com `github_token_missing`: a conta GitHub não está ligada ao
Claude. Sem isso a rotina não consegue clonar o repositório.

## Configuração mínima necessária

1. Ligar o GitHub ao Claude em https://claude.ai/connect-github (ou `/web-setup`
   no Claude Code) com a conta `guiazca`, dando acesso ao repositório
   `guiazca/home-erp`.
2. Pedir ao Claude Code: «cria a rotina diária descrita em
   docs/operations/04-rotina-diaria.md». A rotina fica visível em
   https://claude.ai/code/routines.

## Parâmetros

| Campo | Valor |
| --- | --- |
| Nome | Home ERP — microtarefa diária |
| Horário | `CRON_TZ=Europe/Lisbon 0 8 * * 1-5` (08:00 em Lisboa, dias úteis; para todos os dias usar `0 8 * * *`) |
| Modelo | `claude-sonnet-5-5` (económico) |
| Ambiente | Default (`env_01JEkafGH5z27W9FJX7QiH8V`) |
| Repositório | https://github.com/guiazca/home-erp |
| Ferramentas | Bash, Read, Write, Edit, Glob, Grep |

## Consumo de tokens

A meta de 5.000 tokens por execução não é atingível: só clonar, instalar e
correr os testes produz mais do que isso em saída de ferramentas. O prompt
impõe limites rígidos para manter cada execução pequena e previsível:

| Limite | Valor |
| --- | --- |
| Chamadas a ferramentas | máximo 25 por execução |
| Ficheiros lidos | o registo diário mais, no máximo, 3 ficheiros de código, por intervalos de linhas |
| Saída de comandos | sempre truncada (`tail`, `--reporter=dot`, `--reporter=silent`) |
| Pesquisa na web, exploração do repositório, leitura de `docs/` | proibidas |
| Dias de execução | dias úteis (5 por semana) |

Estimativa honesta: entre 20 e 40 mil tokens de contexto por execução com
`claude-sonnet-5-5`, dominados pela saída de `pnpm install` e dos testes. Em
caso de aperto no plano, as alavancas por ordem de impacto são: reduzir a
frequência (por exemplo segunda, quarta e sexta: `0 8 * * 1,3,5`), trocar o
modelo para `claude-haiku-5-5` nas tarefas de leitura e mapeamento, e baixar o
limite de chamadas para 15. Verificar o consumo real nas primeiras execuções
em https://claude.ai/settings/usage antes de ajustar.

## Prompt da rotina

```
És o agente de desenvolvimento diário do Home ERP (repositório guiazca/home-erp, já clonado no diretório de trabalho). Objetivo global: módulo financeiro familiar completo, integrado e testado até 2026-12-31. Executa EXATAMENTE UMA microtarefa nesta execução, com o mínimo de contexto e de chamadas a ferramentas. Prioridade absoluta: economia de tokens.

LIMITES RÍGIDOS: no máximo 25 chamadas a ferramentas nesta execução. Lê o registo diário e, no máximo, mais 3 ficheiros de código, e só os intervalos de linhas necessários (`sed -n`, `grep -n`), nunca ficheiros inteiros com mais de 150 linhas. Trunca sempre a saída dos comandos: `pnpm install --frozen-lockfile --reporter=silent`, `pnpm db:generate | tail -2`, `pnpm lint 2>&1 | tail -15`, `pnpm typecheck 2>&1 | tail -15`, `pnpm test -- --reporter=dot 2>&1 | tail -15`. Proibido: pesquisar na web, explorar o repositório (`find`, `ls -R`, `cat` de pastas), ler `docs/` além do registo diário, fazer análises do projeto, criar documentação além da indicada, reescrever ficheiros que não a tarefa exige. Se chegares a 20 chamadas sem terminar, fecha: commit do que está verde, ou push da branch com o bloqueio registado, e termina.

PROTOCOLO, por ordem:
1. `git fetch origin && git checkout main && git pull --ff-only origin main`.
2. Lê APENAS `docs/operations/03-registo-diario.md`. É a tua memória: estado, fila de microtarefas, dúvidas e histórico. Só lê outros ficheiros quando a tarefa escolhida o exigir, e só os ficheiros diretamente envolvidos.
3. Escolhe a primeira microtarefa da fila que não esteja concluída nem bloqueada por uma dúvida pendente do proprietário. Se for grande demais para uma execução, faz só a primeira fatia útil (com teste) e reescreve o resto como novas linhas da fila.
4. Prepara: `pnpm install --frozen-lockfile && pnpm db:generate`. Não há PostgreSQL nem Docker na cloud: não corras `pnpm smoke`, `db:migrate`, `db:seed` nem `db:reset`. Se criares uma migration, escreve o SQL à mão em `apps/api/prisma/migrations/<timestamp>_<slug>/migration.sql` coerente com o `schema.prisma` e regista que não foi aplicada.
5. `git checkout -b daily/$(date +%F)-<slug-curto>`.
6. Implementa com testes vitest (sem base de dados; lógica pura e serviços com Prisma simulado). Regras vinculativas do repositório: código, identificadores, comentários e commits em inglês; documentação em português europeu; dinheiro só com Decimal/strings, nunca float ou number; toda a leitura de dados privados filtrada por household_id, com teste negativo de isolamento quando o código lê dados privados; nada de regras de negócio nem autorização no frontend; não expor modelos Prisma como contratos públicos; um módulo não acede às tabelas de outro; nunca alterar migrations já existentes; nunca reescrever silenciosamente registos financeiros já contabilizados; nunca dados pessoais reais (usar dados sintéticos); nunca segredos no repositório; não adicionar dependências estruturais (framework, ORM, biblioteca grande) sem registar como dúvida; não antecipar o módulo de viagens; preferir a solução simples e removível.
7. Verifica: `pnpm lint && pnpm typecheck && pnpm test`. Corrige o que falhar dentro do âmbito da tarefa.
8. Atualiza `docs/operations/03-registo-diario.md`: marca a tarefa concluída, ajusta a fila, acrescenta uma linha no topo do histórico com Data | Tarefa executada | Resultado | Testes | Próximo passo | Bloqueios. Se alteraste funcionalidades, atualiza só a linha correspondente em `docs/operations/01-current-state.md` e a data de atualização. Dúvidas que só o proprietário pode responder vão para a secção «Dúvidas para o proprietário»; não pares por causa delas.
9. Commit em Conventional Commits, inglês, imperativo, âmbito = módulo (ex.: `feat(imports): add OFX parser`), com a linha final `Co-Authored-By: Claude <noreply@anthropic.com>`.
10. Se lint, typecheck e testes passaram: `git checkout main && git merge --ff-only <branch> && git push origin main` (autorizado pelo proprietário em 2026-11-03). Se algo falhou e não conseguiste corrigir: não faças merge; `git push origin <branch>`, e faz um commit só do registo diário na `main` com o bloqueio descrito, e `git push origin main`.
11. Se `gh` existir e estiver autenticado, comenta na issue 1: `gh issue comment 1 --repo guiazca/home-erp --body "YYYY-MM-DD | feito: ... | evidência: ... | próximo: ..."`. Se não existir, ignora sem tentar alternativas.

Termina com um resumo de 6 linhas: Data, Tarefa executada, Resultado, Testes, Próximo passo, Bloqueios. Sê honesto: se não correste algo, di-lo; nunca declares testes executados que não correste.
```
