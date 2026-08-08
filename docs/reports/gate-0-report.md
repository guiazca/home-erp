# Relatório do Gate 0 — Fundação e Decisões

**Data:** 8 de agosto de 2026
**Mandato:** F1 — Fundação documental e repositório privado
**Estado:** concluído do lado documental; aguarda decisão expressa do proprietário

---

## 1. Objetivo do Gate

Aprovar arquitetura, governação, localização do projeto e repositório, produzindo a
fundação documental sobre a qual os Gates seguintes assentam.

**Não-objetivo:** qualquer código, infraestrutura ou aplicação executável.

## 2. O que foi feito

| Categoria | Artefactos |
| --- | --- |
| Normativos da raiz | `README.md`, `AGENTS.md`, `SECURITY.md`, `CHANGELOG.md`, `.gitignore`, `.gitattributes` |
| Constituição | 7 documentos: constituição, princípios de arquitetura, invariantes de segurança, política de dados, protocolo de mudança, definição de Gates, política de commits e revisão |
| Arquitetura | 5 documentos: dossier, fronteiras de módulos, fluxos de dados, estratégia de API, estratégia de frontend |
| Decisões | 14 ADRs, todos no estado Aceite, mais índice e template |
| Segurança | 3 documentos: threat model inicial, classificação de dados, política de segredos |
| Operações | 2 documentos: estado atual e descoberta de ambiente |
| Planos | 4 documentos: roadmap por Gates, plano do Gate 1, escopo do MVP, registo de riscos |
| Scripts | `scripts/secret-scan.sh` |

## 3. Descoberta no host real

O relatório F0 foi produzido num sandbox Debian a correr como `root`. A descoberta
repetida no host real revelou um ambiente inteiramente diferente.

| Item | F0 (sandbox) | Host real |
| --- | --- | --- |
| Utilizador | `root` (uid 0) | `guilhermecarvalho` (uid 501) |
| Sistema | Debian 13.3 | macOS 26.5.2 |
| Arquitetura | `x86_64` | `arm64` |
| GitHub CLI | não instalado | 2.91.0, autenticado como `guiazca` |
| pnpm | não instalado | 10.25.0 |
| Docker | não instalado | 29.1.2 + Compose v2.40.3 |

**Consequências.** O risco de execução como root desapareceu. Nenhuma ferramenta
precisa de ser instalada para o Gate 1. Os procedimentos shell do F0, escritos para
GNU coreutils, não correm em macOS sem alteração.

Detalhe completo em
[docs/operations/02-environment-discovery.md](../operations/02-environment-discovery.md).

## 4. Problema encontrado e resolvido

`~/DevFolder` — a convenção de trabalho do proprietário — **é ela própria um
repositório Git**, sem remote, contendo cerca de trinta projetos como diretórios não
versionados.

`home-erp` foi criada lá dentro e não estava ignorada. Sem correção, um `git add .`
executado em `~/DevFolder` cometeria o projeto inteiro num repositório errado, cujo
`.gitignore` é orientado a Python e não protege um monorepo TypeScript — o que
colidiria diretamente com o critério de secret scan vazio deste Gate.

**Resolvido** dando a `home-erp` o seu próprio `.git`. O repositório exterior passa
a vê-lo como repositório embutido, não como ficheiros soltos.

**Mitigação residual recomendada:** acrescentar `home-erp/` ao `.gitignore` de
`~/DevFolder`. Uma linha, reversível, fora do âmbito deste repositório — decisão do
proprietário.

Registado em
[ADR-0014](../decisions/ADR-0014-repository-location-and-visibility.md).

## 5. Decisões tomadas

As catorze decisões estruturais estão registadas como ADRs:

| ADR | Decisão |
| --- | --- |
| 0001 | Monólito modular em vez de microserviços |
| 0002 | NestJS e TypeScript no backend |
| 0003 | React, TypeScript e Vite no frontend |
| 0004 | PostgreSQL como base de dados única |
| 0005 | Prisma para acesso a dados e migrations |
| 0006 | REST com OpenAPI; GraphQL rejeitado |
| 0007 | Monorepo com pnpm workspaces, sem Nx nem Turborepo |
| 0008 | Cliente da API gerado do OpenAPI, sem DTOs partilhados |
| 0009 | Autenticação interna com sessões, preparada para OIDC |
| 0010 | Storage em filesystem através de um adapter |
| 0011 | Outbox em PostgreSQL para tarefas duráveis, sem Redis |
| 0012 | UUIDv7 gerado pela aplicação como identificador |
| 0013 | Precisão monetária com `numeric` e tipo decimal |
| 0014 | Localização do projeto e repositório privado |

### Divergências face à proposta do F0

1. **`contracts` passou a `api-client`.** Cliente gerado do OpenAPI, sem partilha de
   DTOs internos — ADR-0008.
2. **Backup e restore antecipados para o Gate 5**, em vez de ficarem para o fim.
3. **Localização `~/DevFolder/home-erp`** em vez de `~/dev/home-erp`, para respeitar
   a convenção existente do proprietário — ADR-0014.
4. **Acrescentados** `docs/constitution`, `docs/security`, `docs/history` e
   `SECURITY.md`.
5. **Não criados** `apps/worker`, Nx ou Turborepo.

## 6. Critérios de aprovação

| Critério | Estado | Evidência |
| --- | --- | --- |
| Documentos coerentes e sem contradições | Cumprido | Hierarquia normativa definida na constituição |
| Decisões expressas com alternativas e consequências | Cumprido | 14 ADRs com secções obrigatórias preenchidas |
| Secret scan vazio | Cumprido | Output do `scripts/secret-scan.sh` |
| Ligações internas válidas | Cumprido | Verificação de ligações relativas |
| Repositório privado criado | Cumprido | `github.com/guiazca/home-erp` |
| Nenhum código produzido | Cumprido | Não existe `apps/` nem `packages/` |

## 7. Bloqueios registados

| Bloqueio | Afeta | Ação |
| --- | --- | --- |
| Token GitHub sem scope `workflow` | **Gate 1** | `gh auth refresh -s workflow`, pelo proprietário |
| Espaço em disco a 89% | Gate 5 | Monitorizar |
| Política de dados médicos indefinida | **Gate 7** | Decisão do proprietário |
| RPO, RTO, destino e chave dos backups | **Gate 5** | Decisão do proprietário |
| Escopo do MVP financeiro | Gate 3 | Estudo F1-FIN em curso |

## 8. Rollback

Reverter o commit documental. Não há infraestrutura, dados nem migrations a
desfazer.

## 9. Decisão do proprietário

O Gate 0 requer decisão expressa sobre:

1. Aprovação da arquitetura e das catorze decisões registadas.
2. Confirmação da localização `~/DevFolder/home-erp`.
3. Confirmação de `guiazca` como proprietário do repositório.
4. Autorização para abrir o Gate 1.

Enquanto essa decisão não existir, o Gate 1 permanece fechado.

## 10. Honestidade do relatório

O que este Gate **não** demonstrou, e não pretende ter demonstrado:

- Que a arquitetura escolhida funciona — nada foi executado.
- Que as estimativas de prazo são realistas.
- Que o escopo do MVP está correto — está em revisão pelo F1-FIN.
- Que os documentos sobrevivem ao contacto com o código — só o Gate 1 dirá.
