# Diagnóstico dos logs de CI (issue #108)

**Âmbito:** origem das mensagens inesperadas nos logs do CI, com o run mais recente da `main` como amostra (`ci.yml`, 19/12/2026, `origin/main` 69304ce). Não altera testes, não suprime avisos e não muda a configuração do CI.

## Resultado

Nenhum passo falhou. Os avisos são de três tipos: logs de testes negativos, deprecações de terceiros e uma deprecação do próprio projeto.

| Mensagem nos logs | Origem | Classificação |
| --- | --- | --- |
| `WARN [HTTP] request_failed` com estados 400, 409 e 413 | Testes de `http/problem-details*.spec.ts`, que provocam erros de propósito para verificar as respostas | Esperado. Ruído de teste |
| `ERROR [HTTP] unhandled_error ... could not serialize` (PostgreSQL 40001) | `http/problem-details.overflow.spec.ts`, teste negativo que simula um erro de serialização | Esperado. Ruído de teste |
| `WARN [OrphanCollector] orphan blob not removed ... disk busy` | `storage/orphan-collector.spec.ts`, que força a falha de remoção (`disk busy`) | Esperado. Caminho de falha testado |
| `WARN [CredentialThrottle] credential_failure_cleanup_failed` | Código real em `auth/credential-throttle.ts:93`. Aparece nos testes de limite de login | Aviso legítimo. Limpeza falhada não bloqueia o login, e o teste o exercita |
| `DEP0169` `url.parse()` e `DEP0040` `punycode` | `pnpm/action-setup` e `actions/setup-node`, antes de correr o código do projeto | Deprecação de terceiros. Fora do controlo do repositório |
| `The configuration property package.json#prisma is deprecated` | `apps/api/package.json` (chave `prisma`, linha 30) | Deprecação real do projeto. Migrar para `prisma.config.ts` antes do Prisma 7 |
| `Vitest` e cobertura | Sem erros | — |

Um aviso de deprecação não é um erro de teste. O CI continua a falhar quando um teste falha, por isso nada disto esconde falhas.

## Integração PostgreSQL

- `apps/api/vitest.integration.config.ts` inclui `test/integration/**/*.itest.ts`.
- Há **81** ficheiros `.itest.ts`, todos dentro desse padrão. A execução local com `postgres:17-alpine` descartável correu os **81** ficheiros e **814** testes, todos a passar. Nenhuma suíte foi ignorada.
- Os testes de concorrência e idempotência estão incluídos nesses 81 ficheiros.

## O que fica por fazer

1. Migrar a chave `prisma` de `apps/api/package.json` para `prisma.config.ts`. É uma alteração pequena, mas toca na configuração do Prisma e deve ter o seu próprio PR.
2. Opcional: silenciar ou separar, só nos testes negativos, os logs `WARN [HTTP]` esperados. A issue pede distinguir, não suprimir. Qualquer mudança deve manter visível que o erro foi provocado.
3. O CI não tem sumário com suite, teste e duração por falha. A issue pede melhorar isto; não foi feito.

## Como reproduzir

```bash
# Logs do run mais recente da main
gh run view <run-id> --log | grep -iE "warn|error|deprecat"

# Origem no código
grep -rn "disk busy" apps/api/src
grep -rn "credential_failure_cleanup_failed" apps/api/src
```
