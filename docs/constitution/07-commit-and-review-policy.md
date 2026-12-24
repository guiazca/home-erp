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
| Alterações apenas por pull request | Obrigatório | **Disciplina** — ver limitação abaixo |
| Status checks obrigatórios | CI `Verify` | Disciplina |
| Resolução de conversas antes do merge | Obrigatório | Disciplina |
| Proibição de `push --force` | Obrigatório | Disciplina |
| Proibição de eliminar a branch | Obrigatório | Disciplina |
| Squash merge | Método único | **Aplicado no GitHub** |
| Eliminar branch após merge | Sim | **Aplicado no GitHub** |
| Aprovação de segunda pessoa | Não exigido com um mantenedor | — |
| Administrador contornar checks | Apenas com registo explícito do motivo | — |

### Limitação conhecida

**A proteção de branch não está ativa do lado do GitHub.** Tanto a branch protection
clássica como os repository rulesets exigem GitHub Pro em repositórios privados; o
plano atual da conta `guiazca` devolve `403 Upgrade to GitHub Pro` em ambos.

O que ficou efetivamente aplicado no GitHub: squash merge como único método, com
merge commit e rebase desativados, e eliminação automática da branch após merge.

O resto das regras acima permanece vinculativo, mas é hoje **política, não
mecanismo**. As opções para o resolver, por ordem de custo:

1. Subscrever GitHub Pro e ativar um ruleset em `main`.
2. Instalar um hook local `pre-push` que recuse push direto para `main`. Protege
   esta máquina, não o repositório.
3. Manter apenas a disciplina, aceitando o risco.

Decisão pendente do proprietário. Enquanto não for resolvida, **um `git push`
direto para `main` é tecnicamente possível** — a única barreira é este documento.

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
