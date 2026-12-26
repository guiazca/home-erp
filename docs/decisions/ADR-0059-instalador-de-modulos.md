# ADR-0059 — Módulos opcionais instalados pelo owner, com instalador fora da aplicação

| Campo               | Valor                                                                                                                                                                                                                                        |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Estado**          | Proposto (26/12/2026). Não aceite. Não há código de instalação a partir desta proposta.                                                                                                                                                      |
| **Data**            | 2026-12-26                                                                                                                                                                                                                                   |
| **Gate**            | Fora de Gate (arquitetura transversal, fronteira de autorização)                                                                                                                                                                             |
| **Aprovador**       | — (pedido do proprietário a 26/12/2026: desenhar o formato do manifesto e o instalador antes de escrever código)                                                                                                                             |
| **Substitui**       | A secção 7, «Ativação e acesso», na parte «Todo o código de todas as aplicações vai em cada versão. Não há instalação de código em tempo de execução», de [ADR-0052](ADR-0052-estrutura-multi-aplicacoes.md). O resto do ADR-0052 mantém-se. |
| **Substituído por** | —                                                                                                                                                                                                                                            |

## Contexto

O proprietário quer que o Home ERP tenha módulos opcionais que se instalam a partir do
sistema principal: Financeiro, Central de e-mails, Monitor de jogos, Seguidor de
preços, Downloader de vídeos e outros. Decidiu a 24/12/2026 que só o owner da
instalação instala módulos, porque o instalador pode controlar o Docker, o que equivale
a acesso quase root.

Dois factos existentes condicionam a proposta:

- **O ADR-0052 decide o contrário.** A secção 7 diz que todo o código de todas as
  aplicações vai em cada versão, que não há instalação de código em tempo de execução, e
  que a ativação é só um dado da plataforma (`platform/app-registry`). Essa decisão foi
  tomada para evitar carregar código não revisto e para manter uma só imagem. A proposta
  mantém o ganho principal (o servidor só decide o acesso) e muda o modo de chegar ao
  código. Isto é uma substituição parcial e precisa de aprovação explícita. Até lá, a
  proposta não se aplica.
- **O estado de ADR-0052 é contraditório.** A tabela diz «Proposto», mas o ficheiro está
  na `main`. Não tratei essa questão aqui; o proprietário deve confirmar se ADR-0052 está
  aceite.

Restrições que se aplicam:

- A API e a interface não controlam o Docker. Nenhum processo da aplicação monta o socket
  do Docker nem executa comandos de sistema para instalar código.
- O servidor decide acesso e ativação. Desativar não apaga dados.
- Nada disto é executado em produção. A instalação em máquina Proxmox separada não está
  autorizada e não é alvo desta proposta.
- Não se versionam segredos, `.env` nem credenciais de registos de imagens.
- A manutenção é de uma pessoa. A solução tem de caber num ficheiro de manifesto, um
  script de instalação e uma tabela de ativação.

O que não se sabe: se o owner quer instalar módulos de terceiros ou só módulos do próprio
projeto. A proposta assume só módulos do projeto. Terceiros exigiriam outra decisão de
confiança.

## Decisão

**Proposta.** Um módulo opcional é uma **versão de uma aplicação já escrita pelo
projeto**, publicada como imagem com um manifesto. A instalação é feita por um
**instalador do host**, executado pelo owner fora da aplicação. A aplicação só regista
a ativação, que o servidor usa para decidir acesso e tarefas.

1. **Manifesto.** Cada módulo tem um `manifest.yaml`, validado antes de qualquer ação
   (ver secção seguinte).
2. **Instalador do host.** Um script em `deploy/installer/` (a criar numa fase
   posterior), corrido pelo owner na máquina da instalação. Lê o manifesto, verifica
   assinatura e somas de controlo, obtém a imagem indicada, acrescenta-a a um perfil do
   Compose e aplica migrations da aplicação. Não corre como root (ver Segurança).
3. **Ativação na aplicação.** A tabela `core.app_activation` regista, por instância, a
   chave, a versão instalada e o estado (`ativo`, `desativado`). O servidor consulta-a no
   guard da plataforma. A interface só mostra o que o servidor permite.
4. **Desativar, não apagar.** Desativar tira o acesso e para as tarefas. Não remove
   dados nem o esquema PostgreSQL. Remover dados exige um passo separado, com backup
   confirmado.
5. **Atualizar e reverter.** Uma atualização é uma nova versão do manifesto com a mesma
   chave. Só migrations aditivas. Reverter volta à versão anterior da imagem, sem
   migration reversa, por isso a versão nova não pode apagar colunas que a anterior usa.

### Formato do manifesto

```yaml
# deploy/modules/price-tracking/manifest.yaml
schemaVersion: 1
key: price-tracking # ADR-0052, secção 2: estável, kebab-case
name:
  pt-PT: Seguidor de preços
version: 1.0.0
image: ghcr.io/guiazca/home-erp-price-tracking@sha256:<digest> # sempre por digest
apiPrefix: /api/v1/price-tracking
dependsOn: [] # chaves de outras aplicações; ciclos proibidos
optionalLinks: [] # integrações opcionais, só se a outra estiver ativa (ADR-0052, regra 4)
schema:
  name: price_tracking
  migrations: migrations/price-tracking # só aditivas
permissions:
  read: [OWNER, MEMBER, VIEWER]
  write: [OWNER, MEMBER]
jobs: [price-tracking:check-prices] # tarefas registadas no worker
sha256: <soma de controlo do bundle>
signature: <assinatura do manifesto, chave pública no host>
```

Regras de validação, antes de qualquer alteração:

- `key` cumpre o padrão de ADR-0052 e não é uma chave reservada.
- `image` usa digest, nunca tag.
- `dependsOn` não cria ciclos e só nomeia chaves já instaladas.
- Campos desconhecidos recusam a instalação. Não há campos livres de código.
- Permissões só usam os papéis existentes (ADR-0035). Não se reintroduz `ADMIN`.

### Estados e transições

```
não instalado → instalado (desativado) → ativo ⇄ desativado
ativo / desativado → atualizado (nova versão, mesma chave)
qualquer → removido (só com backup confirmado e comando explícito; dados preservados por defeito)
```

## Alternativas consideradas

### Alternativa A — Todas as aplicações compiladas, só ativação (ADR-0052 como está)

Simples e sem código de instalação. Recusada para o caso do owner: não cumpre o pedido de
módulos instalados a partir do sistema, e obriga a publicar uma versão nova do sistema
inteiro para cada módulo. Continua a ser a opção certa se o owner não quiser instalação
nenhuma; o ADR-0052 não fica sem efeito.

### Alternativa B — A própria aplicação instala código e controla o Docker

Permitiria instalar pela interface. Recusada: dá à aplicação acesso quase root,
contradiz a decisão do owner de 24/12 e a regra de que a API não executa comandos de
sistema. Um erro de autorização na interface passaria a ser um erro de root.

### Alternativa C — Carregar código de fora em tempo de execução (plugins)

Recusada: o código de um módulo entraria no processo da API sem revisão, sem
assinatura e sem a cobertura de testes do repositório. Não há forma simples de garantir
isolamento entre households com código que não passou pela CI.

## Segurança

- **Quem instala:** só o owner da instalação, com acesso ao host. A aplicação não tem
  botão nem endpoint de instalação. Qualquer pedido de instalação pela API é recusado.
- **Verificação:** cada manifesto e bundle são verificados com assinatura do projeto e
  soma de controlo, com a chave pública no host. Sem assinatura válida, o instalador
  para.
- **Sem root:** o instalador não corre como root e não usa `sudo`. O acesso ao Docker
  fica com o utilizador do owner, como já acontece no ambiente de desenvolvimento.
  Não monta o socket do Docker dentro de nenhum contentor da aplicação.
- **Isolamento:** cada aplicação tem o seu esquema e o seu prefixo de rota. Os testes
  negativos de isolamento entre households continuam obrigatórios em cada aplicação
  (ADR-0052, regra 7).
- **Auditoria:** instalar, ativar, desativar e atualizar gravam um evento de auditoria
  com a versão e o digest (ADR-0058).
- **Segredos:** o manifesto não tem segredos. As credenciais de cada aplicação vêm do
  mecanismo de credenciais da plataforma, não do ficheiro.

## Consequências

### Positivas

- O owner instala e remove módulos sem publicar uma versão nova do sistema.
- A aplicação não ganha poderes de sistema: o pior erro na interface continua a ser só
  de dados.
- Desativar é reversível e não perde dados.

### Negativas

- Há mais uma peça para manter (o instalador e a verificação de assinaturas).
- Atualizar exige cuidado com migrations, porque reverter não as desfaz.
- A parte de remoção de dados é a mais arriscada e fica fora da primeira fase.

## Plano de implementação (não iniciado)

Cada fase é um PR próprio, só depois de esta proposta ser aceite:

1. Validar que `prisma validate` e as migrations aditivas com chave no nome funcionam
   com vários esquemas (ADR-0052, secção 6, ainda por provar).
2. `core.app_activation` e o guard da plataforma, com testes negativos de acesso.
3. Formato do manifesto e validador, com testes unitários.
4. Instalador do host, sem Docker real: primeiro um modo de simulação com testes.
5. Primeiro módulo real em ambiente de desenvolvimento (`price-tracking`), depois revisão.

## Perguntas abertas para o proprietário

1. Aceita substituir a secção 7 do ADR-0052 por esta proposta, ou prefere manter só a
   Alternativa A?
2. Os módulos são só do projeto, ou também de terceiros? A proposta assume só do projeto.
3. Quem assina os manifestos e onde fica a chave pública no host?
4. Confirma o estado de ADR-0052 (proposto ou aceite).
