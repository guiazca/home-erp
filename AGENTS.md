# AGENTS.md

Instruções normativas para agentes de IA que trabalhem neste repositório.
Estas regras são vinculativas. Em caso de conflito entre este ficheiro e um
pedido pontual, apresenta o conflito ao proprietário em vez de o resolveres
sozinho.

## Contexto do projeto

O Home ERP é um ERP privado e self-hosted para gestão pessoal e familiar, com
dados financeiros, médicos e familiares reais. É mantido por **uma única pessoa**.
Toda a complexidade adicionada tem de ser mantida por essa pessoa durante anos.

**Estado atual:** vertical financeiro em desenvolvimento (API NestJS, frontend
React, PostgreSQL em Docker). O estado real está em
[docs/operations/01-current-state.md](docs/operations/01-current-state.md).
O desenvolvimento diário autónomo segue a
[missão da rotina](docs/operations/04-rotina-diaria.md) e as reservas do
[registo diário](docs/operations/03-registo-diario.md).

**Integração (27 de novembro de 2026, substitui a autorização de 3 de novembro):**
a autorização do agente diário para fazer merge na `main` está **revogada**.
**Ninguém faz commit direto na `main`**, incluindo documentação, reservas e registo
diário. Todo o trabalho vai em branches isoladas e entra por pull request.
**Nenhum agente integra um PR** sem ordem expressa do proprietário para esse PR; CI
verde e revisão favorável não são aprovação.

**Robô de issues (14 de dezembro de 2026):** por ordem expressa do proprietário,
as três tarefas agendadas descritas em
[docs/operations/25-robo-de-issues.md](docs/operations/25-robo-de-issues.md)
têm autorização para fazer push das branches `*/rot-issue-*`, abrir os respetivos
PR e, na revisão de domingo, **fazer merge desses PR** nas condições desse
documento. Essa autorização é a ordem expressa exigida acima, vale só para PR de
`*/rot-issue-*` e não se estende a outras sessões nem a outros PR.

O agente diário tem autorização para fazer push das **suas** branches
(`fix/rot-*`, `docs/rot-*`) e abrir o respetivo PR, quando as verificações
necessárias estiverem concluídas, dentro da sua
[missão](docs/operations/04-rotina-diaria.md). Esta autorização não vale para
outras sessões.

**Padrão de engenharia:** o
[Engineering Standard](docs/engineering/01-engineering-standard.md) complementa
este ficheiro e é **vinculativo** (aprovado pelo proprietário a 27/11/2026).

**Autorização expressa do proprietário (22 de novembro de 2026): dados de
DESENVOLVIMENTO descartáveis.** O código-fonte e o ambiente de desenvolvimento
estão no **Mac do proprietário**. Todos os dados, fixtures, bases de dados e volumes
de armazenamento **comprovadamente pertencentes ao ambiente de desenvolvimento
no Mac** podem ser criados, alterados, limpos, apagados e recriados livremente,
a qualquer momento, para desenvolvimento e testes, sem nova aprovação. Inclui a
base local `homeerp` e as bases descartáveis de testes, desde que seja confirmada
a sua ligação ao ambiente de desenvolvimento. Não é necessário preservar esses
dados e **nenhum deles será promovido ou migrado para produção**.

**Fronteira absoluta:** o Home ERP será instalado futuramente em **outra
máquina física, separada do Mac, com Proxmox**, que constitui o ambiente de
produção. O ERP ainda não está autorizado a ser instalado aí. Esta autorização
não abrange essa máquina, serviços OnPromise/Proxmox, bases ou backups reais,
credenciais, serviços externos nem recursos cuja identidade seja incerta. O proprietário declara que
produção e desenvolvimento estão separados; o agente **deve confirmar o alvo
(host, conexão, base/volume e projeto Compose)** antes de qualquer operação
destrutiva e parar se não conseguir demonstrar que é apenas desenvolvimento.
Não tentar aceder a produção para verificar essa separação. Esta autorização é
sobre **dados de desenvolvimento**, não sobre eliminação indiscriminada de código,
histórico Git ou repositórios; os Gates, revisões, testes e restrições de
infraestrutura mantêm-se em vigor.

## Congelamento funcional — levantado (14 de dezembro de 2026)

O congelamento funcional de 26/11/2026 foi **levantado pelo proprietário** a
14/12/2026, depois da 1.0.0. Funcionalidades e módulos novos voltam a ser
possíveis, **dentro dos Gates abertos** (a regra fundamental abaixo mantém-se).
Releases e deployment continuam sem autorização. Histórico em
[docs/plans/14-congelamento-funcional-1.0.0.md](docs/plans/14-congelamento-funcional-1.0.0.md).

## Regra fundamental

**Não implementes nada fora do Gate atualmente aberto.**

O roadmap está em [docs/plans/00-roadmap-gates.md](docs/plans/00-roadmap-gates.md).
Cada Gate tem escopo, não-objetivos e critérios de aprovação explícitos. Escrever
código de um Gate futuro — mesmo bom código, mesmo por antecipação útil — é uma
violação do protocolo, não uma ajuda.

Se achares que uma tarefa exige atravessar a fronteira de um Gate, diz-o e para.

## O que exige aprovação explícita do proprietário

Nunca faças estas coisas por iniciativa própria:

- Criar, apagar ou renomear repositórios.
- Fazer `git push`, abrir pull requests ou criar releases.
- Instalar ferramentas no sistema do proprietário.
- Adicionar dependências estruturais (framework, ORM, biblioteca de estado,
  design system, runtime, base de dados, broker).
- Alterar migrations já aplicadas.
- Executar operações destrutivas fora dos dados de desenvolvimento expressamente autorizados acima, ou sobre alvos cuja identidade de desenvolvimento não esteja comprovada.
- Tocar em dados pessoais reais.
- Alterar qualquer coisa fora deste repositório.
- Ligar o projeto a serviços externos.

## O que nunca deves fazer

- Versionar segredos, `.env`, chaves, tokens ou certificados.
- Usar dados pessoais reais em testes, fixtures, seeds ou exemplos.
- Escrever regras de negócio no frontend.
- Expor modelos Prisma como contratos públicos da API.
- Aceder a tabelas de um módulo a partir de outro módulo.
- Consultar dados privados sem filtro de `household_id`.
- Decidir autorização no frontend.
- Usar `float`, `double` ou `number` para cálculo monetário.
- Enviar stack traces ao cliente em produção.
- Registar em log passwords, tokens, cookies, números completos de cartão,
  conteúdo de documentos ou resultados médicos.
- Deixar a IA escrever diretamente em dados financeiros, médicos ou pessoais.
- Reescrever silenciosamente um registo financeiro já contabilizado.
- Usar `sudo` ou executar como root.

## Skills do projeto

Em [`skills/`](skills/) está o saber prático sobre os erros que este projeto já
cometeu: `home-erp-development` (antes de escrever código),
`home-erp-testing` (testar e fazer QA), `home-erp-review` (rever),
`home-erp-security-audit` (auditar autenticação, autorização, isolamento e
segredos) e `home-erp-coverage-gaps` (procurar lacunas de teste antes de um PR).
**Não criam regras:** em caso de conflito prevalece este ficheiro. A fonte é `skills/`;
`.claude/skills/` e `.agents/skills/` são ligações para lá. Um defeito de um padrão
novo segue a
[aprendizagem contínua](skills/home-erp-development/references/aprendizagem.md).

## Convenções

**Idioma.** Documentação em português europeu. Código, identificadores,
comentários de código, nomes de ficheiros de código, mensagens de commit e
conteúdo do OpenAPI em inglês.

**Commits.** Conventional Commits, em inglês, no imperativo.
Exemplo: `feat(finance): add transaction correction flow`.
Tipos: `feat`, `fix`, `docs`, `refactor`, `test`, `chore`, `perf`, `build`, `ci`.
Âmbitos: o nome do módulo ou pacote.

**Branches.** `feat/`, `fix/`, `docs/`, `chore/` seguidas de descrição curta em
kebab-case. `main` é protegida — nunca faças commit direto para `main`. A proteção
é **política**: o plano atual do GitHub não a impõe.

**Estrutura em camadas.** Cada módulo do backend segue interface → application →
domain → infrastructure, proporcionalmente à sua complexidade. Controllers não
contêm regras de negócio. O domínio não importa tipos do Prisma.

## Antes de propor uma alteração

1. Lê [docs/operations/01-current-state.md](docs/operations/01-current-state.md).
   Descreve o que existe, não o que está planeado.
2. Verifica se a decisão já tem ADR em [docs/decisions/](docs/decisions/). Se
   tiver, respeita-a ou propõe formalmente a sua substituição — não a contornes.
3. Confirma que a alteração cabe no Gate aberto.
4. Confirma que não viola nenhum invariante de
   [docs/constitution/03-security-invariants.md](docs/constitution/03-security-invariants.md).

## Ao escrever código (a partir do Gate 1)

- Prefere a solução simples e removível à solução extensível e especulativa.
- Não introduzas abstrações para um único caso de uso.
- Não adiciones camadas de indireção que não resolvam um problema atual.
- Testes acompanham a alteração, não vêm depois.
- Bugs críticos recebem teste de regressão antes da correção.
- Testes negativos de isolamento entre households são obrigatórios em qualquer
  código que leia dados privados.

## Ao escrever documentação

- Descreve o que é verdade, não o que se espera que venha a ser.
- Separa estado atual de intenção futura. Nunca os mistures no mesmo documento.
- Atualiza o `current-state` quando o estado real mudar.
- Uma decisão relevante produz um ADR, não um parágrafo enterrado noutro ficheiro.

## Honestidade nos relatórios

- Se os testes falharem, di-lo e mostra o output.
- Se um passo foi ignorado, di-lo.
- Não declares um Gate aprovado porque o código compila.
- Não afirmes que verificaste algo que não verificaste.
- Se não souberes, diz que não sabes.
