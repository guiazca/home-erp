# ADR-0014 — Localização do projeto e repositório privado

| Campo | Valor |
| --- | --- |
| **Estado** | Aceite |
| **Data** | 2026-08-08 |
| **Gate** | 0 |
| **Aprovador** | Proprietário |

## Contexto

O relatório F0 foi produzido num sandbox Debian a correr como `root`, e recomendou
`~/dev/home-erp` com a ressalva de que o caminho teria de ser resolvido na máquina
real.

A descoberta no host real, a 8 de agosto de 2026, revelou um ambiente
completamente diferente — ver
[descoberta de ambiente](../operations/02-environment-discovery.md).

Foram encontrados dois factos relevantes:

1. O utilizador real é `guilhermecarvalho` (uid 501), não `root`. O risco de criar
   ficheiros pertencentes a `root` não existe.
2. A pasta `~/DevFolder`, que é a convenção de trabalho do proprietário, **é ela
   própria um repositório Git** — um clone de um curso, sem remote, com cerca de
   trinta projetos como diretórios não versionados.

## Decisão

O projeto vive em **`/Users/guilhermecarvalho/DevFolder/home-erp`**, com
repositório Git próprio, publicado como **repositório privado** em
`github.com/guiazca/home-erp`.

## Alternativas consideradas

### `~/dev/home-erp`, como recomendado pelo F0

Recusado. Não existe `~/dev` nesta máquina; a convenção real do proprietário é
`~/DevFolder`. Criar `~/dev` introduziria uma segunda convenção de localização de
projetos — precisamente um dos riscos que o próprio F0 identificou.

### Manter em `~/DevFolder` sem repositório próprio

Recusado. Os ficheiros ficariam como untracked do repositório exterior, e um
`git add .` executado em `~/DevFolder` cometeria o projeto inteiro — incluindo
eventuais ficheiros de ambiente — num repositório errado e sem remote.

### Repositório público

Recusado. O repositório conterá, ao longo do tempo, o modelo de dados de um sistema
que guarda informação financeira e médica de uma família concreta, mais os seus
runbooks operacionais e o seu threat model. Nada disso beneficia de exposição
pública.

## Mitigação do aninhamento

Ter `.git` próprio resolve a maior parte do problema: o repositório exterior passa a
ver `home-erp` como repositório embutido, e não como ficheiros soltos.

Fica em aberto, como recomendação ao proprietário, acrescentar `home-erp/` ao
`.gitignore` de `~/DevFolder` — alteração de uma linha, fora do âmbito deste
repositório, que elimina completamente o risco.

## Configuração do repositório

| Item | Valor |
| --- | --- |
| Nome humano | Home ERP |
| Slug e repositório | `home-erp` |
| Proprietário | `guiazca` (conta pessoal) |
| Descrição | `Private self-hosted ERP for personal and family management` |
| Visibilidade | **Privado** |
| Branch principal | `main` |

Proteção de `main`, conforme
[política de commits e revisão](../constitution/07-commit-and-review-policy.md):
alterações por pull request, resolução de conversas, proibição de `push --force` e
de eliminação da branch, squash merge, sem exigência de segunda aprovação enquanto
houver um único mantenedor.

## Consequências

### Positivas

- Respeita a convenção de trabalho existente do proprietário.
- Não exige `sudo` nem produz ficheiros com proprietário incorreto.
- Isolamento face ao repositório exterior.
- Repositório privado desde o primeiro commit — nunca houve janela de exposição.

### Negativas

- O projeto vive dentro da árvore de outro repositório Git, o que é invulgar e pode
  confundir ferramentas que procurem a raiz de repositório por ascensão de
  diretórios.
- Enquanto o `.gitignore` exterior não for ajustado, `home-erp` aparece como
  entrada não versionada no estado do repositório de fora.

### Riscos aceites

O aninhamento é aceite conscientemente, em troca de respeitar a convenção do
proprietário. O risco residual é conhecido, documentado e tem mitigação de uma linha
disponível.

## Quando reconsiderar

- Se o repositório exterior `~/DevFolder` for reorganizado ou eliminado.
- Se alguma ferramenta do fluxo de trabalho falhar por causa do aninhamento.
- Se o proprietário adotar uma convenção diferente para localização de projetos.
