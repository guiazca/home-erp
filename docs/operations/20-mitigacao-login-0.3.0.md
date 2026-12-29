# P0 — Contorno do limite de login na 0.3.0

> ## ⛔ Não confiar no `PROTEGIDO` deste documento (26/11/2026, auditoria QA-001)
>
> **1. Esta mitigação contorna-se.** Com um caminho de login escrito de outra
> forma, uma rajada passa o `limit_conn`: 40 de 40 tentativas avaliadas e a
> palavra-passe certa deu sessão, com o `verify.sh` a responder `PROTEGIDO`
> (achado BKP-005, reproduzido localmente na 0.3.0). A substituição do
> `X-Forwarded-For` continua eficaz. **Sem correção autorizada.**
>
> **2. Não protege contra a [SEC-001](24-contencao-sec-001.md)**, um pedido sem
> autenticação que derruba a API e repõe os contadores do limite de login. Para
> a SEC-001, usar a contenção do [documento 24](24-contencao-sec-001.md), que
> inclui esta mitigação (e herda a falha 1).
>
> A tabela de evidência abaixo descreve só os ataques então testados.

**Prioridade P0** (proprietário, 26/11/2026). **Nada foi executado em
produção.** Aplicar é uma decisão e uma ação do proprietário. São **dois**
defeitos: corrigir só o cabeçalho não chega.

## O problema

O limite de login permite 8 falhas por **(IP, email)** em 10 minutos. Nas
versões publicadas (0.2.0 e 0.3.0) contorna-se de duas formas:

1. **Cabeçalho falsificado.** O nginx **acrescenta** ao `X-Forwarded-For` o que o
   cliente enviar. A API confia em endereços privados, por isso um cliente com
   endereço privado (LAN, VPN) inventa o IP em cada pedido.
2. **Pedidos em simultâneo.** A API verifica o limite, **espera** pela
   verificação da palavra-passe e só depois conta a falha. Os pedidos enviados
   ao mesmo tempo passam todos a verificação. **Não precisa de falsificar nada.**
   Encontrado a 26/11/2026 ao validar a correção da primeira.

Há ainda um defeito menor: ao atingir 5000 chaves, o limite esquecia a mais
antiga, mesmo bloqueada, e tentativas com outros emails libertavam a conta
atacada.

A confirmação da palavra-passe antes de um restauro e a consulta de convites
tinham o mesmo padrão do ponto 2.

Não há evidência de exploração, nem foi procurada: não houve acesso a produção.

## Correção (na `main`, sem release)

| Defeito               | Correção                                                                                                                                               |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Cabeçalho falsificado | o nginx **substitui** o `X-Forwarded-For`                                                                                                              |
| Pedidos em simultâneo | a tentativa é contada **antes** de qualquer espera, num passo síncrono; um sucesso anula a contagem. No login, confirmação de palavra-passe e convites |
| Expulsão de chaves    | esquece-se primeiro a chave com **menos** falhas                                                                                                       |

Também na `main`, desde 26/11/2026 (decisão S1-B,
[ADR-0020](../decisions/ADR-0020-access-control.md)): um limite de **30 falhas por
endereço** em 10 minutos, além das 8 por endereço e conta. Verificado através do
nginx com as imagens da `main`: com cabeçalhos falsificados, em sequência e em
simultâneo, e em caminhos com outra capitalização, nunca foram avaliadas mais de
30 tentativas por endereço nem 8 por conta; os registos da API não tinham
palavras-passe nem tokens. **A mitigação para a 0.3.0 não acrescenta este
limite.**

**Inclusão na próxima release:** a correção está na `main`, de onde saem todas
as releases, e o workflow de release corre os testes de regressão antes de
publicar: `login-throttle.bursts.spec.ts` (com `pnpm test`) e
`nginx-config.test.mjs` (com `pnpm test:release`). Uma regressão bloqueia a
publicação. O CI corre os mesmos testes em cada alteração de código.

## Opções para a instalação atual

| Opção                                   | O que implica                                                                                                                                                                               | Estado                  |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- |
| **A. Mitigação de configuração**        | Mesma imagem 0.3.0, com um `nginx.conf` montado por cima: substitui o cabeçalho e **só deixa passar um login de cada vez por endereço**. Sem release nem migrations. Reverte-se num comando | **Preparada e testada** |
| B. Release a partir da `main` (`0.4.0`) | Corrige no código, mas traz 14 migrations e funcionalidades ainda sem auditoria. Exige autorização                                                                                          | Não publicada           |
| C. Hotfix `0.3.1`                       | O workflow de release só publica commits da `main`, que já está em `0.4.0-alpha.0`. Exigiria mudar essa regra                                                                               | Não preparado           |

**Recomendação:** aplicar A já; a correção no código segue com a release
escolhida depois da auditoria.

A mitigação **não** corrige o código: não abrange a confirmação de palavra-passe
antes de um restauro (que exige já uma sessão de administrador) nem a expulsão
de chaves. Com os logins em fila, explorar esta última custa cerca de 5000
pedidos por cada nova série de tentativas.

## Antes de aplicar

1. **Confirmar a versão instalada** (Dashboard, ou
   `docker compose ps` para ver as imagens). A mitigação foi testada só com a
   **0.3.0**. Não foi testada com a 0.2.0 nem com a 0.1.0.
2. Medir o estado atual, de outro dispositivo da rede:
   `./verify.sh http://<endereço do ERP>`. Faz 12 tentativas seguidas e 30 em
   simultâneo, com emails que não existem, por isso não bloqueia nenhuma conta.

> ⚠️ **`HOME_ERP_VERSION` tem de estar definida com a versão instalada.** Sem
> ela, o `compose.prod.yaml` assume **0.2.0** e um `up` faria regredir a
> aplicação. Confirmar com
> `docker compose -f compose.prod.yaml config --images`.

## Aplicar

Copiar a pasta [`deploy/mitigations/xff-0.3.0/`](../../deploy/mitigations/xff-0.3.0/)
para o `deploy/` da instalação (três ficheiros; não é preciso mudar o resto do
código). O `nginx.conf` tem de ser legível por todos (`chmod 644`). Depois, com
as mesmas variáveis de sempre (`ENV_FILE`, `BACKUP_AGENT_ENV_FILE`,
`BACKUP_HOST_DIR`, `WEB_BIND`, `WEB_PORT`):

```bash
cd <instalação>/deploy
export HOME_ERP_VERSION=0.3.0
docker compose -f compose.prod.yaml -f mitigations/xff-0.3.0/compose.yaml config --images   # tem de mostrar 0.3.0
docker compose -f compose.prod.yaml -f mitigations/xff-0.3.0/compose.yaml up -d --no-deps web
./mitigations/xff-0.3.0/verify.sh http://<endereço do ERP>                                  # esperado: PROTEGIDO
```

`--no-deps web` recria só o `web`: base de dados, API e serviço de backup não
são tocados. Há uma interrupção curta da interface.

> ⚠️ **Qualquer `up` posterior sem o segundo `-f` desfaz a mitigação** (testado).
> Enquanto ela for necessária, usar sempre os dois ficheiros, ou definir
> `COMPOSE_FILE=compose.prod.yaml:mitigations/xff-0.3.0/compose.yaml`. Isto
> inclui o Portainer, o OnPromise ou outro automatismo que recrie a stack.

## Se houver outro proxy à frente

Com a correção, a API vê o endereço de **quem liga ao nginx do ERP**. Se à
frente dele houver outro proxy (Traefik, Caddy, Nginx Proxy Manager, túnel),
todos os utilizadores passam a ter o endereço desse proxy. O contorno fica
fechado na mesma, mas o limite passa a ser, na prática, **por email**: quem
alcance o ERP pode bloquear a entrada de uma conta durante 10 minutos com 8
tentativas erradas. Isto aplica-se também à correção que está na `main`. **Não
sei qual é a topologia de produção.** Se houver esse proxy, a solução é o nginx
aceitar o IP real apenas desse proxy (`set_real_ip_from` com o seu endereço),
o que não está preparado.

## Reverter

```bash
HOME_ERP_VERSION=0.3.0 docker compose -f compose.prod.yaml up -d --no-deps web
```

Repõe o defeito.

## Depois de aplicar

⚠️ **Antes de atualizar para uma versão com a proteção CSRF (a próxima), retirar
o ficheiro da mitigação.** O `nginx.conf` da mitigação não passa a porta no
`Host`, e a API nova recusaria todas as alterações vindas de um endereço com
porta.

Não limpa nada que já tenha acontecido. Se o ERP esteve acessível a quem não
seja de confiança, considerar trocar as palavras-passe. As sessões abertas não
são terminadas pela troca do nginx.

## Evidência (26/11/2026, Mac, arm64, projetos descartáveis)

Pedidos reais através do nginx, com as imagens construídas da tag `v0.3.0` e as
da `main`. Número de tentativas **avaliadas** (401); as restantes foram
recusadas (429):

| Ataque                                                                                | 0.3.0                        | 0.3.0 com mitigação | `main`      |
| ------------------------------------------------------------------------------------- | ---------------------------- | ------------------- | ----------- |
| 12 com `X-Forwarded-For` falsificado (também em lista, com `X-Real-IP` e `Forwarded`) | 12                           | 8                   | 8           |
| Rajada de 60                                                                          | 34                           | 1                   | 8           |
| Rajada de 40 em `/auth/Login` e `/AUTH/login/`                                        | 40                           | 1                   | 8           |
| `//login` e `%6Cogin`                                                                 | 404 (não é o login)          | no máximo 1, 404    | 404         |
| Login legítimo depois dos ataques                                                     | 200                          | 200                 | 200         |
| `verify.sh`                                                                           | `VULNERÁVEL` nas duas provas | `PROTEGIDO`         | `PROTEGIDO` |

Procedimento de aplicação, repetido com a **versão final** da mitigação sobre
uma pasta `deploy/` da 0.3.0: `--no-deps web` só recriou o `web`, com a mesma
imagem; antes, 30 de 30 tentativas simultâneas avaliadas, depois 2 de 30; login,
sessão, frontend e cabeçalhos de segurança a funcionar; um reinício do `web`
manteve a proteção; o comando de reverter repôs o defeito.

**Não testado:** `linux/amd64`, Debian 13, Docker do servidor, instalação com
outro proxy à frente, versões anteriores à 0.3.0.

O teste `scripts/release/nginx-config.test.mjs` impede que o cabeçalho
falsificável volte a qualquer dos dois `nginx.conf` e que a mitigação perca a
fila de logins.

## Por decidir

O limite continua a ser só por (IP, email). Quem disponha de muitos endereços
reais, ou experimente a mesma palavra-passe em muitos emails, não é travado. Um
teto por conta ou por endereço é uma decisão de política, porque também permite
bloquear o dono: [dúvida S1](21-duvidas-em-aberto.md).
