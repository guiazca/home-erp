# Atualizar o Home ERP

O que fazer para passar de uma versão à seguinte, da 1.0.0 em diante. O que cada versão traz está no [CHANGELOG](CHANGELOG.md).

**Regra:** cada versão nova acrescenta aqui a sua secção, no mesmo PR que a publica, mesmo que seja só «Nada a fazer além dos passos de sempre». O CI falha se faltar.

## Em qualquer atualização

1. Ver a versão instalada (`HOME_ERP_VERSION`) e ler as secções entre essa e a que vai instalar, por ordem.
2. Na pasta `deploy/`, com a versão antiga ainda a correr, fazer um backup e confirmar que diz que foi verificado. Guardar uma cópia noutro disco.

   ```bash
   ./scripts/backup.sh
   ```

3. Trazer os ficheiros da versão nova. O Compose e os scripts mudam com as versões; trocar só as imagens não chega.

   ```bash
   git fetch --tags && git checkout v2.2.0      # a versão a instalar
   ```

4. Fazer os passos próprios da versão, indicados abaixo.
5. Pôr a versão nova em `HOME_ERP_VERSION`, no `.env` ou onde a tiver definida, e arrancar. A API atualiza a base de dados sozinha.

   ```bash
   docker compose -f compose.prod.yaml pull
   docker compose -f compose.prod.yaml up -d --wait
   ```

6. Entrar na aplicação e comparar os saldos com os de antes. Fazer um backup novo, já na versão nova.

**Voltar atrás** é sempre repor a versão antiga (ficheiros e imagens) e o backup do passo 2: as mudanças na base de dados não se desfazem sozinhas. Ver [como fazer](docs/operations/18-atualizacao-e-rollback.md#rollback).

**Saltar versões:** as mudanças da base de dados aplicam-se todas, por ordem, no primeiro arranque. Fazer os passos de todas as secções pelo meio. Só está ensaiada a passagem da 1.3.0 para a 2.0.0.

## [1.1.0] — a partir da 1.0.0

- Nenhum passo próprio.
- O papel «administrador» de uma casa deixa de existir e passa a «membro», que já tinha as mesmas permissões. O administrador da instalação não muda.
- **Quem usa a API:** `GET /budgets` passa a devolver `{ items, nextCursor }` em vez de uma lista.

## [1.2.0] — não instalar

A publicação falhou a meio: faltam as imagens `web` e `backup-agent`. Quem está na 1.1.0 passa diretamente para a 1.3.0.

## [1.3.0] — a partir da 1.1.0

Inclui o que mudou na 1.2.0.

- **Trazer a pasta `deploy/` é obrigatório** (passo 3): mudaram as redes e a pasta dos temas no `compose.prod.yaml`.
- **Backups antigos:** os feitos antes da 1.2.0 deixam de passar a verificação e não se restauram com os scripts novos. Guardar o do passo 2 para voltar atrás com a versão antiga, e fazer um novo logo depois de atualizar.
- **Quem vê o quê:** todos os membros da casa passam a ver todas as contas, cartões e movimentos dela.
- **Taxas de câmbio:** «1.234,5» passa a ser lido como 1234,5.
- **Opcional:** ligar o ChatGPT ou o Claude exige `OAUTH_ISSUER_URL` e `OAUTH_RESOURCE_URL` no `.env` ([como ligar](docs/operations/26-conectores-mcp-remotos.md)).

## [2.0.0] — a partir da 1.3.0

> Ensaiado a 30/12/2026 com os dados de demonstração, em PostgreSQL 16 e sem Docker: a API arranca, a entrada funciona, e as contas, os cartões e os saldos ficam iguais. **Por ensaiar:** as imagens publicadas, o `.env.postgres` no Compose, voltar atrás e dados reais.

**Antes de arrancar a versão nova:**

1. **Criar `.env.postgres`** ao lado do `.env`, com os valores que a instalação já usa. A palavra-passe não pode mudar: a base já existe com ela. Sem este ficheiro, o Compose recusa arrancar.

   ```bash
   (umask 077; grep -E '^POSTGRES_(USER|DB|PASSWORD)=' .env > .env.postgres)
   grep -c = .env.postgres      # tem de dar 3
   ```

   Com o Infisical, criar um ficheiro só com estas três variáveis e indicá-lo em `POSTGRES_ENV_FILE`.

2. **Categorias principais repetidas:** duas com o mesmo nome na mesma casa impedem a API de arrancar, e o registo diz quais são. Para ver antes, com a versão antiga a correr e o `.env.postgres` já criado:

   ```bash
   docker compose -f compose.prod.yaml exec postgres sh -c 'psql -U "$POSTGRES_USER" "$POSTGRES_DB" -c "SELECT \"householdId\", name, count(*) FROM categories WHERE \"parentId\" IS NULL GROUP BY 1, 2 HAVING count(*) > 1"'
   ```

   Se aparecer alguma linha, mudar o nome a uma delas na aplicação antes de continuar.

**A saber:**

- **Backups por script** sem `BACKUP_DIR` passam a ir para `~/home-erp-backups`. Os antigos ficam em `backups/`, dentro da pasta do projeto.
- **Internet:** a API passa a poder sair para a Internet, para as aplicações novas. `HOME_ERP_API_OFFLINE=true` corta essa saída.
- **Descarregador de vídeos:** vem ligado; `VIDEO_DOWNLOADS_WORKER=off` desliga-o. Os vídeos não entram no backup.
- **Opcional, Gmail:** exige `MAIL_TOKEN_KEY` no `.env` ([como ligar](docs/operations/06-instalacao-producao.md#ligar-o-gmail)). O resto funciona sem ela.
- **Quem usa a API:** as rotas financeiras passam para `/api/v1/finance/...` e as antigas dão 404; as que registam dinheiro exigem `idempotencyKey`; as contas deixam de devolver o IBAN completo.

## [2.1.0] — a partir da 2.0.0

- Nenhum passo próprio além dos de sempre. A base de dados só ganha duas tabelas novas, as das garantias. **Por ensaiar:** a atualização de uma instalação 2.0.0 com dados reais e com as imagens publicadas.
- **Idioma:** cada pessoa escolhe o seu no perfil. Quem não escolher continua com o da instalação.
- **Fotografias de notas:** o nginx da imagem `web` passa a aceitar anexos até 10 MB no Financeiro. Quem tem outro proxy à frente do Home ERP confirma que ele também os aceita.
- **Quem usa a API:** uma recusa com `messageCode` deixa de trazer `detail`.

## [2.2.0] — a partir da 2.1.0

- Nenhum passo obrigatório além dos de sempre. A base de dados só ganha a tabela das tarefas e uma coluna nas sessões. **Por ensaiar:** a atualização de uma instalação 2.1.0 com dados reais e com as imagens publicadas.
- **Tarefas da família:** vêm desligadas. O administrador ativa-as no ecrã inicial, em «Gerir módulos». Usá-las pela IA é opcional e pede uma chave e, no telemóvel, um endereço público ([como ligar](docs/operations/28-tarefas-da-familia-por-ia.md)).
- **Ícones no telemóvel:** em O meu perfil → Instalar no telemóvel aparecem também as Garantias e, depois de ativadas, as Tarefas da família.
