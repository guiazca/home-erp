# Descoberta do Ambiente de Desenvolvimento

**Data da descoberta:** 8 de agosto de 2026
**Método:** comandos read-only no host real
**Estado:** evidência do Gate 0

---

## Por que este documento existe

O relatório F0, de 4 de agosto de 2026, foi produzido num sandbox de execução — não
na máquina do proprietário. O próprio relatório assinalou essa limitação e
recomendou repetir a descoberta no host real antes de criar seja o que for.

Esta é essa descoberta. **Todas as conclusões operacionais do F0 estão obsoletas.**

## Host real

| Item              | Valor                                                         |
| ----------------- | ------------------------------------------------------------- |
| Utilizador        | `guilhermecarvalho`                                           |
| UID/GID           | `501` / `20 (staff)`                                          |
| Grupos relevantes | `staff`, `admin`, `_developer`                                |
| HOME              | `/Users/guilhermecarvalho`                                    |
| Sistema operativo | macOS 26.5.2 (build 25F84)                                    |
| Arquitetura       | `arm64`                                                       |
| Volume de dados   | 460 GB, 390 GB usados, **49 GB disponíveis, 89% de ocupação** |

## Divergências face ao F0

| Item         | F0 (sandbox)       | Host real                     |
| ------------ | ------------------ | ----------------------------- |
| Utilizador   | `root` (uid 0)     | `guilhermecarvalho` (uid 501) |
| HOME         | `/home/oai`        | `/Users/guilhermecarvalho`    |
| Sistema      | Debian 13.3 trixie | macOS 26.5.2                  |
| Arquitetura  | `x86_64`           | `arm64`                       |
| Espaço livre | ~39 GB (35% uso)   | 49 GB (89% uso)               |

**Consequência.** O risco identificado no F0 de "executar como root e criar ficheiros
com proprietário incorreto" **não se aplica**. Não é necessário `sudo` em nenhum
passo.

**Consequência adicional.** Os procedimentos shell do F0 foram escritos para GNU
coreutils e não correm em macOS sem alteração — por exemplo, `stat -c` é sintaxe
GNU; a equivalente BSD é `stat -f`.

## Ferramentas

| Ferramenta     | F0 (sandbox)  | Host real                  |
| -------------- | ------------- | -------------------------- |
| Git            | 2.47.3        | **2.50.1** (Apple Git-155) |
| GitHub CLI     | não instalado | **2.91.0**                 |
| Node.js        | 22.16.0       | **24.15.0**                |
| npm            | 10.9.2        | **11.12.1**                |
| pnpm           | não instalado | **10.25.0**                |
| Docker         | não instalado | **29.1.2**                 |
| Docker Compose | indisponível  | **v2.40.3-desktop.1**      |

Toda a stack decidida no Gate 0 tem as ferramentas necessárias já instaladas.
**Nada precisa de ser instalado para arrancar o Gate 1.**

Node 24 é uma versão suportada pelo NestJS 11.

## GitHub

| Item                         | Valor                                                          |
| ---------------------------- | -------------------------------------------------------------- |
| Conta autenticada            | `guiazca`                                                      |
| Protocolo para operações Git | SSH                                                            |
| Scopes do token              | `repo`, `read:org`, `read:project`, `gist`, `admin:public_key` |

### Lacuna conhecida

**Falta o scope `workflow`.** Com os scopes atuais é possível criar e usar o
repositório privado, mas **não** fazer push de ficheiros em `.github/workflows/`.

O Gate 1 exige CI — lint, typecheck, testes, verificação de migrations, secret scan.
Portanto esta lacuna **bloqueia o Gate 1** e tem de ser resolvida antes de lá
chegar:

```bash
gh auth refresh -s workflow
```

Ação do proprietário; não deve ser executada automaticamente por um agente.

## Contexto do diretório

`~/DevFolder` é a convenção de trabalho do proprietário e contém cerca de trinta
projetos.

**Facto relevante:** `~/DevFolder` é ele próprio um repositório Git — na branch
`main`, **sem remote configurado** — aparentemente um clone de um curso de agents,
com `1_foundations`, `6_mcp`, `guides`, `setup`, `pyproject.toml` e
`requirements.txt`. Os restantes projetos estão lá como diretórios não versionados.

`home-erp` foi criada dentro desse diretório e, antes deste mandato, não estava
ignorada pelo repositório exterior.

**Risco identificado.** Sem repositório próprio, um `git add .` executado em
`~/DevFolder` cometeria o Home ERP inteiro num repositório errado, sem remote, cujo
`.gitignore` é orientado a Python e não protege um monorepo TypeScript.

**Mitigação aplicada.** `home-erp` passou a ter `.git` próprio. O repositório
exterior passa a vê-lo como repositório embutido, e não como ficheiros soltos.

**Mitigação recomendada, ainda por aplicar.** Acrescentar `home-erp/` ao
`.gitignore` de `~/DevFolder`. É uma linha, é reversível, e elimina o risco
residual. Fica fora do âmbito deste repositório — decisão do proprietário.

Ver [ADR-0014](../decisions/ADR-0014-repository-location-and-visibility.md).

## Observação sobre espaço em disco

O volume está a **89% de ocupação, com 49 GB livres**. Docker Desktop, imagens de
build, volumes de PostgreSQL e ficheiros carregados vão consumir parte disso.

Não bloqueia o Gate 1, mas deve ser monitorizado antes do Gate 5, quando o sistema
passar a guardar dados reais e backups.

## Comandos usados

Todos read-only, sem alteração de estado:

```bash
id
printf 'HOME=%s\n' "$HOME"
sw_vers
uname -m
df -h "$HOME"
git --version; gh --version; node --version; npm --version; pnpm --version
docker --version; docker compose version
git rev-parse --show-toplevel
git check-ignore -v <caminho>
gh auth status
```
