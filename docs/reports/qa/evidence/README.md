# Evidências da QA-001

Cópias limpas (sem caminhos pessoais) dos instrumentos, reproduções e evidências.
A cópia **bruta e completa**, com os relatórios e registos dos auditores, está em
`data/qa-001-raw/` (dentro do repositório, ignorada pelo git e pelo contexto do
Docker); [raw-manifest-sha256.txt](raw-manifest-sha256.txt) fixa o conteúdo que
existia **antes de qualquer alteração de código**. As pastas `finance/` e
`backup/` eram nessa altura cópias parciais (auditores ainda a trabalhar).

Os caminhos pessoais foram substituídos por `<repo>`, `<home>` e `$SP` (pasta
temporária da sessão); alguns scripts precisam de os repor para correr.

## Ferramentas da coordenação

Em [`coord/harness/`](coord/harness/): `qa-pg.sh` (PostgreSQL descartável, só em
*loopback*), `resources.sh` (instantâneo só de leitura), `browser-offline.mjs`,
`with-api.mjs` e `with-web.mjs`. `resources.sh` pede a variável `SP` (uma pasta
temporária). `preserve.sh` (cópia para o arquivo local) está na lista abaixo.

## Ficheiros deliberadamente não versionados

O secret scan assinala-os por terem palavras-passe **sintéticas** escritas à mão.
Não foram alterados para o contornar. Estão apenas na cópia bruta. Nenhum
contém os segredos do `.env` local (verificado por comparação, sem os imprimir).
Algumas reproduções versionadas dependem de `import/repro/_lib.mjs`.

- `backup/harness/s2-one-import-during-tar.mjs`
- `import/harness/scenarioKill.mjs`
- `import/harness/session.mjs`
- `import/harness/ui5.mjs`
- `import/repro/_lib.mjs`
- `import/repro/IMP-014.mjs`
- `security/harness/rate-limit-adversarial.mjs`
- `domain/repro/_common.mjs`
- `ximport/harness/ui008.mjs`
- `ximport/repro/XIMP-003.mjs`
- `concurrency/repro/CON-010.mjs`
- `xsec/harness/limits-test.mjs`
- `xsec/harness/login-path-bypass2.mjs`
- `xsec/harness/login-path-bypass3.mjs`
- `xsec/harness/login-path-raw.mjs`
- `xsec/repro/XSEC-002.mjs`
- `imptrace/harness/make-repros.mjs`
- `imptrace/harness/s2-preview-confirm.mjs`
- `imptrace/harness/s7-role-change.mjs`
- `imptrace/repro/TRC-001.mjs`
- `imptrace/repro/TRC-002.mjs`
- `imptrace/repro/TRC-003.mjs`
- `imptrace/repro/TRC-004.mjs`
- `imptrace/repro/TRC-005.mjs`
- `imptrace/repro/TRC-006.mjs`
- `imptrace/repro/TRC-007.mjs`
- `imptrace/repro/TRC-008.mjs`
- `imptrace/repro/TRC-009.mjs`
- `imptrace/repro/TRC-010.mjs`
- `imptrace/repro/TRC-011.mjs`
- `imptrace/repro/TRC-012.mjs`
- `imptrace/repro/TRC-013.mjs`
- `imptrace/repro/TRC-014.mjs`
- `imptrace/repro/TRC-015.mjs`
- `imptrace/repro/TRC-016.mjs`
- `imptrace/repro/TRC-017.mjs`
- `imptrace/repro/TRC-018.mjs`
- `imptrace/repro/TRC-019.mjs`
- `imptrace/repro/TRC-020.mjs`
- `imptrace/harness/partial-backup/repro/TRC-001.mjs`
- `imptrace/harness/partial-backup/repro/TRC-002.mjs`
- `imptrace/harness/partial-backup/repro/TRC-003.mjs`
- `imptrace/harness/partial-backup/repro/TRC-004.mjs`
- `imptrace/harness/partial-backup/repro/TRC-005.mjs`
- `imptrace/harness/partial-backup/repro/TRC-006.mjs`
- `imptrace/harness/partial-backup/repro/TRC-007.mjs`
- `imptrace/harness/partial-backup/repro/TRC-008.mjs`
- `imptrace/harness/partial-backup/repro/TRC-009.mjs`
- `imptrace/harness/partial-backup/repro/TRC-010.mjs`
- `imptrace/harness/partial-backup/repro/TRC-011.mjs`
- `imptrace/harness/partial-backup/repro/TRC-012.mjs`
- `imptrace/harness/partial-backup/repro/TRC-013.mjs`
- `imptrace/harness/partial-backup/repro/TRC-014.mjs`
- `imptrace/harness/partial-backup/repro/TRC-015.mjs`
- `imptrace/harness/partial-backup/repro/TRC-016.mjs`
- `imptrace/harness/partial-backup/repro/TRC-017.mjs`
- `imptrace/harness/partial-backup/repro/TRC-018.mjs`
- `imptrace/harness/partial-backup/repro/TRC-019.mjs`
- `imptrace/harness/partial-backup/repro/TRC-020.mjs`
- `imptrace/repro/TRC-021.mjs`
- `imptrace/repro/TRC-022.mjs`
- `coord/harness/xsec007/ui-smoke-offline.mjs`
- `perf/repro/PRF-001.mjs`
- `perf/repro/PRF-002.mjs`
- `perf/repro/PRF-003.mjs`
- `perf/repro/PRF-004.mjs`
- `perf/repro/PRF-006.mjs`
- `perf/repro/PRF-007.mjs`
- `xfd/repro/_lib.mjs`
- `coord/harness/preserve.sh` (falso positivo numa mensagem do próprio guião; só no arquivo local, em `_tools/bin/preserve.sh`)
