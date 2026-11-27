# Cobertura dos testes — estado atual

**Atualizado:** 27/11/2026 (com a DE-4). Descreve o que **existe**, não o que se exige: as
exigências estão no [Engineering Standard](01-engineering-standard.md#3-testes) e
nos [invariantes de segurança](../constitution/03-security-invariants.md). Quem
mudar o que corre no CI ou na release atualiza esta página.

## O que o CI corre

Definido em [`ci.yml`](../../.github/workflows/ci.yml); a escolha pelo que mudou
está em [`ci-scope.sh`](../../scripts/ci-scope.sh).

| Verificação | Quando |
| --- | --- |
| *Secret scan*, coerência de release e testes de release | sempre |
| Lint, *typecheck*, testes unitários e build | quando há código |
| Integração em PostgreSQL, migrations e *drift* do *schema* | quando mudam a API, as dependências ou o próprio CI |

O passo de integração é o *script* [`ci-integration.sh`](../../scripts/ci-integration.sh),
que o CI e a release partilham e que só corre no GitHub Actions.

A [release](../../.github/workflows/release.yml) verifica, no *commit* que vai
publicar: *secret scan*, lint, *typecheck*, testes unitários e de release e,
**sempre**, o passo de integração (migrations numa base vazia, *drift* e testes).
Nada se publica se falhar. Esta versão da verificação **ainda não foi exercitada
numa release**.

Restauro, imagens Docker, *smokes*, varrimento de isolamento e *browser* são
**manuais**: não correm no CI nem na release.

## Isolamento por household (invariante I1)

O requisito está no
[I1](../constitution/03-security-invariants.md#i1--isolamento-por-household) e esta
página não o altera. **Cobertura real:** há testes negativos entre households em
várias áreas, unitários e de integração, **sem percorrer todos os endpoints**. O CI
corre os unitários quando há código e a integração nas condições da tabela. O
varrimento rota a rota (`pnpm smoke:isolation`) é **manual**.
