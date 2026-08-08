# Estado Atual

**Última atualização:** 8 de agosto de 2026
**Gate atual:** 0 — fundação documental

> Este documento descreve **apenas o que existe**. Intenção futura vive em
> [docs/plans/](../plans/) e nos [ADRs](../decisions/). Nunca misturar os dois.

---

## O que existe

| Item | Estado |
| --- | --- |
| Repositório Git local | Inicializado, branch `main` |
| Repositório remoto privado | Criado — ver secção Repositório |
| Documentação normativa | Constituição, princípios, invariantes, política de dados, protocolo de mudança, definição de Gates, política de revisão |
| Documentação de arquitetura | Dossier, fronteiras de módulos, fluxos de dados, estratégia de API, estratégia de frontend |
| ADRs | 14, todos no estado Aceite |
| Documentação de segurança | Threat model inicial, classificação de dados, política de segredos |
| Documentação de operações | Este documento e a descoberta de ambiente |
| Planos | Roadmap, plano do Gate 1, escopo do MVP, registo de riscos |
| Script | `scripts/secret-scan.sh` |

## O que NÃO existe

Explicitamente, para não haver ambiguidade:

- Nenhum código de aplicação. Não há `apps/`, não há `packages/`.
- Nenhum `package.json`, nenhum `pnpm-workspace.yaml`, nenhum lockfile.
- Nenhum frontend. Nenhum backend.
- Nenhuma base de dados. Nenhuma migration. Nenhum schema Prisma.
- Nenhum container. Nenhum `compose.yaml`. Nenhum Dockerfile.
- Nenhum CI. Não há `.github/workflows/`.
- Nenhum teste.
- Nenhum dado, sintético ou real.
- Nenhuma dependência instalada.

**Não é possível executar nada.** Isto é o resultado esperado do Gate 0.

## Repositório

| Item | Valor |
| --- | --- |
| Localização local | `/Users/guilhermecarvalho/DevFolder/home-erp` |
| Remoto | `github.com/guiazca/home-erp` |
| Visibilidade | **Privado** |
| Branch principal | `main` |

Ver [ADR-0014](../decisions/ADR-0014-repository-location-and-visibility.md).

## Ambiente de desenvolvimento

macOS 26.5.2, arm64, utilizador não-root. Git, GitHub CLI, Node 24, npm, pnpm,
Docker e Docker Compose instalados e verificados.

Detalhe completo em [02-environment-discovery.md](02-environment-discovery.md).

## Bloqueios conhecidos

| Bloqueio | Afeta | Ação necessária |
| --- | --- | --- |
| Token GitHub sem scope `workflow` | Gate 1 (CI) | `gh auth refresh -s workflow`, pelo proprietário |
| Espaço em disco a 89% | Gate 5 | Monitorizar antes de guardar dados reais |
| Política de dados médicos indefinida | **Gate 7** | Decisão do proprietário |
| RPO, RTO, destino e chave dos backups indefinidos | **Gate 5** | Decisão do proprietário |
| Escopo do MVP financeiro em revisão | Gate 3 | Estudo F1-FIN em curso |

## Decisões pendentes do proprietário

| # | Decisão | Bloqueia |
| --- | --- | --- |
| 1 | Política de recuperação de conta | Gate 2 |
| 2 | Papéis dentro do household | Gate 2 |
| 3 | Momento de introduzir MFA | pós-Gate 2 |
| 4 | Escopo final do MVP financeiro | Gate 3 |
| 5 | Formato de importação inicial prioritário | Gate 4 |
| 6 | Prazo de retenção da auditoria | Gate 5 |
| 7 | RPO e RTO finais | Gate 5 |
| 8 | Destino dos backups | Gate 5 |
| 9 | Chave de cifra e responsável pela recuperação | Gate 5 |
| 10 | Autorização para usar dados reais | Gate 5 |
| 11 | Host de produção, reverse proxy e TLS | Gate 5 |
| 12 | Política específica para dados médicos | **Gate 7** |
| 13 | Qualquer integração com o OnPromise | — |

## Próximo passo

O Gate 0 está concluído do lado documental e aguarda decisão expressa do
proprietário. O plano do Gate 1 está em
[docs/plans/01-gate-1-plan.md](../plans/01-gate-1-plan.md).

Em paralelo, decorre o mandato **F1-FIN**, de pesquisa e desenho do vertical
financeiro, que pode revisar o escopo do MVP antes de o Gate 3 abrir.
