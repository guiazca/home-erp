# P0 — Contorno do limite de login na 0.3.0

**Prioridade P0** (proprietário, 26/11/2026). **Nada foi executado em
produção.** Aplicar é uma decisão e uma ação do proprietário.

## O problema

O nginx das imagens `web` 0.2.0 e 0.3.0 **acrescenta** ao `X-Forwarded-For` o
que o cliente enviar. A API confia em endereços privados, por isso um cliente
com um endereço privado (LAN, VPN) pode inventar o seu IP. O limite de login é
por **(IP, email)**: com um IP novo em cada pedido, há tentativas ilimitadas
contra a mesma conta. Também afeta o limite dos restantes pontos que usam o IP.

Reproduzido a 26/11/2026 com as imagens construídas da tag `v0.3.0`: 12
tentativas falhadas sem nenhum bloqueio. Não há evidência de exploração, nem
foi procurada: não houve acesso a produção.

## Opções

| Opção | O que implica | Estado |
| --- | --- | --- |
| **A. Mitigação de configuração** | Mesma imagem 0.3.0, com o `nginx.conf` corrigido montado por cima. Sem release, sem migrations. Reverte-se num comando | **Preparada e testada** |
| B. Release a partir da `main` (`0.4.0`) | Corrige de forma permanente, mas traz 14 migrations e funcionalidades ainda sem auditoria. Exige autorização | Não publicada |
| C. Hotfix `0.3.1` | O workflow de release só publica commits da `main`, que já está em `0.4.0-alpha.0`. Exigiria mudar essa regra | Não preparado |

**Recomendação:** aplicar A já; a correção permanente segue com a release
escolhida depois da auditoria.

## Antes de aplicar

1. **Confirmar a versão instalada** (Dashboard, ou
   `docker compose ps` para ver as imagens). A mitigação foi testada só com a
   **0.3.0**. Não foi testada com a 0.2.0 nem com a 0.1.0.
2. Medir o estado atual, de outro dispositivo da rede:
   `./verify.sh http://<endereço do ERP>`. Usa um email que não existe, por
   isso não bloqueia nenhuma conta.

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

Não limpa nada que já tenha acontecido. Se o ERP esteve acessível a quem não
seja de confiança, considerar trocar as palavras-passe. As sessões abertas não
são terminadas pela troca do nginx.

## Evidência (26/11/2026, Mac, arm64, projeto descartável)

| Passo | Resultado |
| --- | --- |
| 0.3.0 sem mitigação | `VULNERÁVEL`: 12 × 401 |
| Mitigação aplicada com `--no-deps web` | só o `web` recriado, mesma imagem; `PROTEGIDO`: 8 × 401 e depois 429 |
| Uso legítimo | login 200, sessão 200, frontend 200, cabeçalhos de segurança presentes |
| Reinício do `web` | continua `PROTEGIDO` |
| `up` sem o ficheiro da mitigação | volta a `VULNERÁVEL` |
| Depois das verificações | a conta real continua a conseguir entrar |

**Não testado:** `linux/amd64`, Debian 13, Docker do servidor, instalação com
outro proxy à frente, versões anteriores à 0.3.0.

O `nginx.conf` da mitigação é o da 0.3.0 com **uma única linha** alterada. O
teste `scripts/release/nginx-config.test.mjs` impede que o defeito volte a um
destes ficheiros.
