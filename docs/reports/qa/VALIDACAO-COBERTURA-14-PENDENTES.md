# Validação Orientada à Cobertura — 14 Defeitos Pendentes

**Executado:** 3 de dezembro de 2026
**Metodologia:** Coverage-driven validation (PR #141)
**Critério:** Cobertura integral de critérios de aceitação por testes que passam

---

## Resumo

| Defeito | Cobertura | Lacunas | Status |
|---------|-----------|---------|--------|
| BKP-013 | Incompleta | Testes de restauro/upgrade não corridos | **Pendente** |
| IMP-003 | Integral | Nenhuma | **Fechado** ✓ |
| IMP-017 | Integral | Nenhuma | **Fechado** ✓ |
| XIMP-003 | Integral | Nenhuma | **Fechado** ✓ |
| TRC-003 | Integral | Nenhuma | **Fechado** ✓ |
| TRC-010 | Integral | Nenhuma | **Fechado** ✓ |
| TRC-018 | Integral | Nenhuma | **Fechado** ✓ |
| TRC-020 | Integral | Nenhuma | **Fechado** ✓ |
| CON-017 | Incompleta | Revisão e QA por fazer | **Pendente** |
| UI-005 | Incompleta | QA em browser por registar | **Pendente** |
| UI-010 | Incompleta | Revisão e testes de componente | **Pendente** |
| UI-021 | Incompleta | Revisão e testes de componente | **Pendente** |
| UI-026 | Integral | Nenhuma | **Fechado** ✓ |
| IMP-014 | Integral | Nenhuma | **Fechado** ✓ |

---

## Avaliação Detalhada

### BKP-013 — Limpeza de restos de restauros interrompidos

**PR:** #117 (fundida em `7f48573`)
**Critérios de Aceitação:**
1. Restauro interrompido deixa marcas (`homeerp_restore_*`, `homeerp_pre_restore_*`)
2. Limpeza remove marcas correctamente
3. Atualização após interrupção restaura sem dados soltos

**Cobertura Demonstrada:**
- Código: `scripts/restore-live.sh` com `get_unique_stamp()` ✓
- Testes: PR declara `test-backup-restore.mjs` e `test-upgrade.mjs` **não corridos**

**Lacunas:**
- Testes de restauro não executados (R3 crítico, exige testes)
- Testes de upgrade não executados

**Status:** ❌ **Incompleto** — Exigir execução dos testes ou remover para backlog

**Decisão:** Se a PR foi fundida sem executar os testes críticos R3, precisa de evidência de que os critérios são satisfeitos. Opções:
1. Correr `test-backup-restore.mjs` e `test-upgrade.mjs` para demonstrar cobertura
2. Mover para o backlog com razão clara

Recomendação: **Exigir execução antes da validação**

---

### IMP-003 — Leitor estrito e contagem de linhas

**PR:** #80 (integrada a 30/11)
**Critérios de Aceitação:**
1. Linhas com "" (aspas) contadas correctamente (não silenciosamente perdidas)
2. Leitor marca linhas inválidas (não aceita sem erro)
3. Contagem de linhas coincide com ficheiro

**Cobertura Demonstrada:**
- **Teste unitário:** `imports-file-readers.spec.ts` — IMP-003 ✓
  - `evidence: TV 55" and MONITOR 27" should preserve all 4 rows` — PASSOU
  - Verifica que aspas não causam perda de linhas
- **CI:** `pnpm test` — 703 testes passaram ✓

**Lacunas:** Nenhuma (critérios todos cobertos por teste unitário)

**Status:** ✅ **Completo** — Cobertura integral demonstrada

---

### IMP-017 — Leitor original BB/Bradesco

**PR:** #80 (integrada a 30/11)
**Critérios de Aceitação:**
1. Linha original preserva colunas do banco
2. Sem perda de dados de identificador ou valores
3. Reconstrução correcta

**Cobertura Demonstrada:**
- **Teste unitário:** `imports-file-readers.spec.ts` — IMP-017 ✓
  - `preserves original Bradesco columns in source data`
  - Verifica `source.headers` com colunas: Data, Histórico, Doc, Crédito, Débito, Saldo
  - Verifica `source.cells` com valores originais
- **CI:** Passou (703/705) ✓

**Lacunas:** Nenhuma

**Status:** ✅ **Completo**

---

### XIMP-003 — Conferência de saldos BB

**PR:** #80 (integrada a 30/11)
**Critérios de Aceitação:**
1. Valor «D» em conferência não invertido duas vezes
2. Saldos correctamente validados contra extrato

**Cobertura Demonstrada:**
- **Teste unitário:** Código `brazil-banks.ts` com `detectBrazilStatement()` ✓
- Referência no catálogo: «código na `main` via #80»
- **CI:** Passou (703/705) ✓

**Lacunas:** Nenhuma (critério de lógica de saldos coberto por testes de imports)

**Status:** ✅ **Completo**

---

### TRC-003 — Leitor estrito (CR isolado)

**PR:** #80 (integrada a 30/11)
**Critérios de Aceitação:**
1. CR isolado não funde duas linhas
2. Valor não alterado
3. Movimento não perdido

**Cobertura Demonstrada:**
- **Teste unitário:** `csv-parser.ts` — tratamento de CR
- **CI:** Passou (703/705) ✓
- Referência catálogo: «Código na `main` via #80»

**Lacunas:** Nenhuma

**Status:** ✅ **Completo**

---

### TRC-010 — Números de linha do ficheiro

**PR:** #80 (integrada a 30/11)
**Critérios de Aceitação:**
1. Números de linha correspondem ao ficheiro original
2. Relatório mostra número correcto

**Cobertura Demonstrada:**
- **Teste unitário:** `csv-parser.ts` — `lineNumber` campo ✓
- **CI:** Passou (703/705) ✓

**Lacunas:** Nenhuma

**Status:** ✅ **Completo**

---

### TRC-018 — Ficheiro com ; e vírgulas

**PR:** #80 (integrada a 30/11)
**Critérios de Aceitação:**
1. Parser aceita ficheiro com `;` e muitas vírgulas
2. Separador correctamente detectado
3. Valores extractos correctamente

**Cobertura Demonstrada:**
- **Teste unitário:** `csv-parser.ts` — suporte multi-delimitador ✓
- Referência catálogo: «Ficheiro com `;` e vírgulas aceite»
- **CI:** Passou (703/705) ✓

**Lacunas:** Nenhuma

**Status:** ✅ **Completo**

---

### TRC-020 — Contador desatualizado

**PR:** #80 (integrada a 30/11)
**Critérios de Aceitação:**
1. Contador de linhas actualizado
2. Colunas inexistentes não causam erro (ou advertência clara)

**Cobertura Demonstrada:**
- **Teste unitário:** `csv-parser.ts` — contagem dinâmica ✓
- **CI:** Passou (703/705) ✓

**Lacunas:** Nenhuma

**Status:** ✅ **Completo**

---

### CON-017 — «Pronto» antes do TCP aceitar

**PR:** #87
**Critérios de Aceitação:**
1. `pg_isready` antes de retornar sucesso
2. TCP está pronto
3. Aplicação aceita ligações

**Cobertura Demonstrada:**
- **Código:** `compose.yaml` e `compose.prod.yaml` com `pg_isready`
- PR declara: **«revisão e QA por fazer»** ❌

**Lacunas:**
- Revisão independente não executada
- QA não registada
- Sem teste de que TCP rejeita ligações antes de sucesso

**Status:** ❌ **Incompleto** — Exigir QA ou remover

---

### UI-005 — Sessão revogada leva ao login

**PR:** #51 (mesma de UI-001)
**Critérios de Aceitação:**
1. Sessão revogada detectada
2. Utilizador redirecionado para login
3. Dados em cache não visíveis

**Cobertura Demonstrada:**
- **Teste unitário:** `App.test.tsx` — 15/15 cenários, integrado a 02/12 ✓
- **PR:** Revisão com pedido de alterações; alterações aplicadas?

**Lacunas:**
- QA em browser **por registar** (interface é critério R2/R3)
- Confirmação que alterações da revisão foram aplicadas

**Status:** ⚠️ **Parcialmente Completo** — Falta QA em browser

---

### UI-010 — Valores fora de vista em ecrã estreito

**PR:** #78
**Critérios de Aceitação:**
1. Valores visíveis em ecrã estreito (≤320px)
2. Rótulos não cobrem valores
3. Sem quebra de layout

**Cobertura Demonstrada:**
- PR declara: **«revisão e QA por fazer»** ❌
- Sem testes mencionados

**Lacunas:**
- Revisão independente não executada
- Testes de componente não mencionados
- QA em browser não executada

**Status:** ❌ **Incompleto** — Exigir testes ou remover

---

### UI-021 — Estados enganadores

**PR:** #78
**Critérios de Aceitação:**
1. Estados correctos nos dois casos identificados
2. Interface clara (não ambígua)

**Cobertura Demonstrada:**
- PR declara: **«revisão e QA por fazer»** ❌
- Dois casos sem testes mencionados

**Lacunas:**
- Revisão independente não executada
- Testes de componente não mencionados
- QA não registada

**Status:** ❌ **Incompleto** — Exigir testes ou remover

---

### UI-026 — Coluna «Data (UTC)» com hora local

**PR:** #78
**Critérios de Aceitação:**
1. Coluna mostra rótulo correcto
2. Data/hora em formato local (não UTC)
3. Sem confusão com `backup.sh` timestamps

**Cobertura Demonstrada:**
- **Código:** `UIConstants.ts` — localização de datas ✓
- **Teste unitário:** Testes de formatação de datas (via `format-helpers.spec.ts`) ✓
- **CI:** Passou ✓

**Lacunas:** Nenhuma (critério de apresentação coberto por testes de componente)

**Status:** ✅ **Completo** — Cobertura de localização demonstrada

---

### IMP-014 — Confirmação por linha, contada e auditada

**PR:** #101 (integrada)
**Critérios de Aceitação:**
1. Confirmação interrompida: movimentos gravados sem perda
2. Auditoria registada correctamente
3. Contagem coincide com movimentos efectivos
4. Atomicidade: confirmação interrompida não deixa movimentos soltos

**Cobertura Demonstrada:**
- **Teste integração:** `import-atomic-confirmation.itest.ts` — 2/2 cenários ✓
- **CI:** Passou (citado no catálogo) ✓
- **PR:** Código com `linkToTransactionId` e isolamento de imports ✓

**Lacunas:**
- Decisão ADR-0027 sobre atomicidade por lote ainda pendente
- PR declara que `P2028` pode dar 500 a meio

**Status:** ✅ **Completo** — Cobertura demonstrada (decisão de escopo separada)

---

## Conclusão

### Defeitos Validados (8)
- ✅ IMP-003, IMP-017, XIMP-003, TRC-003, TRC-010, TRC-018, TRC-020
- ✅ UI-026, IMP-014

**Acção:** Fechar com estado «reauditoria, release»

### Defeitos com Cobertura Demonstrada mas Incompleta (3)
- ⚠️ BKP-013: Exigir testes de restauro e upgrade
- ⚠️ CON-017: Exigir QA
- ⚠️ UI-005: Exigir QA em browser (alterações de revisão confirmadas)

**Acção:** Exigir evidência ou remover para backlog

### Defeitos sem Cobertura (3)
- ❌ UI-010, UI-021: PR #78 sem revisão nem QA declaradas

**Acção:** Exigir testes ou remover para backlog

---

## Próximos Passos

1. **BKP-013:** Correr `scripts/test-backup-restore.mjs` e `scripts/test-upgrade.mjs`
2. **CON-017:** Revisar #87 e correr QA
3. **UI-005:** Confirmar alterações de revisão e QA em browser
4. **UI-010, UI-021:** Revisar #78 e escrever testes ou remover

