# Atualização a partir da 0.3.0 e rollback

> Da 1.0.0 em diante, os passos de cada versão estão no [UPGRADE.md](../../UPGRADE.md). A secção [Rollback](#rollback) continua a aplicar-se.

Ensaiado em **26/11/2026** no Mac de desenvolvimento, com Docker isolado e
dados inventados. **Nada disto foi executado numa instalação real.** A
atualização de qualquer instalação é uma decisão do proprietário. A versão
`0.4.0-alpha.0` não está publicada: o ensaio usou imagens construídas
localmente.

## O que muda entre a 0.3.0 e a 0.4.0-alpha.0

- A base passa de 8 para 20 migrations: `meal_benefit_cards`, `contract_terms`,
  `people_profiles`, `bill_payments`, `financial_calendar`, `refund_links`,
  `access_control`, `card_credit_carry`, `bill_adjustments`, `dismissed_charges`,
  `contract_price_versions` e `imported_record_links`.
- **Comportamentos que mudam em dados existentes:** uma fatura de cartão paga
  acima do total passa a ter saldo a favor, usado nas seguintes; movimentos
  antigos sem fatura **não** são atribuídos
  ([ADR-0021](../decisions/ADR-0021-card-credit-and-card-lines.md)); uma fatura
  de serviço reaberta por um estorno passa a paga com «regularização pendente»
  ([ADR-0022](../decisions/ADR-0022-bill-settlement.md)). A API deixa de aceitar
  transferências para um cartão, nem a partir de um; as antigas ficam como estão.
  Os preços de cada contrato passam a ter data (uma versão desde o início, com os
  valores atuais); o CSV simples ganha duas colunas no fim e as tarifas passam a
  contar como despesa nos relatórios e orçamentos, também de meses passados.
- Além do saldo a favor, três preenchimentos automáticos de dados: cada membro passa a ter uma pessoa
  com o **mesmo id**; `holderPersonId` recebe o antigo `ownerMembershipId`; cada
  ligação débito→fatura passa para `bill_payments` com o valor pago.
- As colunas antigas (`ownerMembershipId`, `transactions.billId`) ficam como
  estavam e deixam de ser usadas.
- Em `deploy/`: o `nginx.conf` (incluído na imagem `web`) passa o `Host` com a
  porta, de que a proteção CSRF depende, e os scripts de restauro (incluídos na
  imagem `backup-agent`) mudaram. `compose.prod.yaml` é o mesmo. **Retirar o
  override da [mitigação](20-mitigacao-login-0.3.0.md), se aplicado.** Com outro
  proxy à frente, o `Host` que chega ao nginx do ERP tem de ser o endereço usado
  no browser.

> **Segurança (P0).** Na 0.3.0 o limite de login também se contorna com pedidos
> em simultâneo, e o `nginx.conf` acrescenta ao `X-Forwarded-For` o valor
> enviado pelo cliente. Quem alcance o nginx a partir de um endereço de
> rede privada pode falsificar o IP e **contornar o limite de tentativas de
> login**. Reproduzido numa stack Docker local. Corrigido na `main`. Uma
> instalação 0.2.0 ou 0.3.0 continua afetada até ser atualizada, e **um rollback
> repõe o problema**. Até lá, não expor o ERP fora de uma rede de confiança, e
> considerar a [mitigação sem release](20-mitigacao-login-0.3.0.md) (**P0**).

## Atualizar

1. **Backup obrigatório** na versão instalada (interface ou
   `./scripts/backup.sh`), seguido de verificação e ensaio de restauro. Anotar o
   nome: é o ponto de regresso.
2. Atualizar o código ou a pasta `deploy/`, definir `HOME_ERP_VERSION` com a
   nova versão e fazer `docker compose -f compose.prod.yaml up -d --wait`. A API
   aplica as migrations ao arrancar.
3. Confirmar: todos os contentores saudáveis; saldos iguais aos de antes;
   titulares das contas e cartões preservados; faturas pagas continuam pagas.

### Pressupostos das migrations de dados

Só interessam a uma base que ainda não as aplicou (por exemplo, vinda da 0.3.0).
Correm sozinhas no arranque da API, por isso confirmar estes pontos sobre uma
**cópia** restaurada do backup, antes de atualizar.

- `20261126200000_bill_payments`: só passa a ligação débito→fatura quando o débito
  tem uma linha de categoria positiva **na moeda da fatura**; as restantes ligações
  ficam por passar e a fatura aparece sem esse pagamento. Conta com uma só linha
  dessas por débito: com duas, a chave repete-se e a migration falha.
- `20261126290000_imported_record_links`: reconhece os pares já emparelhados pela
  nota do movimento («Emparelhadas como transferência (…») e pelos identificadores
  nela escritos. Uma nota alterada à mão não é ligada.
- `20261126250000_card_credit_carry`: calcula o saldo a favor a partir dos totais e
  valores pagos **guardados** em cada fatura de cartão, por ordem de fecho. Não os
  recalcula a partir dos movimentos.

## Rollback

**O rollback é sempre o par «imagens antigas + backup anterior à atualização».**
Mudar só as imagens não é suportado nem foi testado: as migrations não são
revertidas e o código 0.3.0 não conhece os dados novos (por exemplo, o tipo de
conta dos cartões alimentação).

**Perde-se tudo o que foi registado depois do backup anterior à atualização.**
Antes de decidir, comparar este custo com o de corrigir a versão nova.

⚠️ **Obrigatório antes do passo 1, se já houve algum restauro:** um restauro feito
pela 0.3.0, incluindo o deste rollback, **apaga as cópias de recuperação** (bases
e pastas de ficheiros). Guardá-las primeiro, como descreve o
[documento 09](09-backup-e-restauracao.md#antes-de-voltar-à-030-ou-anterior). Em
dúvida, fazê-lo na mesma.

```bash
cd deploy
# 1. Parar tudo menos o PostgreSQL.
docker compose -f compose.prod.yaml stop web api backup-agent
# 2. Restaurar com as imagens ANTIGAS.
HOME_ERP_VERSION=0.3.0 ./scripts/recover.sh default home-erp-AAAAMMDDTHHMMSSZ --allow-older-schema
# 3. Arrancar a versão antiga.
HOME_ERP_VERSION=0.3.0 docker compose -f compose.prod.yaml up -d --wait
```

- `--allow-older-schema` é necessário porque o esquema do backup é mais antigo
  do que o da base atual.
- O `recover.sh` faz antes um backup de segurança do estado atual
  (`home-erp-prerestore-…`), já com o esquema novo. Guardá-lo: é a única cópia
  do que foi registado depois da atualização, e só se restaura na versão nova.
  **O restauro desse backup de segurança não foi ensaiado.**
- No `.env` ou no Infisical, repor também `HOME_ERP_VERSION` e
  `HOME_ERP_API_IMAGE_DIGEST`, para o próximo `up -d` não voltar à versão nova.
- Voltar a atualizar depois de um rollback foi ensaiado e funcionou.

## Evidência do ensaio

`scripts/test-upgrade.mjs`, 26/11/2026, já com acessos, saldo a favor dos cartões
regularização de faturas, as correções da auditoria e as decisões C11 e D12–D17:
**86 verificações, 0 falhas**, em arm64. O restauro anula o convite e a recuperação que estavam
pendentes; o resto fica igual.

| Fase              | O que foi confirmado                                                                                                                                                                                                                                                        |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0.3.0 com dados   | contas EUR e BRL, despesas, cartão com parcelas, fatura, contrato e ligação débito→fatura (estes dois por SQL: a 0.3.0 não tem API para eles), importação com ficheiro guardado, backup                                                                                     |
| Atualização       | 20 migrations; impressões digitais de postings, transações, saldos, contas, faturas, faturas de cartão, contratos e ficheiros **inalteradas**; saldos iguais pela API; pessoas e titulares migrados; `bill_payments` preenchido                                             |
| Versão nova       | cartão alimentação, auditoria de contrato, pessoa, convite, preferências, calendário, reembolsos; comando de recuperação de palavra-passe; fatura com valor devolvido, parte de novo em dívida e parte por regularizar; devolução num cartão com saldo a favor transportado |
| Backup e restauro | backup, verificação, ensaio isolado e restauro; dados antigos e as onze tabelas novas, a regularização e o saldo a favor iguais ao momento do backup                                                                                                                        |
| Rollback          | `recover.sh` com imagens 0.3.0; 8 migrations; tabelas novas ausentes; dados e saldos iguais aos de antes da atualização                                                                                                                                                     |
| Nova atualização  | dados antigos inalterados                                                                                                                                                                                                                                                   |
| nginx             | `X-Forwarded-For` falsificado não contorna o bloqueio de login                                                                                                                                                                                                              |

O preenchimento do saldo a favor sobre faturas **já pagas acima do total** não
ocorre nos dados deste ensaio (a 0.3.0 não os cria pela API): é comparado com a
conta da API num teste de integração (`card-statements.itest.ts`).

As evidências abaixo são **anteriores** a estas três alterações e não foram
repetidas em `linux/amd64`.

Também em 26/11/2026, com imagens construídas antes dessas alterações:

- `scripts/test-backup-restore.mjs`: **136/136** em arm64 e **136/136** em
  `linux/amd64`;
- `linux/amd64`: as três imagens construídas e os três contentores a correr em
  `x86_64`; smokes de pessoas (27), cartões alimentação (46), PATCH com `null`
  (28), contratos (25), calendário (23) e reembolsos (45) através do nginx, sem
  falhas nem respostas 5xx.

## Limites

- `linux/amd64` foi **emulado** no Mac. Não houve teste em hardware amd64, em
  Debian 13 nem no Docker do servidor.
- Os dados do ensaio são poucos e inventados. Duração, espaço em disco e casos
  só presentes em dados reais não foram medidos. Antes de atualizar uma
  instalação real, ensaiar sobre uma **cópia** restaurada do respetivo backup,
  isolada.
- Não foi ensaiado o salto a partir da 0.1.0 (ver [14](14-contrato-releases.md),
  secção 8).

## Repetir o ensaio

Exige as imagens das duas versões no Docker local, um projeto
`home-erp-testupg*` cujo volume de base de dados ainda não exista e uma pasta de
backups vazia. O cabeçalho do script lista as variáveis.

```bash
node scripts/test-upgrade.mjs
```
