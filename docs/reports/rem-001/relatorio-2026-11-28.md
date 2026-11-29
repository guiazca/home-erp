# REM-001 — Relatório consolidado de 28/11/2026

## Resumo

- **Os 6 P0 do catálogo estão integrados na `main`.** O último foi a BKP-005.
  **Nenhum está publicado nem instalado:** não houve release nem deployment.
- **9 PR integrados** nesta ronda (#46 a #50, #52 a #54, e o de fecho que traz
  este relatório).
- **Um PR de remediação fica aberto:**
  [#51](https://github.com/guiazca/home-erp/pull/51) (UI-001 e UI-005).
- A produção, o Proxmox, o OnPromise e dados reais não foram acedidos. A base de
  desenvolvimento não foi usada em testes.

## O que só o proprietário pode fazer, por ordem

1. **Se tem alguma instalação 0.3.0: aplicar a mitigação nova do login**, mesmo
   que já tenha aplicado a anterior, **que se contorna**.
   [Documento 20](../../operations/20-mitigacao-login-0.3.0.md), com
   `--force-recreate`, e confirmar `PROTEGIDO`. Com a contenção da SEC-001, usar o
   [documento 24](../../operations/24-contencao-sec-001.md).
   Ler o **custo**: duas gravações em simultâneo do mesmo endereço têm uma
   recusada, e há ecrãs da 0.3.0 que não mostram a recusa.
2. **Proteger as versões publicadas (D2).** Ver os
   [riscos que continuam nelas](riscos-versoes-publicadas.md). **Dizer se existe
   alguma instalação com dados reais:** não se sabe, e os documentos
   contradizem-se.
3. **Antes de coordenar a sessão dos P2:** a rotina diária corre às 03:06 e pode
   pegar num P2 ou P3. Reservar as áreas ou pausá-la.

## Defeitos corrigidos nesta ronda

| ID | G | O que era | PR |
| --- | --- | --- | --- |
| BKP-005 | P0 | A mitigação do login da 0.3.0 contornava-se, e o `verify.sh` dizia `PROTEGIDO` | #54 |
| BKP-007 | P0 | Recuperar um restauro interrompido, e restauros seguintes, apagavam o estado anterior | #46, #53 |
| BKP-010 | P0 | Falso «estado reposto»; a API arrancava vazia e aberta sobre uma base perdida | #46, #47 |
| BKP-008 | P1 | Escritas confirmadas perdiam-se durante um restauro | #52 |
| BKP-020 (novo) | P0 proposto | Backups de uma base sem dados empurravam os bons para fora da retenção | #53 |
| CON-010 | P3 | Duas ligações de recuperação válidas ao mesmo tempo | #50 |
| UI-017 | P3 | O ano do relatório anual não se escrevia | #48 |
| TST-003 | P2 | A guarda de sessão não era executada por testes | #49 |

Os restantes P0 (SEC-001, BKP-001, BKP-003) já estavam integrados. **«Integrado»
não é «reauditado»:** a reauditoria por onda do
[Standard](../../engineering/01-engineering-standard.md) está por fazer.

## Provas principais

Todos os ensaios com dados sintéticos, em ambientes descartáveis, em `arm64`.

| PR | Prova (QA com instrumento próprio quando indicado) |
| --- | --- |
| #46 | Recuperação 135/135 sobre o código; `test-upgrade` 86/86; *rollback* 10/10 |
| #47 | Arranque 33/33; QA ensaiou os procedimentos de recuperação e um *rollback* real para a 0.3.0; `test-upgrade` 86/86 |
| #50 | QA: 25 pedidos em simultâneo, 14 ligações válidas antes, 1 depois |
| #52 | QA: na base perderam-se escritas confirmadas; com a correção, 10 580 confirmadas e nenhuma perdida. Suite de backup 163/163; `test-upgrade` 86/86 |
| #53 | QA: 68 restauros sem perdas (antes, 322) e mais de 1 100 execuções com falhas injetadas sem perdas. Suite 163/163; `test-upgrade` 86/86 |
| #54 | Numa 0.3.0 real, a reprodução documentada: palavra-passe certa **200 → 429**. QA: 300 s reais, pico de 34 pedidos em simultâneo na API antes e 1 depois, 36 passos de uso normal no browser sem 429 |

O CI **não** corre os testes de restauro, de arranque, de concorrência nem o da
mitigação (precisam de Docker).

## A D7

Resolvida por esta sessão, por sua ordem, por uma **terceira via**: a mitigação
deixou de ler o caminho, e por isso não há formas de o escrever a procurar. O
[registo](d7-bkp005.md) diz do que o resultado continua a depender.

- **Não houve** reprodução independente às cegas nem revisão humana. A revisão
  humana **continua recomendada**. Pode rever esta decisão.
- A procura bloqueada **não** se repetiu nem se delegou. Revisão e QA tiveram a
  proibição expressa de procurar contornos.
- A reprodução **já documentada** foi corrida **6 vezes**, só pela sessão
  principal: duas validações, três configurações em cada. Antes tinha escrito que
  seria uma única vez; estava errado.

## Decisões tomadas e exceções

| Decisão | Nota |
| --- | --- |
| Integrar com a sua autorização geral de 28/11 | Serve de «ordem expressa» da secção 6 do Standard, que pede uma por PR |
| Retirar a limpeza automática de cópias (#53) | Aplica a sua regra sobre ficheiros de recuperação. **As cópias acumulam-se:** vigiar o disco |
| Retenção ignora conjuntos sem utilizadores (#53) | Só faz apagar menos |
| Um restauro pelo ecrã desiste se a API não confirmar (#52) | O `recover.sh` passa a parar a API e a deixá-la parada |
| ADR-0026 aceite, por sua aprovação | Recuperar uma base perdida passa por um passo manual |
| *Rebase* com `push --force-with-lease` no #47 | O Standard evita-o; foi o seu pedido |
| *Push* e leitura por HTTPS com o `gh` já autenticado | A porta SSH do GitHub esgotou o tempo por momentos. Sem alterar configuração nem permissões |
| #51 não integrado | A sua ordem foi concentrar na BKP-005 |

## O #51

QA no *commit* atual: **passa**, com uma ressalva (ao voltar atrás depois de
sair, o browser pode pintar um fotograma da página antiga). Revisão: **pede
alterações** (sair sem rede não faz nem diz nada; «A sessão terminou» aparece sem
ter terminado; regras sem teste; um caminho em que a pessoa seguinte vê dados da
anterior). Três versões anteriores foram reprovadas; a atual recarrega a página.
Tudo o que falta está no [comentário do PR](https://github.com/guiazca/home-erp/pull/51).

## Bloqueantes e pendentes

**Bloqueiam uma release:** ver a [lista atualizada](riscos-versoes-publicadas.md#o-que-bloqueia-uma-nova-versão).

**Precisam de decisão sua:**

| Decisão | Recomendação |
| --- | --- |
| Gravidade dos achados novos BKP-020, BKP-021, CON-019 e SEC-005 | P0, P1, P2, P2 |
| Revisão humana da BKP-005 e dos outros P0 | Fazê-la antes da Release Candidate |
| BKP-015 (suspeita): como a verificar, já que o ensaio foi travado | Não repetir o ensaio travado; decidir se basta a análise de código |
| D5 (ADR-0025) e D10 (DOM-002) | Como na QA-001 |
| Rotina diária (abaixo) | Aplicar a alteração proposta |

**Não verificado**

- A geração de cobranças **retomar** depois de um restauro: o comando da QA foi
  **travado por uma verificação de segurança** e não se repetiu nem delegou. Pelo
  código, o que ficar por gerar sai na execução seguinte, até 6 h depois.
- `amd64` real, Debian 13, o Docker do servidor, imagens publicadas, proxy à
  frente do ERP, leitor de ecrã.
- A release nova nunca foi executada (TST-013 aberta).

**Defeitos conhecidos por corrigir, saídos desta ronda**

- **BKP-021:** com dois restauros no mesmo segundo, o *rollback* apaga a base em
  uso. Só reproduzido falsificando o relógio; já assim antes. Parar se o nome já
  existir.
- **BKP-020, resto:** a limpeza ainda corre depois de um backup sem utilizadores
  e pode apagar excedentes que um backup normal também apagaria.
- **CON-019** e **SEC-005:** ver o [catálogo](../qa/catalogo-de-defeitos.md#achados-posteriores).
- Textos: o documento 09 diz «as cópias ficam» sem lembrar que isso depende da
  versão das imagens, e não lista `<base>_failed_<data>`; uma mensagem de
  `restore-live.sh` e o ecrã de backups estão desatualizados.

## Rotina diária: porque não abre PR

- **Observado:** o registo da execução de 28/11 diz que o *login* do `gh` com o
  `GH_TOKEN` falhou. A mensagem exata vem cortada. A rotina **não define variáveis
  próprias**.
- **Segundo a documentação oficial:** nos ambientes *cloud* o `GH_TOKEN` pode ser
  um valor de substituição que um *proxy* troca pela credencial, e o `gh pr` usa
  GraphQL, **que esse proxy recusa, mesmo com um *token* próprio**. A API REST
  (`gh api`) é o caminho indicado.
- **Causa provável, por confirmar numa execução:** o passo 10 só abre o PR se
  `gh auth status` tiver êxito.
- **Proposta, não aplicada:** no passo 10, abrir o PR com
  `gh api repos/guiazca/home-erp/pulls` sem exigir o `gh auth status`. **Sem
  *token* novo e sem mais permissões.** O mesmo comando também permitiria
  integrar; a proibição no *prompt* não é uma barreira técnica, e proteger a
  `main` continua por decidir.

## O que correu mal

- **Documentação de recuperação:** afirmações minhas falsas chegaram à QA várias
  vezes; uma, sobre a data das pastas, podia levar a apagar o único exemplar de um
  ficheiro. Foram apanhadas antes de integrar.
- **Testes meus fracos:** uns passavam com o defeito presente, e o teste da
  mitigação falhava de forma intermitente por um erro dele.
- **#51:** quatro versões e muito trabalho sem integrar.
- **#52 e #54:** a revisão encontrou falhas reais nas primeiras versões (retirar o
  bloqueio de outra operação; `verify.sh` a prometer mais do que media; gravação
  recusada sem aviso).
- Erros de operação sem efeito nos dados: uma *worktree* criada por engano dentro
  do repositório (removida) e guiões que falharam por diferenças do `zsh`.

O limite de sempre: implementador, revisor e QA são o mesmo tipo de modelo de IA.
A independência é de contexto e instrumentos.
