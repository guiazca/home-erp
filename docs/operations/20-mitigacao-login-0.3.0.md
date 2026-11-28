# P0 — Contorno do limite de login na 0.3.0

> ## ⚠️ Quem aplicou esta mitigação antes de 28/11/2026 tem de a voltar a aplicar
>
> **1. A versão anterior contornava-se** (achado BKP-005): escolhia o que
> limitar pelo caminho do *login*, e o nginx e a API não concordam sempre sobre
> qual é o caminho. Numa rajada, tentativas passavam o limite e a palavra-passe
> certa dava sessão, **com o `verify.sh` antigo a responder `PROTEGIDO`**.
> Também libertava a vez quando o cliente desistia. A versão atual **não lê o
> caminho**: ver [O que a mitigação faz](#o-que-a-mitigação-faz). Para a
> atualizar, copiar de novo os ficheiros e **recriar o `web`**
> ([Aplicar](#aplicar)): sem `--force-recreate`, o nginx continua com a regra
> antiga.
>
> **2. Não protege contra a [SEC-001](24-contencao-sec-001.md)**, um pedido sem
> autenticação que derruba a API e repõe os contadores do limite de login. Para
> a SEC-001, usar a contenção do [documento 24](24-contencao-sec-001.md), que
> inclui esta mitigação.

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

A confirmação da palavra-passe antes de um restauro (e, na `main`, a consulta de convites, que a 0.3.0 não tem)
tinham o mesmo padrão do ponto 2.

Não há evidência de exploração, nem foi procurada: não houve acesso a produção.

## Correção (na `main`, sem release)

| Defeito | Correção |
| --- | --- |
| Cabeçalho falsificado | o nginx **substitui** o `X-Forwarded-For` |
| Pedidos em simultâneo | a tentativa é contada **antes** de qualquer espera, num passo síncrono; um sucesso anula a contagem. No login, confirmação de palavra-passe e convites |
| Expulsão de chaves | esquece-se primeiro a chave com **menos** falhas |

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

| Opção | O que implica | Estado |
| --- | --- | --- |
| **A. Mitigação de configuração** | Mesma imagem 0.3.0, com um `nginx.conf` montado por cima: substitui o cabeçalho e **só deixa passar um pedido que não seja de leitura de cada vez por endereço**. Sem release nem migrations. Reverte-se num comando | **Preparada e testada** |
| B. Release a partir da `main` (`0.4.0`) | Corrige no código, mas traz 14 migrations e funcionalidades ainda sem auditoria. Exige autorização | Não publicada |
| C. Hotfix `0.3.1` | O workflow de release só publica commits da `main`, que já está em `0.4.0-alpha.0`. Exigiria mudar essa regra | Não preparado |

**Recomendação:** aplicar A já; a correção no código segue com a release
escolhida depois da auditoria.

A mitigação **não** corrige o código. A expulsão de chaves continua lá: com os
pedidos em fila, explorá-la custa cerca de 5000 pedidos por cada nova série de
tentativas. A confirmação de palavra-passe antes de um restauro, que é um pedido
que não é de leitura, também passa a chegar uma de cada vez por endereço; **o
efeito sobre a repetição de palavras-passe erradas nessa confirmação não foi
ensaiado** (a QA ensaiou um restauro com a palavra-passe certa e uma recusa). (A consulta de convites não existe na
0.3.0.)

## O que a mitigação faz

Duas coisas, no nginx do `web`:

1. substitui o `X-Forwarded-For` pelo endereço de quem se liga;
2. admite **um pedido que não seja de leitura** (tudo o que não for `GET`, `HEAD`
   ou `OPTIONS`) **de cada vez por endereço, seja qual for o caminho**. Os
   outros recebem **429**, com uma mensagem no formato que a interface lê. A vez
   é libertada quando a API responde, mesmo que o cliente desista, **ou ao fim
   de 300 s sem resposta** (o nginx desiste e responde 504; a API pode ainda
   estar a processar, e o pedido seguinte passa). Há outra exceção, observada na
   QA com uma API simulada: se a resposta vier **aos pedaços** e o cliente já
   tiver desistido, a vez é libertada antes de a resposta acabar. Não se conhece
   nenhuma escrita da 0.3.0 que responda assim.

Como a API 0.3.0 só conta uma tentativa depois de a verificar, é a fila que faz
o limite dela valer. A regra **não lê o caminho** de propósito: não depende de o
nginx e a API concordarem sobre o que é o *login*, nem de se conhecerem as formas
de o escrever.

**O que isto custa, enquanto a mitigação estiver aplicada:**

- duas gravações **ao mesmo tempo** a partir do mesmo endereço (dois separadores,
  dois membros da família atrás do mesmo endereço, ou dois botões seguidos):
  uma é recusada com 429 e **não é processada**. Nos ecrãs da 0.3.0 que mostram
  erros aparece «Havia outro pedido em curso…». Na confirmação de uma importação
  longa, a mensagem aparece **no topo da página, fora de vista** do botão.
  **Há ecrãs da 0.3.0 que não mostram erro nenhum** (as ações de «Precisa de
  atenção» e a criação de uma regra a partir de «Transações», lido no código):
  **confirmar sempre que a alteração ficou gravada**, e repeti-la se não ficou;
- um envio demorado ocupa a vez até a API responder, no máximo até ao tempo
  limite acima: confirmar uma importação de 5000 linhas demorou 15 s num Mac, e
  as gravações pedidas entretanto foram recusadas. Um envio que avance muito
  devagar pode ocupá-la mais tempo;
- raramente, uma gravação feita numa ligação nova imediatamente a seguir a outra,
  sem pausa nenhuma, também é recusada (observado em ensaios automáticos);
- quem partilhe o endereço pode ocupar a vez com um pedido enviado devagar e
  **impedir as gravações dos outros** enquanto o repetir. **Com outro proxy à
  frente, todos partilham o mesmo endereço** ([abaixo](#se-houver-outro-proxy-à-frente));
- as leituras (abrir páginas, consultar) não são limitadas;
- o tempo limite passa de 60 para **300 s**, também para as leituras: se a API
  deixar de responder a uma gravação, as outras gravações desse endereço podem
  ficar recusadas até 5 minutos. A resposta 504 do nginx é uma página HTML, que a
  0.3.0 provavelmente não mostra (inferido; não ensaiado no browser).

Atacantes com **vários endereços** têm uma vez por cada um: o limite da 0.3.0
continua a ser só por endereço e conta.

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

> ⛔ **Se já aplicaste a [contenção da SEC-001](24-contencao-sec-001.md), não
> corras estes comandos:** os dois *overrides* montam o mesmo ficheiro, e este
> retira a regra contra a SEC-001. A contenção já inclui esta mitigação.

Copiar a pasta [`deploy/mitigations/xff-0.3.0/`](../../deploy/mitigations/xff-0.3.0/)
para o `deploy/` da instalação (três ficheiros; não é preciso mudar o resto do
código). O `nginx.conf` tem de ser legível por todos (`chmod 644`). Depois, com
as mesmas variáveis de sempre (`ENV_FILE`, `BACKUP_AGENT_ENV_FILE`,
`BACKUP_HOST_DIR`, `WEB_BIND`, `WEB_PORT` e, se a instalação as usar,
`HOME_ERP_IMAGE` e `COMPOSE_PROJECT_NAME`):

```bash
cd <instalação>/deploy
export HOME_ERP_VERSION=0.3.0
docker compose -f compose.prod.yaml -f mitigations/xff-0.3.0/compose.yaml config --images   # tem de mostrar 0.3.0
docker compose -f compose.prod.yaml -f mitigations/xff-0.3.0/compose.yaml up -d --force-recreate --no-deps web
./mitigations/xff-0.3.0/verify.sh http://<endereço do ERP>                                  # esperado: PROTEGIDO
```

`--no-deps web` limita a ação ao `web`: base de dados, API e serviço de backup não
são tocados. `--force-recreate` obriga a recriá-lo mesmo quando só mudou o
conteúdo do `nginx.conf`. Há uma interrupção curta da interface.

O `verify.sh` corre contra o **nginx do próprio ERP**, sem outro proxy à frente
(um proxy que guarde o pedido antes de o reenviar faz a última prova falhar com a
regra certa). Pergunta ao nginx **em execução** que versão da regra carregou e
mede o limite com o cabeçalho falsificado, em simultâneo e com duas escritas.
**Não mede** o que acontece quando o cliente desiste nem o tempo limite. Usa
rotas que não existem e emails inventados, e não cria nada. Não usar o ERP a
partir do mesmo endereço enquanto corre.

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

> ⛔ **Se aplicaste a [contenção da SEC-001](24-contencao-sec-001.md#reverter),
> não corras este comando:** retira **as duas** proteções. Segue a secção
> «Reverter» desse documento.

Definir as mesmas variáveis usadas para aplicar, incluindo `WEB_BIND` e
`WEB_PORT`; sem elas, o ERP deixa de ser acessível pela rede.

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

## Evidência (28/11/2026, Mac, arm64, projetos descartáveis)

**Instalação 0.3.0 descartável**, com imagens construídas da tag `v0.3.0` e a
pasta `deploy/` dessa versão:

| | Mitigação anterior | Mitigação atual | Contenção SEC-001 atual |
| --- | --- | --- | --- |
| Reprodução documentada da BKP-005 (40 em simultâneo; palavra-passe certa na 31.ª) | **a certa deu 200**; 34 avaliadas | 1 avaliada, 39 recusadas; a certa deu **429** | igual à atual |
| `verify.sh` atual | `VULNERÁVEL` | `PROTEGIDO` | `PROTEGIDO` (e `CONTIDO` para a SEC-001) |

Com a mitigação atual: *login*, 10 gravações seguidas, 12 leituras em
simultâneo, a página web e o *logout* funcionaram. Reverter voltou a fazer o
`verify.sh` responder `VULNERÁVEL`. Medido com os ficheiros de `nginx.conf` do
commit `812868a`.

**Com o nginx real à frente de uma API simulada**
(`node scripts/test-login-mitigation.mjs`, nos dois ficheiros): em rajada de
*logins*, em gravações repartidas por caminhos e métodos diferentes, e depois de
um cliente desistir, **nunca** chegaram duas gravações ao mesmo tempo; as
leituras correram em paralelo. Todos os pedidos do ensaio são pedidos normais.
Com a configuração anterior, o mesmo ensaio mostra 21 gravações em simultâneo e a
vez libertada quando o cliente desiste.

**Não foi feita** uma reprodução independente às cegas da BKP-005 nem uma procura
de outras formas de contornar a regra anterior: a que se tentou na auditoria foi
travada por um controlo de segurança e não se repete. A regra atual **não
depende de como o caminho se escreve**, porque não o lê. **Continua a depender**
de: todo o tráfego passar por este nginx; o método do pedido (a 0.3.0 não aceita
trocá-lo por cabeçalho); o endereço de quem se liga identificar o cliente; e a
API responder dentro do tempo limite. Uma revisão humana continua
**recomendada** e não foi feita ([decisão sobre a
D7](../reports/rem-001/d7-bkp005.md)).

**Não testado:** `linux/amd64`, Debian 13, Docker do servidor, instalação com
outro proxy à frente, versões anteriores à 0.3.0, as imagens publicadas.

`scripts/release/nginx-config.test.mjs` impede que o cabeçalho falsificável volte
a qualquer `nginx.conf`, que a mitigação passe a escolher pelo caminho e que este
documento deixe de mandar recriar o `web`.

## Por decidir

O limite continua a ser só por (IP, email). Quem disponha de muitos endereços
reais, ou experimente a mesma palavra-passe em muitos emails, não é travado. Um
teto por conta ou por endereço é uma decisão de política, porque também permite
bloquear o dono: [dúvida S1](21-duvidas-em-aberto.md).
