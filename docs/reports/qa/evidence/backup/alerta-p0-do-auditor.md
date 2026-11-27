# ALERTA P0 — auditoria de backup (commit 71db752, Docker local, dados sintéticos)

## BKP-001 — um backup dado como «succeeded» não pode ser restaurado se houver UMA escrita enquanto corre

`deploy/scripts/backup.sh` faz o `pg_dump` e só **depois**, noutra transação, calcula
`counts.txt`. Qualquer despesa/importação/conta criada entre o snapshot do dump e a
contagem torna `counts.txt` diferente do dump. «Verificar» dá OK; o ensaio, o restauro
pela interface e o `recover.sh` recusam o backup, **sem qualquer opção para o aceitar**.

- 100 000 transações, 1 escrita por backup em instante aleatório (semente 20261126):
  **18 de 20** backups «succeeded» irrecuperáveis.
- Base mínima, escritas de 20 em 20 ms: **20 de 20**; de 300 em 300 ms: 0 de 8.
- Aplica-se também ao backup de segurança `prerestore` e à retenção, que trata estes
  conjuntos como bons.
- O dump em si é consistente: os dados recuperam-se à mão com `pg_restore`, fora de
  qualquer procedimento suportado.

Reprodução: `repro/BKP-001.sh`. Evidência: `evidence/s3-single-write-100000.json`,
`evidence/s1-*.json`.

## BKP-005 — a mitigação preparada para o P0 de login da 0.3.0 CONTORNA-SE (NÃO confiar no «PROTEGIDO»)

Com `deploy/mitigations/xff-0.3.0` aplicada como documentado em docs/operations/20,
um pedido `POST /api/v1/auth\login#a` escapa ao `location` com `limit_conn`
(o nginx vê `\`, o Express converte-o em `/`). **3 de 3 execuções: 40/40 tentativas
simultâneas avaliadas; a 31.ª, com a palavra-passe certa, recebeu 200 e cookie de
sessão.** O `verify.sh` continua a dizer `PROTEGIDO`. Só testado em Docker local
(arm64); produção nunca foi tocada. A correção do cabeçalho X-Forwarded-For mantém-se
eficaz. Reprodução: `repro/BKP-005.mjs http://127.0.0.1:<porta>`.
**Se a mitigação já tiver sido aplicada em produção, não protege contra rajadas.**

## BKP-010 — rollback FALSO quando o PostgreSQL cai durante a troca; bloqueio retirado

`rollback()` em `restore-live.sh` não distingue «a base não existe» de «a consulta
falhou». Com o PostgreSQL em baixo na troca (4 de 4 fases: p6, p7, p9, p10) o script
escreve «estado anterior reposto», sai com 2 e o agente **retira a manutenção**.
- p6: `homeerp` fica fechada a ligações. p7: **não existe `homeerp`**.
- p9/p10: **estado misto** (base restaurada + ficheiros anteriores), escritas abertas.
- Cadeia verificada (p7): PostgreSQL volta → `docker compose restart` → o entrypoint cria
  uma base **vazia** com **registo aberto** → um desconhecido regista-se, **é
  administrador da instância** e vê os backups.
Reprodução: `repro/BKP-010.sh`. Evidência: `evidence/BKP-010-p7-no-database.json`,
`evidence/interrupt/*kill-postgres.json`.

## BKP-007 — restauro interrompido entre os dois RENAME: a «recuperação» destrói o estado anterior

Reinício da stack (corte de energia) nesse instante → a API cria uma `homeerp` vazia →
o `recover.sh` simples termina com 0 e **sem avisos**, repõe a **palavra-passe antiga**
do administrador e **apaga** a base `…_pre_restore_…` com os dados reais.

## BKP-003 / BKP-006 — a retenção apaga o último backup restaurável

Um ficheiro original danificado, ou pastas com data futura, fazem a retenção apagar
todos os backups bons (no segundo caso, também o que acabou de dar «succeeded»).
