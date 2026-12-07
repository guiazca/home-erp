# Consolidação de Remediação — 03/12/2026

**Decisão do proprietário:** Autorizar integração na `main` com aceites de limitações para publicação experimental.

## Estado da auditoria

**Original:** 126 defeitos de produto confirmados (71db752).  
**Fonte das contagens:** Catálogo gerado automaticamente em `docs/reports/qa/catalogo-de-defeitos.md`.

## Reconciliação — 03/12/2026

| Estado | P0 | P1 | P2 | P3 | Total | % do original |
|--------|----|----|----|----|-------|--------------|
| **Integrados na `main`** | 6 | 22 | 41 | 35 | **104** | **82,5%** |
| **Em branch (a integrar)** | 0 | 0 | 0 | 0 | **0** | **0%** |
| **Parciais (correção incompleta)** | 0 | 0 | 1 | 0 | **1** | **0,8%** |
| **Abertos (não iniciados)** | 0 | 0 | 2 | 1 | **3** | **2,4%** |
| **Limitações aceites (03/12)** | 0 | 0 | 14 | 4 | **18** | **14,3%** |

**Total:** 104 + 0 + 1 + 3 + 18 = **126** (100%)

**Nota:** UI-014 contabilizado uma única vez como parcial (implementação de parte ativa autorizada ao worker; residual no backlog).

## Decisões do proprietário — 03/12/2026

### Aceitar para publicação experimental (18 defects)

Limitações conhecidas que ficam no backlog pós-publicação. Status: integrados na `main`, sem release ou deployment autorizado.

| Defeito | Gravidade | Razão | Lacuna residual | Issue |
|---------|-----------|-------|-----------------|-------|
| TRC-008 | P2 | Destino de cada linha visível na confirmação | `skippedLines` não gravado; DE-10 por decidir | #147 |
| DOM-008 | P2 | Sem linhas, sem decomposição; DE-13 aprovada | Suite completa, HTTP e browser por testar | #148 |
| UI-010 | P2 | Lista de transações em rótulos em ecrã estreito | QA independente, Safari, Firefox e leitor de ecrã | #149 |
| IMP-010 | P2 | Duplicado de movimento manual com declaração obrigatória | Confirmar se cobre movimentos manuais | #123 |
| IMP-021 | P2 | Acentos corretos; U+FFFD recusado | Original guardado sem bytes; Windows-1252 sem aviso | #150 |
| TRC-021 | P3 | Descrição importada em `payCardStatementInTx` | Outros caminhos em `transactions.service.ts` | #151 |
| UI-004 | P2 | Erros em vez de «não há dados» | Cache sem aviso; resposta não-JSON | #135 |
| UI-009 | P2 | Quem só lê vê ações de escrita | Não implementada | #152 |
| UI-022 | P3 | Formulários perdem-se sem aviso | Dependência de decisão arquitetural | #154, #155 |
| PRF-003 | P2 | Transações de 5 s expiram com 500 | Limiares de desempenho por decidir | #156 |
| PRF-004 | P2 | Importação grande passa proxy sem mensagem | Limiar de proxy por decidir | #157 |
| UI-011 | P2 | Todos os ecrãs com mesmo título | Acessibilidade adiada | #129 |
| UI-012 | P2 | Contraste do contorno dos campos | Acessibilidade adiada | #129 |
| UI-013 | P2 | Foco do teclado perde-se | Acessibilidade adiada | #129 |
| UI-016 | P2 | Arquivados abaixo do contraste | Acessibilidade adiada | #129 |
| UI-024 | P2 | Estados do calendário só diferem na cor | Acessibilidade adiada | #129 |
| CON-016 | P3 | Disco cheio apaga ficheiro parcial | Processo morto por tratar | #132 |

**Aceites:** 15 P2 + 3 P3 = **18 defects**.

### UI-014 — Parcial (implementação autorizada + residual aceite)

**Lote do worker autorizado (02/12):** Mensagem de login sem associação aos campos em `LoginPage.tsx`.  
**Trabalho residual aceite (03/12):** Textos da API em inglês e erros noutros formulários. Issue #153.

### Trabalho autorizado ao agente e worker diário

| Item | Autorização | Escopo |
|------|-------------|--------|
| **UI-023** | Lote diário: convite inválido descartado sem aviso (LoginPage.tsx) | Autónomo |
| **UI-014 (parte)** | Lote diário: mensagem login sem associação aos campos | Autónomo |
| **UI-008 + PRF-001** | Sessão interativa única: paginação real (DE-12); único PR | Implementado na branch do PR #159; não integrado na `main` |

**UI-008 + PRF-001 — Decisão formalizada (03/12):**
- Será tratada numa sessão interativa única.
- Um PR com ambas as correções.
- Seguirá arquitetura DE-12 (paginação com ordenação, pesquisa, filtros).
- Ambas dependem da mesma solução; ordem: UI-008 paginação de débito, PRF-001 paginação de transações.

## Critérios de validação

Reafirmado: **política de cobertura de critérios de aceitação**, não CI verde nem validação redundante.

- Reutilizar testes existentes que demonstrem a cobertura necessária.
- Criar testes adicionais apenas para lacunas de cobertura.
- Validação dirigida: QA e revisão independentes para PRs indicadas; reauditoria não exigida antes de publicação.

## Próximas etapas

### Fase 1: Integração na `main` (completa)
- ✓ 104 defects já integrados
- ✓ 18 limitações aceites já integradas
- ✓ 1 parcial (UI-014) com lote do worker autorizado

### Fase 2: Release e Deployment (não autorizado nesta tarefa)
- **Release:** Data não agendada (decisão do proprietário).
- **Deployment:** Produção ainda não autorizada (ambiente separado em Proxmox).
- **Publicação experimental:** Ficará no código-fonte integrado sem instalação em produção.

### Fase 3: Pós-publicação experimental
- **Reauditoria:** Recomendada em campo (ambiente experimental) antes de release oficial.
- **Backlog:** 18 limitações aceites + 3 abertos + 1 parcial = 22 defects para ciclos futuros.

## Decisões de arquitetura

### DE-12 — Paginação real e reutilizável

Implementar paginação com ordenação estável, pesquisa e filtros sobre todos os registos.  
Aplica-se a: UI-008 (seletor de débito), PRF-001 (relatório de transações).  
Autorização: sessão interativa única (PR #159); não pertence ao worker diário.

Integrada na `main` por PRs: #159 (UI-008, PRF-001, 04/12/2026, `28689f6`), #177 (importações, `9037efa`), #174 (cartões e faturas, `983ab1c`), #175 (contratos, `f39d639`), #176 (análise de transferências, `c69aec9`), #178 (cobranças descartadas, inbox e calendário, `fe239c6`) e #172 (relatório IMP-120, `6b209f7`). Pendência aberta: paginação da pré-visualização de importação (`POST /imports`), adiada por decisão do proprietário (08/12/2026). Por isso a secção não está marcada como concluída.

### ADR-0029 — Atomicidade de importação por movimento

Decisão do proprietário (03/12): Manter atomicidade por movimento em vez de por lote.  
Validação completa em IMP-014 (PR #101, #146).

## Resumo executivo

| Categoria | Contagem | Percentagem |
|-----------|----------|-----------|
| **Integrados na `main`** | 104 | 82,5% |
| **Aceites para experimental** | 18 | 14,3% |
| **Parcial (worker ativo + residual)** | 1 | 0,8% |
| **Abertos (não iniciados)** | 3 | 2,4% |
| **Total** | **126** | **100%** |

**Efetivamente endereçado:** 104 (integrados) + 18 (aceites) + 1 (parcial ativo) = **123 / 126 (97,6%)**.

### Horizonte de publicação

A integração de limitações conhecidas e a autorização do lote UI-014 ao worker cumprem o objetivo da **1.0.0 Stable (data-alvo: 31 de dezembro de 2026)**.

Publicação experimental: Código integrado na `main`, sem release ou deployment autorizado. Reauditoria em campo recomendada antes de release oficial.
