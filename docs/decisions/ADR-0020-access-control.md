# ADR-0020 — Acessos: dois níveis, revogação por agregado, limites de login e recuperação

| Campo | Valor |
| --- | --- |
| **Estado** | Aceite |
| **Data** | 2026-11-26 |
| **Gate** | 2 (autenticação e agregado), extensão autorizada |
| **Aprovador** | Proprietário (26/11/2026: S1-B, R1-B, R2-A, R3-A+B) |
| **Substitui** | A parte de [ADR-0018](ADR-0018-people-holders-and-invites.md) em que os papéis não tinham efeito |
| **Substituído por** | — |

## Contexto

Os papéis existiam sem efeito, um convite não se podia desfazer, não havia
mudança nem recuperação de palavra-passe, e o limite de login era só por
(endereço, email).

## Decisão

### Permissões (R1-B)

1. Dois níveis: **acesso total** (`OWNER`, `ADMIN`, `MEMBER`) e **só leitura**
   (`VIEWER`). Um valor desconhecido é só leitura.
2. A guarda global recusa **qualquer pedido que não seja de leitura** a quem só
   lê. Uma rota nova fica fechada. As exceções são explícitas
   (`@AllowedForReadOnly`): terminar sessão, mudar a própria palavra-passe e as
   próprias preferências. O **nome** não: faz parte dos registos da casa.
3. O papel é lido em cada pedido: uma alteração vale no pedido seguinte.
4. O nível escolhe-se no convite e o administrador da instância altera-o depois.

### Retirar o acesso (R2-A)

1. Marca-se a **ligação** ao agregado (`revokedAt`), não a conta. O utilizador, a
   pessoa, as titularidades e a auditoria ficam; outro agregado do mesmo
   utilizador não é afetado.
2. As sessões terminam se a ligação retirada era a que usavam. Ao restaurar,
   também, se passar a ser essa: uma sessão nunca muda de casa em silêncio.
3. Só o administrador da instância, no seu agregado, nunca sobre si. Reversível
   e auditado.

### Palavras-passe (R3-A+B)

1. A própria pessoa muda a sua com a atual; as **outras** sessões terminam.
2. O administrador cria uma ligação de recuperação para um membro do seu
   agregado: token aleatório, guardado só em hash, uma utilização (atualização
   condicional), **uma hora**; uma nova anula as anteriores. Usá-la termina
   todas as sessões. Retirar o acesso anula-a.
3. Recusada se a conta também pertencer a outro agregado: a palavra-passe é
   comum a todos.
4. Para o próprio administrador: comando no servidor, que cria a mesma ligação
   (`node dist/cli/reset-password.js <email>`), auditado como `SYSTEM`.
5. O token viaja no fragmento do endereço e no corpo do pedido; nunca num URL,
   num registo ou na auditoria.

### Limites de tentativas (S1-B)

| Limite | Valor |
| --- | --- |
| Falhas por (endereço, conta ou finalidade) em 10 minutos | 8 |
| Falhas por endereço, somando tudo, em 10 minutos | 30 |

Aplicam-se ao login, à confirmação e à mudança de palavra-passe, aos convites e
à recuperação. A tentativa é contada **antes** de qualquer espera, num passo
síncrono: pedidos em simultâneo não passam o limite. Um sucesso limpa a conta,
mas **não** o contador do endereço. Pedidos recusados não contam.

### Reforços da auditoria de 26/11/2026

- **CSRF (I3, ADR-0009):** faltava a proteção exigida além de `SameSite=Lax`.
  Um pedido que altera dados tem de vir da própria origem do ERP
  (`Sec-Fetch-Site` ou `Origin` igual ao `Host`); clientes sem esses cabeçalhos
  (scripts) não são browsers a agir por alguém e passam.
- O registo **sem convite** conta para os limites (um email já usado conta; uma
  conta criada não) e, com o registo fechado, é recusado antes do hash.
- Um login só cria a sessão se a palavra-passe e o acesso continuarem iguais,
  sob o bloqueio da linha do utilizador.
- Mudar a palavra-passe **substitui o token** da sessão atual.
- Um restauro termina sessões, recuperações e convites pendentes.

### D12 (proprietário, 26/11/2026): acessos depois de um restauro

Segurança primeiro: o restauro aplica à base restaurada o estado **mais
restritivo** entre o backup e a base que substitui (acesso retirado, só leitura,
conta desativada), mantém as palavras-passe atuais, fecha o registo e **bloqueia
até revisão do administrador** o que não puder confirmar, incluindo tudo menos o
administrador quando o estado atual não é legível. Regras, limites e comando de
revisão: [09](../operations/09-backup-e-restauracao.md). Um acesso reposto pelo
administrador depois do backup, mas retirado no backup, fica retirado: é um
clique para o repor, e o inverso seria conceder acesso sem decisão.

## Consequências e limites

- **Não trava um ataque distribuído** por muitos endereços. Não expor o ERP à
  internet. A autenticação de dois fatores fica como **tarefa futura**.
- ⚠️ **Com outro proxy à frente do nginx do ERP**, a API vê o endereço desse
  proxy: os 30 passam a ser um limite **comum a todos**, e quem alcance o ERP
  pode bloquear todos os logins durante 10 minutos. Antes de instalar assim, o
  nginx tem de aceitar o IP real **só** desse proxy (`set_real_ip_from`), o que
  não está preparado. Sessões abertas continuam a funcionar.
- A proteção contra cabeçalhos falsificados depende de o nginx **substituir** o
  `X-Forwarded-For` e de a API não ser exposta diretamente.
- Contagens em memória: um reinício da API limpa-as.
- Um pedido já em curso quando o acesso é retirado pode terminar; o seguinte é
  recusado.
- Não há autorização por titular nem papéis intermédios.

## Alternativas consideradas

Desativar a conta (afetaria outros agregados); apagar a ligação ou o utilizador
(perdia o histórico); teto por conta no login (permitia bloquear o dono);
palavra-passe temporária ou recuperação por email (o administrador conheceria a
palavra-passe; exigiria um serviço externo).

## Confirmação do proprietário (26/11/2026)

Interpretações da implementação aprovadas: a regra do estado mais restritivo no restauro (com palavras-passe atuais e administrador não bloqueado) e a retirada do desbloqueio pelo browser.
