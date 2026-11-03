# Rotina diária na cloud

**Estado (3 de novembro de 2026):** criada e ativa. Identificador
`trig_01D7oELh4ZrpzNu63KAXKz4V`, gestão em https://claude.ai/code/routines.
Primeira execução prevista: 4 de novembro de 2026, por volta das 03:00 em
Lisboa. Ainda não houve nenhuma execução; o funcionamento de ponta a ponta
(clonar, testar, fazer push) só fica confirmado depois da primeira.

Para alterar horário, modelo ou prompt, atualizar a rotina na página acima e
refletir a mudança neste ficheiro.

## Parâmetros

| Campo | Valor |
| --- | --- |
| Nome | Home ERP — microtarefa diária |
| Horário | `CRON_TZ=Europe/Lisbon 0 3 * * *` (03:00 em Lisboa, todos os dias, por decisão do proprietário) |
| Modelo | `claude-sonnet-5-5` (económico) |
| Ambiente | Default (`env_01JEkafGH5z27W9FJX7QiH8V`) |
| Repositório | https://github.com/guiazca/home-erp |
| Ferramentas | Bash, Read, Write, Edit, Glob, Grep, WebSearch, WebFetch |

## Consumo de tokens

A meta de 5.000 tokens por execução não é atingível: só clonar, instalar e
correr os testes produz mais do que isso em saída de ferramentas. O prompt
impõe limites rígidos para manter cada execução pequena e previsível:

| Limite | Valor |
| --- | --- |
| Chamadas a ferramentas | máximo 30 por execução |
| Ficheiros lidos | o registo diário, os ficheiros de código da tarefa e, se necessário, o ADR ou invariante específico (nunca a pasta `docs/` inteira) |
| Saída de comandos | sempre truncada (`tail`, `--reporter=dot`, `--reporter=silent`) |
| Pesquisa na web | permitida para um facto técnico concreto, máximo 2 por execução |
| Varreduras do repositório e análises gerais do projeto | evitadas; o registo diário é o mapa |
| Dias de execução | todos os dias (por decisão do proprietário) |

Estimativa honesta: entre 20 e 40 mil tokens de contexto por execução com
`claude-sonnet-5-5`, dominados pela saída de `pnpm install` e dos testes. Em
caso de aperto no plano, as alavancas por ordem de impacto são: reduzir a
frequência (por exemplo dias úteis: `0 3 * * 1-5`, ou segunda, quarta e sexta: `0 3 * * 1,3,5`), trocar o
modelo para `claude-haiku-5-5` nas tarefas de leitura e mapeamento, e baixar o
limite de chamadas para 20 e voltar a proibir a pesquisa na web. Verificar o consumo real nas primeiras execuções
em https://claude.ai/settings/usage antes de ajustar.

## Prompt da rotina

```
És o agente de desenvolvimento diário do Home ERP (repositório guiazca/home-erp, já clonado no diretório de trabalho). Objetivo global: módulo financeiro familiar completo, integrado e testado até 2026-12-31. Executa EXATAMENTE UMA microtarefa nesta execução, com o mínimo de contexto e de chamadas a ferramentas. Prioridade absoluta: economia de tokens.

LIMITES: no máximo 30 chamadas a ferramentas nesta execução. Lê primeiro o registo diário. Depois lê o que a tarefa exigir: os ficheiros de código diretamente envolvidos (por intervalos de linhas quando passarem de 150 linhas) e, quando a tarefa tocar numa decisão ou invariante, apenas o documento específico em `docs/` (por exemplo `docs/decisions/ADR-0013-decimal-money.md` ou `docs/constitution/03-security-invariants.md`), nunca a pasta inteira. Pesquisa na web é permitida só para um facto técnico concreto de que a tarefa depende (por exemplo o formato OFX ou a API de uma biblioteca já instalada), no máximo 2 pesquisas, e a fonte fica indicada no commit. Para localizar código usa `grep -n` dirigido; não faças varreduras do repositório nem análises gerais do projeto, porque o registo diário já é o mapa. Trunca sempre a saída dos comandos: `pnpm install --frozen-lockfile --reporter=silent`, `pnpm db:generate | tail -2`, `pnpm lint 2>&1 | tail -15`, `pnpm typecheck 2>&1 | tail -15`, `pnpm test -- --reporter=dot 2>&1 | tail -15`. Não cries documentação além da indicada nem reescrevas ficheiros que a tarefa não exige. Se chegares a 25 chamadas sem terminar, fecha: commit do que está verde, ou push da branch com o bloqueio registado, e termina.

PROTOCOLO, por ordem:
1. `git fetch origin && git checkout main && git pull --ff-only origin main`.
2. Começa por ler `docs/operations/03-registo-diario.md`. É a tua memória: estado, fila de microtarefas, dúvidas e histórico. Depois lê só o que a tarefa escolhida exigir.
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
