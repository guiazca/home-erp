# Registo de Riscos

**Estado:** aprovado no Gate 0
**Revisão:** a cada Gate

---

## Riscos críticos

Um risco crítico materializado é irreparável ou destrói a confiança no sistema.

| # | Risco | Mitigação | Verificação |
| --- | --- | --- | --- |
| R1 | **Isolamento familiar incorreto** — dados de um household visíveis a outro | `household_id` obrigatório no repositório; fail-closed | Testes negativos em CI a partir do Gate 2 |
| R2 | **Fuga de dados sensíveis** — financeiros ou médicos | Threat model, classificação, auditoria, logs sanitizados | Revisão de segurança por Gate |
| R3 | **Falsa confiança em backups** — backup que nunca foi restaurado | Restore testado em ambiente limpo | Critério de aprovação do Gate 5 |
| R4 | **IA a alterar dados** | Sugestões em espaço separado; aprovação humana; sem caminho de escrita | Critério de aprovação do Gate 10 |
| R5 | **Política médica indefinida** | Gate 7 bloqueado até decisão do proprietário | Bloqueio explícito |
| R6 | **Perda da chave de cifra dos backups** | Chave fora do backup e fora do host; responsável designado | Decisão pendente do Gate 5 |

## Riscos altos

| # | Risco | Mitigação |
| --- | --- | --- |
| R7 | **Escopo excessivo** — dez módulos meio-feitos | MVP financeiro estrito; não-objetivos vinculativos por Gate |
| R8 | **Imports inconsistentes** — duplicados, dados perdidos | Registos originais imutáveis; idempotência; reconciliação |
| R9 | **Complexidade de autenticação** | Uma estratégia inicial; sem híbrido no arranque |
| R10 | **Operação self-hosted** — sem runbooks, sem observabilidade | Runbooks a partir do Gate 1; logs estruturados desde o início |
| R11 | **Manutenção por uma pessoa** — abandono por sobrecarga | Simplicidade, reversibilidade, automação; recusa de complexidade especulativa |
| R12 | **Erro de precisão monetária** | `numeric` e tipo decimal; `number` proibido em cálculo |
| R13 | **Espaço em disco** — host a 89% de ocupação | Monitorização antes do Gate 5 |
| R14 | **Token GitHub sem scope `workflow`** | Resolver antes do Gate 1; bloqueio registado |

## Riscos médios

| # | Risco | Mitigação |
| --- | --- | --- |
| R15 | **Acoplamento do monorepo** — fronteiras erodidas | Lint arquitetural que falha o build |
| R16 | **Dependência excessiva do Prisma** | Domínio sem tipos Prisma; SQL controlado |
| R17 | **Bibliotecas em excesso** | ADR para dependências estruturais |
| R18 | **Excesso de abstração no NestJS** | Princípio "explícito acima de mágico" |
| R19 | **Aninhamento no repositório `~/DevFolder`** | `.git` próprio aplicado; `.gitignore` exterior recomendado |
| R20 | **Documentação divergente da realidade** | `current-state` descreve apenas o que existe |

## Riscos resolvidos

Mantidos no registo para não voltarem a ser levantados como abertos.

| # | Risco | Como foi resolvido |
| --- | --- | --- |
| R21 | Execução como root | Descoberta no host real: uid 501, não-root — 8 de agosto de 2026 |
| R22 | Ambiente real desconhecido | [Descoberta de ambiente](../operations/02-environment-discovery.md) |
| R23 | Ferramentas em falta | Todas verificadas e presentes no host real |
| R24 | Proprietário GitHub indefinido | `guiazca`, confirmado |

## Revisão

Este registo é revisto na abertura e no fecho de cada Gate. Um risco novo entra com
número seguinte; um risco resolvido move para a secção final com a forma de
resolução — não é apagado.
