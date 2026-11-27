# Política de Segurança

O Home ERP guarda dados financeiros, médicos e familiares reais. A postura de
segurança é **fail-closed**: na dúvida, negar acesso e falhar a operação.

## Reporte de vulnerabilidades

Repositório privado com um único mantenedor. Vulnerabilidades encontradas pelo
mantenedor são registadas como issue privada com a etiqueta `security` e tratadas
antes de qualquer funcionalidade nova.

Se o repositório vier a ser partilhado com terceiros, o reporte passa a ser feito
por GitHub Security Advisory privado, nunca por issue pública.

## Severidade e prazo de resposta

| Severidade | Critério | Prazo |
| --- | --- | --- |
| Crítica | Fuga de dados entre households, execução remota, bypass de autenticação, perda de dados | Imediato — interromper trabalho em curso |
| Alta | Escalonamento de privilégios, exposição de segredos, corrupção de dados financeiros | 7 dias |
| Média | CSRF, rate limiting ausente, exposição de metadados | 30 dias |
| Baixa | Hardening em falta sem exploração prática | Próximo Gate |

## Invariantes que não podem ser violados

Estes são normativos e estão detalhados em
[docs/constitution/03-security-invariants.md](docs/constitution/03-security-invariants.md):

1. Nenhuma leitura de dados privados sem filtro de `household_id`.
2. Autorização é sempre decidida no backend, nunca no frontend.
3. Passwords com Argon2id; tokens de sessão guardados apenas em hash.
4. Nenhum segredo versionado no Git.
5. Nenhum dado pessoal real em fixtures, testes ou ambientes de desenvolvimento.
6. A IA nunca escreve diretamente em dados financeiros, médicos ou pessoais.
7. Registos financeiros importados são imutáveis.
8. Backup sem restore testado não conta como recuperação.

## Gestão de segredos

- Segredos nunca entram no repositório. O `.gitignore` bloqueia `.env`, chaves e
  certificados, mas o bloqueio não substitui revisão.
- Antes de cada commit corre-se `scripts/secret-scan.sh`.
- Segredos de produção são injetados no ambiente, nunca embutidos em imagens.
- Rotação obrigatória em caso de exposição, mesmo suspeita, mesmo em repositório
  privado.

Ver [Política de segredos](docs/security/03-secrets-policy.md).

## Dados que nunca podem aparecer em logs, auditoria ou mensagens de erro

- Passwords, hashes de password, tokens, cookies de sessão.
- Números completos de cartões ou contas bancárias.
- Conteúdo integral de documentos carregados.
- Resultados médicos completos.
- Payloads externos por sanitizar.
- Stack traces enviadas ao cliente em produção.

## Dependências

Alterações estruturais de dependências exigem ADR. Dependências novas são
avaliadas por manutenção ativa, superfície de ataque e facilidade de remoção.
**Não há verificação automática de vulnerabilidades** (estado a 27/11/2026): nem o
[CI](.github/workflows/ci.yml) nem o
[workflow de release](.github/workflows/release.yml) a correm.

## Divulgação

Este é um sistema privado. Não há programa de bug bounty e não há divulgação
pública de vulnerabilidades.
