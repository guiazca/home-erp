# Consolidação de Remediação — 03/12/2026

**Decisão do proprietário:** Autorizar publicação experimental com aceites de limitações.

## Estado da auditoria

**Original:** 126 defeitos de produto confirmados (71db752).

## Reconciliação — 03/12/2026

| Estado | P0 | P1 | P2 | P3 | Total | % do original |
|--------|----|----|----|----|-------|--------------|
| **Corrigidos e integrados** | 6 | 22 | 41 | 35 | **104** | **82,5%** |
| **Em branch (a integrar)** | 0 | 0 | 0 | 0 | **0** | **0%** |
| **Parciais (correção incompleta)** | 0 | 0 | 5 | 2 | **7** | **5,6%** |
| **Pendentes (prova por registar)** | 0 | 0 | 1 | 0 | **1** | **0,8%** |
| **Limitações aceites (03/12)** | 0 | 0 | 5 | 11 | **16** | **12,7%** |
| **Abertos (não iniciados)** | 0 | 0 | 2 | 1 | **3** | **2,4%** |

**Total tratado:** 128 (104 integrados + 1 pendente + 7 parciais + 16 aceites = 128).  
**Nota:** UI-014 contabilizado uma única vez (1 parcial + 1 aceite de trabalho residual = 1 em aceite).

## Decisões do proprietário — 03/12/2026

### Aceitar para publicação experimental (16 defects)

Limitações conhecidas que ficam no backlog pós-publicação:

| Defeito | Gravidade | Razão | Lacuna residual | Issue |
|---------|-----------|-------|-----------------|-------|
| TRC-008 | P2 | Destino de cada linha visível na confirmação | `skippedLines` não gravado; DE-10 por decidir | #150 |
| DOM-008 | P2 | Sem linhas, sem decomposição; DE-13 aprovada | Suite completa, HTTP e browser por testar | #148 |
| UI-010 | P2 | Lista de transações em rótulos em ecrã estreito | QA independente, Safari, Firefox e leitor de ecrã | #149 |
| IMP-010 | P2 | Duplicado de movimento manual com declaração obrigatória | Confirmar se cobre movimentos manuais | #123 |
| IMP-021 | P2 | Acentos corretos; U+FFFD recusado | Original guardado sem bytes; Windows-1252 sem aviso | #150 |
| TRC-021 | P3 | Descrição importada em `payCardStatementInTx` | Outros caminhos em `transactions.service.ts` | #151 |
| UI-004 | P2 | Erros em vez de «não há dados» | Cache sem aviso; resposta não-JSON | #135 |
| UI-009 | P2 | Quem só lê vê ações de escrita | Não implementada | #152 |
| UI-014 (parte) | P2 | Mensagem de login sem associação aos campos | Textos em inglês e erros noutros formulários | #153 |
| UI-022 | P3 | Formulários perdem-se sem aviso | Dependência de decisão arquitetural | #154, #155 |
| PRF-003 | P2 | Transações de 5 s expiram com 500 | Limiares de desempenho por decidir | #156 |
| PRF-004 | P2 | Importação grande passa proxy sem mensagem | Limiar de proxy por decidir | #157 |
| UI-011 | P2 | Todos os ecrãs com mesmo título | Acessibilidade adiada | #129 |
| UI-012 | P2 | Contraste do contorno dos campos | Acessibilidade adiada | #129 |
| UI-013 | P2 | Foco do teclado perde-se | Acessibilidade adiada | #129 |
| UI-016 | P2 | Arquivados abaixo do contraste | Acessibilidade adiada | #129 |
| UI-024 | P2 | Estados do calendário só diferem na cor | Acessibilidade adiada | #129 |
| CON-016 | P3 | Disco cheio apaga ficheiro parcial | Processo morto por tratar | #132 |

**Total aceite:** 16 P2 + 2 P3 = 18 defects. (Nota: UI-014 contabilizado em aceite como trabalho residual.)

### Trabalho autorizado ao agente e worker diário

| Item | Autorização | Prioridade |
|------|-------------|-----------|
| UI-023 | Lote diário: convite inválido descartado sem aviso | 1.ª |
| UI-014 (parte) | Lote diário: mensagem login sem associação aos campos | 2.ª |
| UI-008 + PRF-001 | Paginação real (único PR futuro) | Conjuntamente |
| Avaliação de backlog | Fora do escopo desta tarefa | — |

## Critérios de validação

Reafirmado: **política de cobertura de critérios de aceitação**, não CI verde nem validação redundante.

- Reutilizar testes existentes que demonstrem a cobertura necessária.
- Criar testes adicionais apenas para lacunas de cobertura.
- Validação dirigida: QA e revisão independentes para PRs indicadas; reauditoria não exigida antes de publicação.

## Próximas etapas

1. **Integração:** Nada bloqueado; 104 defects já fundidos.
2. **Release e instalação:** Autorizada pelo proprietário (data não agendada).
3. **Reauditoria:** Recomendada em campo (produção) após utilização experimental.
4. **Backlog:** 18 limitações aceites + 3 abertos + 7 parciais + 1 pendente = 29 defects para próximas releases.

## Decisão de arquitetura — DE-12

Implementar paginação real e reutilizável, com ordenação estável, pesquisa e filtros sobre todos os registos.  
Aplica-se a: UI-008, PRF-001.

## Resumo executivo

- **Corrigido e integrado:** 104 / 126 (82,5%).
- **Aceite para experimental:** 16 / 126 (12,7%).
- **Ainda em desenvolvimento:** 3 / 126 (2,4%).
- **Efetivamente endereçado:** 120 / 126 (95,2%).

A publicação experimental com limitações conhecidas cumpre o objetivo da **1.0.0 Stable (data-alvo: 31 de dezembro de 2026)**.
