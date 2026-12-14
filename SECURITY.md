# Política de Segurança

O Home ERP guarda dados financeiros, médicos e familiares reais. A postura de
segurança é **fail-closed**: na dúvida, negar acesso e falhar a operação.

## Reporte de vulnerabilidades

**Please do not report security vulnerabilities in public issues or pull requests.**
Use GitHub's private reporting instead: open the **Security** tab of the repository
and choose **Report a vulnerability**. Include the affected version or commit, the
steps to reproduce, and the impact you expect. Do not include real personal or
financial data in the report; a fictional reproduction is enough.

The project has a single maintainer. Reports are acknowledged on a best-effort basis,
and the severity table below sets the target for each fix.

> **Português.** Não reporte vulnerabilidades em issues ou pull requests públicos.
> Use o separador **Security** do repositório e escolha **Report a vulnerability**.
> Indique a versão ou o commit afetado, os passos para reproduzir e o impacto esperado.
> Não inclua dados pessoais ou financeiros reais; uma reprodução com dados fictícios basta.
>
> Enquanto o repositório for privado, o canal de reporte é o contacto direto com o
> mantenedor. A ativação do canal privado do GitHub depende da abertura pública
> (plano de publicação, §4).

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
