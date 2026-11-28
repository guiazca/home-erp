# D2 — Riscos críticos nas versões publicadas

**Atualizado:** 28/11/2026. **Âmbito:** 0.2.0 (só *tag*), 0.3.0 (última
*release*), 0.3.0-beta.1 e os canais *beta* e *development*.

**Como foi apurado:** análise só de leitura sobre o código de cada *tag* e o
catálogo da QA-001. A limpeza de cópias da 0.3.0, a retenção e a DOM-002 foram
confirmadas no código na sessão principal. **A análise não reproduziu nada.**
«Reproduzido» refere-se a execuções anteriores, com imagens construídas
localmente a partir da *tag*, em `arm64`. As imagens publicadas não foram
verificadas.

**Não se sabe** que versão está instalada, nem se existe alguma instalação com
dados reais. O `AGENTS.md` diz que a instalação na máquina Proxmox não está
autorizada; a QA-001 fala em «produção». **O proprietário deve esclarecê-lo.**

## Regra em vigor

**Não se publica nenhuma versão nova enquanto existirem riscos críticos
conhecidos de perda de dados** (proprietário, 28/11/2026).

## Riscos P0 nas versões publicadas

| ID | O que pode acontecer | 0.3.0 | 0.2.0 | Correção na `main`, **não publicada** |
| --- | --- | --- | --- | --- |
| BKP-001 | Um backup dá «êxito» e não se restaura | Reproduzido | No código | #39 |
| BKP-003 | A retenção apaga todos os backups restauráveis quando falta um original | Reproduzido | No código | #39, #43 |
| BKP-007 | Recuperar perde o estado anterior. Na 0.3.0, **qualquer restauro concluído apaga todas as outras cópias** | A forma catalogada não se reproduziu (um cenário); a limpeza está no código | No código | #46, #53 |
| BKP-010 | Falso *rollback*; a API arranca vazia e o primeiro a registar-se é administrador | Reproduzido | No código | #46, #47 |
| BKP-020 | Backups de uma base sem dados empurram os bons para fora da retenção | No código | No código | #53 |
| SEC-001 | Um pedido sem conta derruba a API | Reproduzido | No código | #36. **Contenção sem release:** documento 24 |
| BKP-005 | O limite de *login* contorna-se, também com a mitigação anterior | Reproduzido | Defeito de base no código; mitigação não testada | #54. **Mitigação sem release:** [documento 20](../../operations/20-mitigacao-login-0.3.0.md) (só testada na 0.3.0) |

## Outras perdas de dados nas versões publicadas

| Risco | Na `main` |
| --- | --- |
| BKP-008: escritas confirmadas durante um restauro perdem-se | Corrigido (#52) |
| *Rollback* para a 0.3.0 ou anterior: os *scripts* antigos apagam as cópias de recuperação | **Não se corrige sem publicar.** [Como as guardar antes](../../operations/09-backup-e-restauracao.md#antes-de-voltar-à-030-ou-anterior) |
| BKP-004 e BKP-006: a retenção apaga conjuntos após paragens ou com datas futuras | Corrigidos (#43) |
| DOM-002: pausar ou retomar uma recorrência apaga as cobranças por pagar, vencidas incluídas | **Aberto** |
| BKP-014: um `up` sem `HOME_ERP_VERSION` escolhe a 0.2.0 | **Aberto** |
| BKP-021: dois restauros no mesmo segundo | **Aberto** (só em caso forçado) |
| BKP-011 (resto) e BKP-015 (suspeita) | **Abertos** |

## Precauções possíveis sem nova versão

⚠️ O código suporta-as. **Só as mitigações dos pontos 1 e 2 foram ensaiadas** como
proteção.

1. **Limite de *login*:** aplicar, ou **voltar a aplicar**, a mitigação do
   documento 20. A anterior contorna-se.
2. **SEC-001:** a contenção do [documento 24](../../operations/24-contencao-sec-001.md).
   Em qualquer caso, limitar o acesso a redes de confiança.
3. **Cópias fora da pasta da retenção**, de conjuntos ensaiados, de preferência
   noutro disco. Confirmar o conteúdo: um ensaio de uma base vazia também passa.
4. **Se o ERP parecer vazio:** não registar, restaurar nem fazer backup. Parar
   `web`, `api` e `backup-agent`, e **retirar os conjuntos da pasta de destino**
   antes de voltar a arrancar o serviço. O mesmo depois de uma paragem longa.
5. **Antes de qualquer restauro ou *rollback*:** desligar o agendamento, parar a
   utilização e copiar **todas** as bases `homeerp*` (reabrindo as fechadas: o
   `pg_dumpall` deixa-as de fora e termina com êxito) e o volume de ficheiros
   inteiro, pastas ocultas incluídas.
6. **Depois de um restauro falhado:** não confiar em «estado anterior reposto» nem
   repetir; copiar tudo primeiro.
7. Nunca `down -v` nem `docker volume prune`. Definir sempre `HOME_ERP_VERSION`.

## O que bloqueia uma nova versão

| Ordem | Bloqueio | Estado |
| --- | --- | --- |
| 1 | DOM-002 (apaga cobranças) | Aberto; a gravidade depende da D10 |
| 2 | BKP-011 (resto), BKP-021 e BKP-015 | Abertos |
| 3 | Reauditoria das correções integradas | Por fazer |
| 4 | Revisão humana dos P0 | Recomendada, por fazer |
| 5 | `amd64` real e o *workflow* de release novo, **nunca executado** (TST-013) | Por fazer |

Integrar um PR **não protege nenhuma instalação** sem uma versão publicada e
instalada, exceto pelas duas mitigações de configuração.
