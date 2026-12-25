# Política de Commits e Revisão

**Estado:** normativo

---

## Porquê pull requests com um único mantenedor

Não é para obter aprovação de outra pessoa. É para criar um momento em que o diff
é lido inteiro, fora do fluxo mental de quem o escreveu.

A regra prática: **não aprovar uma pull request no mesmo estado mental em que ela
foi escrita.** Se possível, com um intervalo de tempo pelo requerido.

Por isso, `main` exige pull request, mas **não** exige aprovação de segunda pessoa
enquanto o projeto tiver um único mantenedor.

## Proteção de `main`

| Regra | Estado | Aplicação |
| --- | --- | --- |
| Alterações apenas por pull request | Obrigatório | **Aplicado no GitHub** |
| Status checks obrigatórios | CI `Verify` | **Aplicado no GitHub** |
| Branch atualizada com a `main` antes do merge | **Não exigido** (decisão do proprietário de 25/12/2026) | — |
| Resolução de conversas antes do merge | Obrigatório | **Aplicado no GitHub** |
| Proibição de `push --force` | Obrigatório | **Aplicado no GitHub** |
| Proibição de eliminar a branch | Obrigatório | **Aplicado no GitHub** |
| Squash merge | Método único | **Aplicado no GitHub** |
| Eliminar branch após merge | Sim | **Aplicado no GitHub** |
| Aprovação de segunda pessoa | Não exigido com um mantenedor | — |
| Regras aplicadas também a administradores | Sim | **Aplicado no GitHub** |

As tags `v*` e `channel-*` estão protegidas contra alteração, eliminação e
`push --force` pelo ruleset `protect-release-tags`.

Um PR sem conflitos e com o `Verify` verde integra-se sem rebase nem atualização
prévia. O CI corre de novo na `main` após cada merge; se falhar, a correção tem
prioridade sobre novas integrações.

## Checklist de revisão

Aplicável a qualquer pull request. Nem tudo se aplica a todas as alterações; o que
não se aplica marca-se como tal, não se ignora em silêncio.

### Fronteiras

- [ ] A alteração respeita o roadmap e as dependências técnicas.
- [ ] Nenhum módulo acede a tabelas ou repositórios internos de outro módulo.
- [ ] Controllers não contêm regras de negócio.
- [ ] O domínio não importa tipos do Prisma.
- [ ] Modelos Prisma não são expostos como contratos da API.

### Segurança

- [ ] Todas as consultas a dados privados filtram por `household_id`.
- [ ] A autorização é decidida no backend.
- [ ] Nenhum segredo no diff — `scripts/secret-scan.sh` limpo.
- [ ] Nenhum dado pessoal real em fixtures, testes ou exemplos.
- [ ] Nenhum dado proibido em logs ou mensagens de erro.
- [ ] Entradas validadas na fronteira, com allowlist quando aplicável.

### Dados

- [ ] Valores monetários em decimal, com moeda explícita.
- [ ] Instantes em `timestamptz` e UTC; timezone guardada quando relevante.
- [ ] Registos originais importados permanecem imutáveis.
- [ ] Dados derivados registam proveniência.
- [ ] Migrations testadas contra a versão anterior do schema.

### Qualidade

- [ ] Os testes acompanham a alteração.
- [ ] Um bug corrigido tem teste de regressão.
- [ ] Nenhuma abstração introduzida para um único caso de uso.
- [ ] Nenhuma dependência nova sem justificação, proporcional ao impacto.
- [ ] Lint e typecheck limpos.

### Documentação

- [ ] `current-state` reflete o estado real, se este mudou.
- [ ] Decisão duradoura documentada no PR, documentação técnica ou ADR, quando útil.
- [ ] Changelog atualizado quando há alteração visível.

## Formato dos commits

```
<tipo>(<âmbito>): <descrição no imperativo, em inglês>
```

Exemplos:

```
feat(finance): add transfer between accounts
fix(auth): rotate session token after password change
docs(adr): record rejection of GraphQL for the initial API
test(households): add negative isolation tests for transactions
chore(deps): pin prisma to 6.x
```

Tipos: `feat`, `fix`, `docs`, `refactor`, `test`, `chore`, `perf`, `build`, `ci`.

Alterações incompatíveis levam `BREAKING CHANGE:` no rodapé.

## Versionamento

- SemVer. Releases `0.x` até o MVP estabilizar; nesse período a API é instável por
  definição.
- Tags anotadas no formato `v0.x.y`.
- Changelog atualizado a cada release.
- As tags são criadas por decisão de release do proprietário.
